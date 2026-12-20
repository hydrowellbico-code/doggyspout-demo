/* Service worker of the static GitHub Pages demo.
 *
 * The local clone answers the Shopify storefront endpoints the theme scripts call from Next.js route handlers
 * (src/app/api, src/proxy.ts). GitHub Pages only serves files, so the same answers are computed here, in the browser:
 *   /cart.js, /cart/{add,change,update,clear}.js, POST /cart  -> cart kept in the Cache Storage (same rules as src/lib/cart.ts)
 *   any page URL with ?section_id= / ?sections=              -> the section cut out of the static page
 *   /search/suggest, /search?q=                              -> predictive search / results (src/lib/render/search.ts)
 *   Alia, Judge.me, Kaching backends                         -> captured answers, nothing is sent to the apps
 *   /checkout                                                 -> "payment disabled" page (portfolio demo)
 * Root-relative URLs built at runtime by app scripts (outside the repo prefix) are mapped under the prefix.
 */
const BASE = "/doggyspout-demo";
const STATE_CACHE = "ds-demo-state";
const STATE_URL = BASE + "/__cart_state__";
const GIFT_DISCOUNT_TITLE = "FREE";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// ---- data --------------------------------------------------------------------------------------------------------
const memo = {};
const data = (name) => (memo[name] ??= fetch(BASE + "/_data/" + name).then((r) => (r.ok ? r.json() : null)));
let variantIndex = null;
async function catalog() {
  const products = (await data("catalog.json")) || [];
  if (!variantIndex) {
    variantIndex = new Map();
    for (const product of products) for (const variant of product.variants) variantIndex.set(variant.id, { product, variant });
  }
  return products;
}
const findVariant = (id) => (variantIndex && variantIndex.get(Number(id))) || null;

// ---- cart state ----------------------------------------------------------------------------------------------------
const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const emptyCart = () => ({ token: `hWN${rand(12)}?key=${rand(16)}`, note: "", attributes: {}, lines: [] });

async function loadCart() {
  await catalog();
  try {
    const c = await caches.open(STATE_CACHE);
    const r = await c.match(STATE_URL);
    if (!r) return emptyCart();
    const d = await r.json();
    d.lines = (d.lines || []).filter((l) => l && l.qty > 0 && findVariant(l.variantId));
    return { token: d.token || emptyCart().token, note: d.note || "", attributes: d.attributes || {}, lines: d.lines };
  } catch {
    return emptyCart();
  }
}
async function saveCart(cart) {
  const c = await caches.open(STATE_CACHE);
  await c.put(STATE_URL, new Response(JSON.stringify(cart), { headers: { "content-type": "application/json" } }));
}

const cents = (d) => Math.round(d * 100);
const lineKey = (l) => `${l.variantId}:${l.uid}`;
const same = (a, id, props, plan) => a.variantId === id && JSON.stringify(a.properties) === JSON.stringify(props) && (a.sellingPlan || 0) === (plan || 0);

function addLine(cart, variantId, qty, properties = {}, sellingPlan, parentKey) {
  const ex = cart.lines.find((l) => same(l, variantId, properties, sellingPlan));
  if (ex) {
    ex.qty += qty;
    return ex;
  }
  const line = { uid: rand(16), variantId, qty, properties };
  if (sellingPlan) line.sellingPlan = sellingPlan;
  if (parentKey) line.parentKey = parentKey;
  cart.lines.unshift(line);
  return line;
}
function findLine(cart, ref) {
  if (ref.line) return cart.lines[ref.line - 1];
  if (ref.id == null) return undefined;
  const id = String(ref.id);
  return id.includes(":") ? cart.lines.find((l) => lineKey(l) === id) : cart.lines.find((l) => String(l.variantId) === id);
}
function dropEmpty(cart) {
  const gone = new Set(cart.lines.filter((l) => l.qty <= 0).map(lineKey));
  cart.lines = cart.lines.filter((l) => l.qty > 0 && !(l.parentKey && gone.has(l.parentKey)));
}
function changeLine(cart, ref, quantity, properties, sellingPlan) {
  const line = findLine(cart, ref);
  if (!line) return false;
  if (quantity !== undefined) line.qty = Math.max(0, quantity);
  if (properties) line.properties = properties;
  if (sellingPlan === null) delete line.sellingPlan;
  else if (sellingPlan) line.sellingPlan = sellingPlan;
  dropEmpty(cart);
  return true;
}
function setQuantity(cart, ref, quantity) {
  const line = ref.includes(":") ? cart.lines.find((l) => lineKey(l) === ref) : cart.lines.find((l) => String(l.variantId) === ref);
  if (line) line.qty = Math.max(0, quantity);
  else if (!ref.includes(":") && quantity > 0 && findVariant(ref)) addLine(cart, Number(ref), quantity);
  dropEmpty(cart);
}

