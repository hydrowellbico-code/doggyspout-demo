import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Maps the Shopify storefront AJAX endpoints the original theme scripts call onto local route handlers:
 *   /cart.js, /cart/{add,change,update,clear}.js      -> /api/cart/<action>
 *   POST /cart (cart form / checkout button)          -> /api/cart/submit
 *   /products/<handle>.js                              -> /api/products/<handle>
 *   /search/suggest                                    -> /api/search-suggest
 *   any page URL with ?section_id= / ?sections=        -> /api/sections (Section Rendering API)
 * Page requests carry their path / query as headers (the layout picks the template's <body> from them).
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl;
  const path = url.pathname;
  const headers = new Headers(request.headers);
  headers.set("x-shopify-path", path);
  headers.set("x-shopify-search", url.search);
  const to = (pathname: string) => {
    const dest = url.clone();
    dest.pathname = pathname;
    dest.searchParams.set("path", path);
    return NextResponse.rewrite(dest, { request: { headers } });
  };
  if (path === "/cart.js" || path === "/cart.json") return to("/api/cart/get");
  const cartAction = path.match(/^\/cart\/(add|change|update|clear)(?:\.js|\.json)?$/);
  if (cartAction) return to(`/api/cart/${cartAction[1]}`);
  if (path === "/cart" && request.method === "POST") return to("/api/cart/submit");
  const productJs = path.match(/^\/products\/([^/]+)\.(?:js|json)$/);
  if (productJs) return to(`/api/products/${productJs[1]}`);
  const variantJs = path.match(/^\/variants\/(\d+)\.js$/);
  if (variantJs) return to(`/api/variants/${variantJs[1]}`);
  // Shopify checkout is out of scope (like the previous clones): back to the cart page
  if (path === "/checkout" || path.startsWith("/checkouts/")) return NextResponse.redirect(new URL("/cart", url), 303);
  // store URL redirect (Shopify admin): the old handle points at the 2.2L fountain
  if (path === "/products/stainless") return NextResponse.redirect(new URL("/products/2-2l-fountain" + url.search, url), 301);
  if (path.startsWith("/search/suggest")) return to("/api/search-suggest");
  // Alia popup app: its scripts resolve API paths against the origin root (src/app/alia serves them)
  if (/^\/(?:launcher|user|users|prisms|poll-answers|lesson-status|shortlinks)\//.test(path)) return to(`/alia${path}`);
  if (url.searchParams.has("section_id") || url.searchParams.has("sections")) return to("/api/sections");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/|api/|cdn/|css/|js/|vendor/|tp/|geo/|alia/|alia-files/|kaching/|kaching-assets/|jdgm/|favicon|icon|extensions/).*)"],
};
