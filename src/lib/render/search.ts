import "server-only";
import fs from "node:fs";
import path from "node:path";
import { products, collections, type Product } from "@/lib/products";
import { capturedPages, readSection, templateSections } from "@/lib/sections";
import { registerMainRenderer } from "./page-main";

/**
 * Storefront search, rendered with the theme's own markup:
 *  - predictive search (Impulse `theme.routes.predictive_url` + `section_id=predictive-search`, see /api/search-suggest),
 *  - the /search?q= results page (the captured "fountain" results section with this query's products).
 * Product cards are the original grid cards captured from the collection/search pages (scripts/prepare.py build_cards).
 */
type Cards = { cards: Record<string, string>; style?: string; script?: string };
let cardData: Cards | null = null;
function data(): Cards {
  if (!cardData) cardData = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src", "data", "cards.json"), "utf8")) as Cards;
  return cardData;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Shopify matches every term (prefix on the last one) against the resource's searchable fields. */
function matcher(q: string) {
  const terms = norm(q).split(" ").filter(Boolean);
  return (fields: string[]) => {
    if (!terms.length) return false;
    const words = norm(fields.join(" ")).split(" ");
    return terms.every((t, i) => words.some((w) => (i === terms.length - 1 ? w.startsWith(t) : w === t || w.startsWith(t))));
  };
}

const productFields = (p: Product) => [p.title, p.type, p.vendor, ...p.variants.map((v) => v.title), ...p.tags];

export function searchProducts(q: string): Product[] {
  const m = matcher(q);
  const cards = data().cards;
  return products.filter((p) => !p.hidden && cards[p.handle] && m(productFields(p)));
}

function card(handle: string, sectionId: string, query = ""): string {
  const d = data();
  let html = d.cards[handle].replaceAll("__SECTION_ID__", sectionId);
  if (query) html = html.replace(new RegExp(`href="/products/${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "g"), `href="/products/${handle}${query}"`);
  return `${d.style ?? ""}${html}${d.script ?? ""}`;
}

const pageTitle = (t: string) => t.replace(/\s+[–|-]\s+DoggySpout\s*$/i, "").trim();

/** `#shopify-section-predictive-search` as the live store renders it (products, collections, pages). */
export function renderPredictiveSearch(q: string, limit = 4): string {
  const m = matcher(q);
  const ps = new URLSearchParams({ _psq: q, _psid: "bb5ee6d8d", _ss: "e" });
  const link = (i: number) => `?_pos=${i + 1}&${ps.toString().replace(/\+/g, "%20")}`.replace(/&amp;/g, "&");
  const prods = searchProducts(q).slice(0, limit);
  const cols = collections.filter((c) => c.handle !== "all" && m([c.title])).slice(0, limit);
  const pages = Object.entries(capturedPages)
    .filter(([k, p]) => k.startsWith("pages__") && m([pageTitle(p.title)]))
    .slice(0, limit);
  let out = `<div id="shopify-section-predictive-search" class="shopify-section">`;
  if (prods.length) out += `<div data-type-products>${prods.map((p, i) => card(p.handle, "predictive-search", link(i))).join("")}</div>`;
  if (cols.length)
    out += ` <div data-type-collections> <p class="h6 predictive__label">Collections:</p> <ul class="no-bullets">${cols
      .map((c, i) => ` <li> <a href="/collections/${c.handle}${link(i)}"> ${esc(c.title)} </a> </li>`)
      .join("")} </ul> </div>`;
  if (pages.length)
    out += ` <div data-type-pages> <p class="h6 predictive__label">Pages:</p> <ul class="no-bullets">${pages
      .map(([k, p], i) => `<li> <a href="/${k.replace("__", "/")}${link(i)}"> ${esc(pageTitle(p.title))} </a> </li>`)
      .join("")}</ul> </div>`;
  return out + ` </div>`;
}

/** Shopify `/search/suggest.json` payload (products only carry the fields themes read). */
export function predictiveJson(q: string, limit = 10) {
  return {
    resources: {
      results: {
        products: searchProducts(q)
          .slice(0, limit)
          .map((p) => ({
            id: p.id,
            title: p.title,
            handle: p.handle,
            url: `/products/${p.handle}`,
            vendor: p.vendor,
            type: p.type,
            price: (p.variants[0]?.price ?? 0).toFixed(2),
            image: p.images[0]?.src ?? null,
            available: p.variants.some((v) => v.available),
          })),
        collections: [],
        pages: [],
        articles: [],
        queries: [],
      },
    },
  };
}

const RESULTS_KEY = "search__q_q-fountain";
const PER_PAGE = 28;

/** /search?q=<q>&page=<n>: the captured results section with this query's products, count and pagination. */
export function renderSearchMain(q: string, page = 1): string | null {
  const refs = templateSections(RESULTS_KEY);
  if (!refs.length) return null;
  const found = searchProducts(q);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  page = Math.min(Math.max(1, page), pages);
  const sectionId = refs[0].id;
  return refs
    .map((ref, idx) => {
      let html = readSection(ref.file);
      if (idx !== 0) return html;
      html = html.replace(/(<input type="search" name="q" value=")[^"]*/, `$1${esc(q)}`);
      html = html.replace(/(collection-filter__item--count[^>]*>)\s*\d+ results?/, `$1${found.length} result${found.length === 1 ? "" : "s"}`);
      const gridStart = html.indexOf('<div class="grid grid--uniform">', html.indexOf("collection-filter__item--count"));
      const pagStart = html.indexOf('<div class="pagination"', gridStart);
      if (gridStart < 0 || pagStart < 0) return html;
      const pagEnd = html.indexOf("</div>", pagStart) + 6;
      const open = '<div class="grid grid--uniform">';
      const items = found.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((p) => card(p.handle, sectionId)).join("");
      const qs = (n: number) => `/search?page=${n}&amp;q=${encodeURIComponent(q)}`;
      let pag = "";
      if (pages > 1) {
        pag = `<div class="pagination">`;
        if (page > 1) pag += ` <span class="prev"> <a href="${qs(page - 1)}" title="Previous">&larr;</a> </span>`;
        for (let n = 1; n <= pages; n++)
          pag += n === page ? ` <span class="page current">${n}</span>` : ` <span class="page"> <a href="${qs(n)}">${n}</a> </span>`;
        const next = html.slice(pagStart, pagEnd + 400).match(/<span class="next">[\s\S]*?<\/span>\s*<\/a>\s*<\/span>/)?.[0];
        if (page < pages && next) pag += " " + next.replace(/href="[^"]*"/, `href="${qs(page + 1)}"`);
        pag += ` </div>`;
      }
      const nextSpan = html.indexOf('<span class="next">', pagStart);
      const realEnd = nextSpan > 0 ? html.indexOf("</div>", html.indexOf("</span>", html.indexOf("</a>", nextSpan)) ) + 6 : pagEnd;
      return html.slice(0, gridStart) + open + " " + items + pag + html.slice(realEnd);
    })
    .join("\n");
}

registerMainRenderer("search", (key) => {
  const m = key.match(/^search__q:(\d+):([\s\S]*)$/);
  return m ? renderSearchMain(m[2], Number(m[1])) : null;
});