const stripHtml = (h) => String(h || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function planOf(product, variantId, planId) {
  if (!planId || !product.js || !product.js.variants) return null;
  const jv = product.js.variants.find((v) => v.id === variantId);
  const alloc = jv && (jv.selling_plan_allocations || []).find((a) => a.selling_plan_id === planId);
  if (!alloc) return null;
  for (const group of product.js.selling_plan_groups || []) {
    const plan = group.selling_plans.find((p) => p.id === planId);
    if (plan) return { alloc, plan, group };
  }
  return null;
}
function linePrices(line, product, variant) {
  const plan = planOf(product, variant.id, line.sellingPlan);
  const price = plan ? plan.alloc.price : cents(variant.price);
  const compare = plan ? plan.alloc.compare_at_price : variant.compareAtPrice ? cents(variant.compareAtPrice) : null;
  const gift = line.properties._gift === "true" && price > 0;
  const final = gift ? 0 : price;
  return { price, compare, final, discount: (price - final) * line.qty, gift, plan };
}
const giftApplication = {
  type: "automatic", key: "5f4a3c0e-free-gift", title: GIFT_DISCOUNT_TITLE, description: null, value: "100.0",
  value_type: "percentage", allocation_method: "each", target_selection: "entitled", target_type: "line_item",
};
function itemJson(line, totalGiftDiscount) {
  const { product, variant } = findVariant(line.variantId);
  const { price, compare, final, discount, gift, plan } = linePrices(line, product, variant);
  const src = variant.image || (product.images[0] && product.images[0].src) || null;
  const img = product.images.find((i) => i.src === src) || product.images[0] || { width: 1000, height: 1000 };
  const defaultOnly = product.variants.length === 1 && variant.title === "Default Title";
  const item = {
    id: variant.id, properties: line.properties, quantity: line.qty, variant_id: variant.id, key: lineKey(line),
    title: defaultOnly ? product.title : `${product.title} - ${variant.title}`,
    price, original_price: price, presentment_price: price / 100, discounted_price: final, line_price: final * line.qty,
    original_line_price: price * line.qty, total_discount: discount,
    discounts: gift ? [{ amount: discount, title: GIFT_DISCOUNT_TITLE }] : [],
    sku: variant.sku || "", grams: 0, vendor: product.vendor, taxable: true, product_id: product.id,
    product_has_only_default_variant: defaultOnly, gift_card: false, final_price: final, final_line_price: final * line.qty,
    url: `${BASE}/products/${product.handle}?variant=${variant.id}`,
    featured_image: src ? { aspect_ratio: img.width / img.height, alt: product.title, height: img.height, url: src, width: img.width } : null,
    image: src, handle: product.handle, requires_shipping: variant.requiresShipping, product_type: product.type || "",
    product_title: product.title, product_description: stripHtml(product.bodyHtml),
    variant_title: defaultOnly ? null : variant.title, variant_options: variant.options,
    options_with_values: product.options.map((o, i) => ({ name: o.name, value: variant.options[i] })),
    line_level_discount_allocations: gift ? [{ amount: discount, discount_application: { ...giftApplication, total_allocated_amount: totalGiftDiscount } }] : [],
    line_level_total_discount: discount,
    variant_compare_at_price: compare, quantity_rule: { min: 1, max: null, increment: 1 }, has_components: false,
  };
  if (plan)
    item.selling_plan_allocation = {
      price_adjustments: [{ position: 1, price: plan.alloc.price }], price: plan.alloc.price, compare_at_price: plan.alloc.compare_at_price,
      per_delivery_price: plan.alloc.per_delivery_price, selling_plan: { ...plan.plan, fixed_selling_plan: false },
    };
  if (line.parentKey) item.parent_line_key = line.parentKey;
  return item;
}
function totals(cart) {
  let original = 0, total = 0, count = 0;
  for (const l of cart.lines) {
    const { product, variant } = findVariant(l.variantId);
    const p = linePrices(l, product, variant);
    original += p.price * l.qty;
    total += p.final * l.qty;
    count += l.qty;
  }
  return { original, total, discount: original - total, count };
}
function cartJson(cart) {
  const t = totals(cart);
  const items = cart.lines.map((l) => itemJson(l, t.discount));
  return {
    token: cart.token, note: cart.note, attributes: cart.attributes, original_total_price: t.original, total_price: t.total,
    total_discount: t.discount, total_weight: 0, item_count: t.count, items, requires_shipping: items.some((i) => i.requires_shipping),
    currency: "USD", items_subtotal_price: t.total, cart_level_discount_applications: [], discount_codes: [],
  };
}

// ---- request helpers ---------------------------------------------------------------------------------------------
function formToObject(entries) {
  const out = {};
  for (const [rawKey, value] of entries) {
    if (typeof value !== "string") continue;
    const parts = rawKey.replace(/\]/g, "").split("[");
    let node = out;
    parts.forEach((part, i) => {
      const key = part === "" ? String(Object.keys(node).length) : part;
      if (i === parts.length - 1) node[key] = value;
      else node = node[key] ??= {};
    });
  }
  return out;
}
async function readBody(request, url) {
  const query = formToObject(url.searchParams.entries());
  if (request.method !== "POST") return query;
  const type = request.headers.get("content-type") || "";
  try {
    if (type.includes("application/json")) return { ...query, ...(await request.json()) };
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) return { ...query, ...formToObject((await request.formData()).entries()) };
    const text = await request.text();
    if (text.trim().startsWith("{")) return { ...query, ...JSON.parse(text) };
    return { ...query, ...formToObject(new URLSearchParams(text).entries()) };
  } catch {
    return query;
  }
}
const list = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const int = (v, f) => {
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) ? n : f;
};
const strings = (v) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])) : {});
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const html = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const cartError = (status, description, message = "Cart Error") => json({ status, message, description }, status);

