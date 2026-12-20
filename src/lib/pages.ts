import { capturedPages } from "@/lib/sections";

/** URL segments -> key of the captured page ("products/doggyspout-v1" -> "products__doggyspout-v1"). */
export function pageKeyFor(segments: string[] = [], query?: string, page = 1): string {
  if (segments.length === 0) return "index";
  if (segments[0] === "collections" && segments[2] === "products" && segments[3]) return `products__${segments[3]}`;
  const key = segments.join("__");
  // the captured results page for its own query; any other query is rendered by src/lib/render/search.ts
  if (key === "search" && query) return query === "fountain" && page === 1 ? "search__q_q-fountain" : `search__q:${page}:${query}`;
  return key;
}

export function pageKeyForPath(path: string, search = ""): string {
  const sp = new URLSearchParams(search);
  const q = sp.get("q") ?? undefined;
  let segs: string[];
  try {
    segs = path.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    segs = path.split("/").filter(Boolean);
  }
  return pageKeyFor(segs, q, Number(sp.get("page")) || 1);
}

/** Shopify template name of each page (body class `template-<name>`). */
export function pageTypeFor(key: string): string {
  if (key === "index") return "index";
  if (key.startsWith("products__")) return "product";
  if (key === "collections") return "list-collections";
  if (key.startsWith("collections__")) return "collection";
  if (key.startsWith("blogs__")) return key.split("__").length > 2 ? "article" : "blog";
  if (key.startsWith("search")) return "search";
  if (key === "cart") return "cart";
  if (key.startsWith("account__")) return "customers/login";
  if (key.startsWith("policies__")) return "policy";
  return "page";
}

/** Captured page whose chrome (head, groups, body) a non-captured URL of the same template uses. */
const FALLBACK: Record<string, string> = {
  product: "products__the-doggyspout%E2%84%A2",
  collection: "collections__all",
  blog: "blogs__news",
  article: "blogs__news__drink-more-water",
  page: "pages__faqs",
  search: "search",
};

export function resolvePage(key: string) {
  if (capturedPages[key]) return { key, page: capturedPages[key], own: true };
  const fb = key.startsWith("search__q:") ? "search__q_q-fountain" : FALLBACK[pageTypeFor(key)];
  return fb && capturedPages[fb] ? { key: fb, page: capturedPages[fb], own: false } : null;
}