// ---- Section Rendering API: the section cut out of the static page -------------------------------------------------
const pageCache = new Map();
async function pageHtml(appPath) {
  let p = appPath.replace(/\/+$/, "");
  const m = p.match(/^\/collections\/[^/]+\/products\/(.+)$/);
  if (m) p = "/products/" + m[1];
  if (!pageCache.has(p)) pageCache.set(p, fetch(BASE + p + "/").then((r) => (r.ok ? r.text() : fetch(BASE + "/").then((x) => x.text()))));
  return pageCache.get(p);
}
function cutElement(doc, start) {
  const tagName = doc.slice(start + 1).match(/^[a-zA-Z0-9-]+/)[0].toLowerCase();
  const re = new RegExp(`<(/?)${tagName}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(doc))) {
    if (m[1]) depth--;
    else if (!m[0].endsWith("/>")) depth++;
    if (depth === 0) return doc.slice(start, re.lastIndex);
  }
  return doc.slice(start);
}
async function renderSection(id, appPath, q) {
  if (id === "predictive-search") return renderPredictiveSearch(q || "", 4);
  const doc = await pageHtml(appPath);
  const type = id.includes("__") ? id.split("__").pop() : id;
  let i = doc.indexOf(`id="shopify-section-${id}"`);
  if (i < 0) {
    const m = doc.match(new RegExp(`id="shopify-section-[^"]*__${type.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    i = m ? m.index : -1;
  }
  if (i < 0) return null;
  const start = doc.lastIndexOf("<", i);
  return cutElement(doc, start);
}
async function sectionsFor(body, fallbackPath) {
  const ids = (Array.isArray(body.sections) ? body.sections.map(String) : String(body.sections || "").split(",")).map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return undefined;
  let p = fallbackPath;
  if (typeof body.sections_url === "string") {
    try {
      p = appPathOf(new URL(body.sections_url, self.location.origin).pathname);
    } catch {}
  }
  const out = {};
  for (const id of ids) out[id] = await renderSection(id, p);
  return out;
}

// ---- search (src/lib/render/search.ts) ---------------------------------------------------------------------------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const norm = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function matcher(q) {
  const terms = norm(q).split(" ").filter(Boolean);
  return (fields) => {
    if (!terms.length) return false;
    const words = norm(fields.join(" ")).split(" ");
    return terms.every((t, i) => words.some((w) => (i === terms.length - 1 ? w.startsWith(t) : w === t || w.startsWith(t))));
  };
}
async function searchProducts(q) {
  const products = await catalog();
  const cards = ((await data("cards.json")) || {}).cards || {};
  const m = matcher(q);
  return products.filter((p) => !p.hidden && cards[p.handle] && m([p.title, p.type, p.vendor, ...p.variants.map((v) => v.title), ...p.tags]));
}
async function card(handle, sectionId, query = "") {
  const d = (await data("cards.json")) || { cards: {} };
  let h = d.cards[handle].replaceAll("__SECTION_ID__", sectionId);
  if (query) h = h.split(`href="${BASE}/products/${handle}"`).join(`href="${BASE}/products/${handle}${query}"`);
  return `${d.style || ""}${h}${d.script || ""}`;
}
const pageTitle = (t) => t.replace(/\s+[–|-]\s+DoggySpout\s*$/i, "").trim();
async function renderPredictiveSearch(q, limit = 4) {
  const m = matcher(q);
  const ps = new URLSearchParams({ _psq: q, _psid: "bb5ee6d8d", _ss: "e" });
  const link = (i) => `?_pos=${i + 1}&${ps.toString().replace(/\+/g, "%20")}`;
  const prods = (await searchProducts(q)).slice(0, limit);
  const cols = ((await data("collections.json")) || []).filter((c) => c.handle !== "all" && m([c.title])).slice(0, limit);
  const titles = (await data("page-titles.json")) || {};
  const pages = Object.entries(titles).filter(([, t]) => m([pageTitle(t)])).slice(0, limit);
  let out = `<div id="shopify-section-predictive-search" class="shopify-section">`;
  if (prods.length) out += `<div data-type-products>${(await Promise.all(prods.map((p, i) => card(p.handle, "predictive-search", link(i))))).join("")}</div>`;
  if (cols.length)
    out += ` <div data-type-collections> <p class="h6 predictive__label">Collections:</p> <ul class="no-bullets">${cols.map((c, i) => ` <li> <a href="${BASE}/collections/${c.handle}${link(i)}"> ${esc(c.title)} </a> </li>`).join("")} </ul> </div>`;
  if (pages.length)
    out += ` <div data-type-pages> <p class="h6 predictive__label">Pages:</p> <ul class="no-bullets">${pages.map(([k, t], i) => `<li> <a href="${BASE}/${k.replace("__", "/")}${link(i)}"> ${esc(pageTitle(t))} </a> </li>`).join("")}</ul> </div>`;
  return out + ` </div>`;
}
async function predictiveJson(q, limit = 10) {
  const found = (await searchProducts(q)).slice(0, limit);
  return {
    resources: {
      results: {
        products: found.map((p) => ({
          id: p.id, title: p.title, handle: p.handle, url: `${BASE}/products/${p.handle}`, vendor: p.vendor, type: p.type,
          price: ((p.variants[0] && p.variants[0].price) || 0).toFixed(2), image: (p.images[0] && p.images[0].src) || null,
          available: p.variants.some((v) => v.available),
        })),
        collections: [], pages: [], articles: [], queries: [],
      },
    },
  };
}
const PER_PAGE = 28;
async function renderSearchPage(q, page) {
  let doc = await fetch(BASE + "/_data/search-results.html").then((r) => r.text());
  const found = await searchProducts(q);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  page = Math.min(Math.max(1, page), pages);
  const mainAt = doc.indexOf("<main");
  if (mainAt < 0) return doc;
  let head = doc.slice(0, mainAt);
  let main = doc.slice(mainAt);
  const sid = (main.match(/id="shopify-section-([^"]+)"/) || [])[1] || "";
  head = head.replace(/(<input type="search" name="q" value=")[^"]*/g, `$1${esc(q)}`);
  main = main.replace(/(<input type="search" name="q" value=")[^"]*/, `$1${esc(q)}`);
  main = main.replace(/(collection-filter__item--count[^>]*>)\s*\d+ results?/, `$1${found.length} result${found.length === 1 ? "" : "s"}`);
  const gridStart = main.indexOf('<div class="grid grid--uniform">', main.indexOf("collection-filter__item--count"));
  const pagStart = main.indexOf('<div class="pagination"', gridStart);
  if (gridStart >= 0 && pagStart >= 0) {
    const items = (await Promise.all(found.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((p) => card(p.handle, sid)))).join("");
    const qs = (n) => `${BASE}/search?page=${n}&amp;q=${encodeURIComponent(q)}`;
    let pag = "";
    if (pages > 1) {
      pag = `<div class="pagination">`;
      if (page > 1) pag += ` <span class="prev"> <a href="${qs(page - 1)}" title="Previous">&larr;</a> </span>`;
      for (let n = 1; n <= pages; n++) pag += n === page ? ` <span class="page current">${n}</span>` : ` <span class="page"> <a href="${qs(n)}">${n}</a> </span>`;
      pag += ` </div>`;
    }
    const pagEnd = main.indexOf("</div>", pagStart) + 6;
    const nextSpan = main.indexOf('<span class="next">', pagStart);
    const realEnd = nextSpan > 0 && nextSpan < pagStart + 2000 ? main.indexOf("</div>", main.indexOf("</span>", main.indexOf("</a>", nextSpan))) + 6 : pagEnd;
    main = main.slice(0, gridStart) + '<div class="grid grid--uniform"> ' + items + pag + main.slice(realEnd);
  }
  doc = head + main;
  doc = doc.replace(/<title>[\s\S]*?<\/title>/, `<title>Search: ${found.length} result${found.length === 1 ? "" : "s"} found for "${esc(q)}" – DoggySpout</title>`);
  return doc;
}

// ---- app stand-ins (src/app/alia, src/app/jdgm, src/app/kaching) -------------------------------------------------
async function alia(request, p) {
  const read = (f) => fetch(BASE + "/_data/alia/" + f).then((r) => r.text());
  const j = (body) => new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  if (p.startsWith("public/") && p.endsWith(".js")) {
    const file = p.startsWith("public/launcher/") ? "launcher.js" : p.slice("public/".length);
    if (!/^[a-z-]+\.js$/.test(file)) return new Response("", { status: 404 });
    return new Response(await read(file), { headers: { "content-type": "application/javascript; charset=utf-8" } });
  }
  if (p === "launcher/users/partial") return j(await read("users-partial.json"));
  if (p === "launcher/users") return j(await read("users.json"));
  if (p === "launcher/user-flows") return j(await read("user-flows.json"));
  if (p === "user/claimed-rewards/all") return j(await read("claimed-rewards.json"));
  if (p === "user/settings") return j(await read("settings.json"));
  if (p === "user/user-flows" && request.method === "PUT") {
    const state = await request.json().catch(() => ({}));
    return j(JSON.stringify({ state, updatedAt: new Date().toISOString() }));
  }
  if (p === "launcher/user-actions" && request.method === "POST") {
    const action = await request.json().catch(() => ({}));
    return j(JSON.stringify({ ...action, type: action && action.data && action.data.type, id: 1, createdAt: new Date().toISOString() }));
  }
  return request.method === "GET" ? j("{}") : new Response(null, { status: 204 });
}
async function kaching(request, p, url) {
  if (p !== "graphql.json") return new Response(null, { status: 204 });
  const body = await request.json().catch(() => ({}));
  const op = url.searchParams.get("operation_name") || ((body.query || "").match(/query\s+(\w+)/) || [])[1] || "";
  if (op === "FetchNativeBundleProductIds") {
    const nodes = ((body.variables && body.variables.productGIDs) || []).map((id) => ({ id, variants: { nodes: [{ requiresComponents: false }] } }));
    return json({ data: { nodes } });
  }
  if (/^\w+$/.test(op)) {
    const r = await fetch(BASE + "/_data/kaching/" + op + ".json");
    if (r.ok) return new Response(await r.text(), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
  return json({ data: {} });
}

const PAYMENT_DISABLED = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Démo portfolio : paiement désactivé</title></head><body style="font:16px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f6f6f6"><div style="background:#fff;padding:32px 40px;border-radius:8px;box-shadow:0 2px 12px rgba(0,0,0,.08);text-align:center;max-width:460px"><h1 style="font-size:22px;margin:0 0 12px">Démo portfolio : paiement désactivé</h1><p style="margin:0 0 20px;color:#444">Ce site est une reproduction réalisée pour mon portfolio, ce n'est pas la boutique officielle. Aucun achat n'est possible.</p><a href="${BASE}/cart/" style="color:#111">← Retour au panier</a></div></body></html>`;

// ---- routing -------------------------------------------------------------------------------------------------------
function appPathOf(pathname) {
  return pathname === BASE ? "/" : pathname.startsWith(BASE + "/") ? pathname.slice(BASE.length) : pathname;
}

async function cartRoute(action, request, url, appPath) {
  const cart = await loadCart();
  const body = await readBody(request, url);
  const refPath = (() => {
    try {
      return appPathOf(new URL(request.referrer || BASE + "/").pathname);
    } catch {
      return "/";
    }
  })();
  const respond = async (c) => {
    const payload = cartJson(c);
    const s = await sectionsFor(body, refPath);
    if (s) payload.sections = s;
    await saveCart(c);
    return json(payload);
  };
  switch (action) {
    case "get":
      return json(cartJson(cart));
    case "add": {
      const requested = body.items
        ? list(body.items)
        : body.id != null
          ? [{ id: body.id, quantity: body.quantity, properties: body.properties, selling_plan: body.selling_plan, parent_line_key: body.parent_line_key }]
          : [];
      if (!requested.length) return cartError(400, "Parameter Missing or Invalid: Required parameter missing or invalid: items", "Parameter Missing or Invalid");
      const added = [];
      for (const it of requested) {
        const found = findVariant(int(it.id, -1));
        if (!found) return cartError(404, "Cannot find variant");
        if (!found.variant.available) return cartError(422, `The product '${found.product.title}' is already sold out.`);
        const plan = it.selling_plan ? int(it.selling_plan, 0) || undefined : undefined;
        added.push(addLine(cart, found.variant.id, Math.max(1, int(it.quantity, 1)), strings(it.properties), plan, typeof it.parent_line_key === "string" ? it.parent_line_key : undefined));
      }
      const t = totals(cart);
      const items = added.map((l) => itemJson(l, t.discount));
      const payload = body.items ? { items } : { ...items[0] };
      const s = await sectionsFor(body, refPath);
      if (s) payload.sections = s;
      await saveCart(cart);
      return json(payload);
    }
    case "change": {
      const quantity = int(body.quantity, NaN);
      const line = body.line != null ? int(body.line, 0) : undefined;
      const props = body.properties ? strings(body.properties) : undefined;
      const plan = body.selling_plan === null || body.selling_plan === "" ? null : body.selling_plan ? int(body.selling_plan, 0) : undefined;
      if (Number.isNaN(quantity) && !props && plan === undefined) return cartError(400, "Parameter Missing or Invalid: Required parameter missing or invalid: quantity", "Parameter Missing or Invalid");
      if (!changeLine(cart, { id: body.id, line }, Number.isNaN(quantity) ? undefined : quantity, props, plan)) return cartError(400, "Cannot find line item to update");
      if (typeof body.note === "string") cart.note = body.note;
      return respond(cart);
    }
    case "update":
      if (typeof body.note === "string") cart.note = body.note;
      if (body.attributes) cart.attributes = { ...cart.attributes, ...strings(body.attributes) };
      applyUpdates(cart, body.updates);
      return respond(cart);
    case "clear":
      return respond({ ...emptyCart(), token: cart.token });
    case "submit": {
      if (body.checkout != null || body.goto_pp != null || body.goto_gc != null) return html(PAYMENT_DISABLED);
      if (typeof body.note === "string") cart.note = body.note;
      applyUpdates(cart, body.updates);
      await saveCart(cart);
      return Response.redirect(BASE + "/cart/", 303);
    }
  }
  return cartError(404, "Not found", "Not Found");
}
function applyUpdates(cart, updates) {
  if (!updates || typeof updates !== "object") return;
  if (Array.isArray(updates) || Object.keys(updates).every((k) => /^\d+$/.test(k) && Number(k) < 1000)) {
    const lines = [...cart.lines];
    list(updates).forEach((q, i) => {
      if (lines[i]) lines[i].qty = Math.max(0, int(q, lines[i].qty));
    });
    cart.lines = cart.lines.filter((l) => l.qty > 0);
    return;
  }
  for (const [ref, q] of Object.entries(updates)) setQuantity(cart, ref, int(q, 0));
}

const SIZE = /_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+$)/i;
const STATIC_ROOTS = /^\/(?:cdn|ext|extensions|tp|geo|alia-files|kaching-assets|_next|products|collections|pages|blogs|policies|search|variants|_data)(?:\/|$)/;

async function route(request) {
  const url = new URL(request.url);
  const p = appPathOf(url.pathname);
  const prefixed = url.pathname === BASE || url.pathname.startsWith(BASE + "/");

  if (p === "/cart.js" || p === "/cart.json") return cartRoute("get", request, url, p);
  const ca = p.match(/^\/cart\/(add|change|update|clear)(?:\.js|\.json)?$/);
  if (ca) return cartRoute(ca[1], request, url, p);
  if ((p === "/cart" || p === "/cart/") && request.method === "POST") return cartRoute("submit", request, url, p);
  if (p === "/checkout" || p.startsWith("/checkout/") || p.startsWith("/checkouts/")) return html(PAYMENT_DISABLED);
  if (p.startsWith("/search/suggest")) {
    const q = url.searchParams.get("q") || "";
    const limit = parseInt(url.searchParams.get("resources[limit]") || "4", 10) || 4;
    if (url.searchParams.get("section_id") || !p.endsWith(".json")) return html(await renderPredictiveSearch(q, limit));
    return json(await predictiveJson(q, limit));
  }
  if (p.startsWith("/alia/")) return alia(request, p.slice("/alia/".length));
  if (/^\/(?:launcher|user|users|prisms|poll-answers|lesson-status|shortlinks)\//.test(p)) return alia(request, p.slice(1));
  if (p.startsWith("/jdgm/")) return request.method === "GET" ? json({}) : new Response(null, { status: 204 });
  if (p.startsWith("/kaching/")) return kaching(request, p.slice("/kaching/".length), url);
  if (url.searchParams.has("section_id") || url.searchParams.has("sections")) {
    const sections = url.searchParams.get("sections");
    if (sections != null) {
      const out = {};
      for (const id of sections.split(",").map((s) => s.trim()).filter(Boolean)) out[id] = await renderSection(id, p);
      return json(out);
    }
    const h = await renderSection(url.searchParams.get("section_id") || "", p, url.searchParams.get("q"));
    return h == null ? new Response("", { status: 404 }) : html(h);
  }
  if ((p === "/search" || p === "/search/") && url.searchParams.get("q") && request.mode === "navigate")
    return html(await renderSearchPage(url.searchParams.get("q"), parseInt(url.searchParams.get("page") || "1", 10) || 1));
  // the theme's non-AJAX forms (newsletter, contact) post to the store: nothing is sent
  if (request.method === "POST" && request.mode === "navigate") return Response.redirect(request.referrer || BASE + "/", 303);

  // root-relative URL built at runtime outside the repo prefix
  if (!prefixed && url.origin === self.location.origin && STATIC_ROOTS.test(p)) {
    if (request.mode === "navigate") return Response.redirect(BASE + p + url.search, 302);
    return cdnFetch(new Request(BASE + p + url.search, { headers: request.headers, credentials: "same-origin" }));
  }
  if (prefixed && p.startsWith("/cdn/")) return cdnFetch(request);
  return null;
}

/** Shopify CDN size variants built at runtime: the local original when that size was not downloaded. */
async function cdnFetch(request) {
  const res = await fetch(request);
  if (res.status !== 404) return res;
  const u = new URL(request.url);
  if (!SIZE.test(u.pathname)) return res;
  for (const alt of [u.pathname.replace(SIZE, ""), u.pathname.replace(SIZE, "").replace(/\.webp$/i, ".png")]) {
    const r = await fetch(alt);
    if (r.ok) return r;
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      try {
        const r = await route(event.request);
        if (r) return r;
      } catch (e) {
        console.warn("[demo sw]", e);
      }
      return fetch(event.request);
    })(),
  );
});
