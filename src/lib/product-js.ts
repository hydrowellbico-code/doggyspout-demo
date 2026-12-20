import "server-only";
import type { Product } from "@/lib/products";

/** Shopify `/products/<handle>.js` (rewritten here by src/proxy.ts): the captured payload, else one built from /products.json. */
export function productJs(p: Product) {
  if ("variants" in p.js && p.js.variants?.length) return p.js;
  const cents = (n: number | null) => (n == null ? null : Math.round(n * 100));
  const prices = p.variants.map((v) => cents(v.price)!);
  return {
    id: p.id,
    title: p.title,
    handle: p.handle,
    description: p.bodyHtml,
    vendor: p.vendor,
    type: p.type,
    tags: p.tags,
    price: Math.min(...prices),
    price_min: Math.min(...prices),
    price_max: Math.max(...prices),
    available: p.variants.some((v) => v.available),
    price_varies: new Set(prices).size > 1,
    compare_at_price: cents(p.variants[0]?.compareAtPrice ?? null),
    variants: p.variants.map((v) => ({
      id: v.id,
      title: v.title,
      option1: v.options[0] ?? null,
      option2: v.options[1] ?? null,
      option3: v.options[2] ?? null,
      sku: v.sku,
      requires_shipping: v.requiresShipping,
      taxable: true,
      featured_image: v.image ? { src: v.image } : null,
      available: v.available,
      name: v.title === "Default Title" ? p.title : `${p.title} - ${v.title}`,
      public_title: v.title === "Default Title" ? null : v.title,
      options: v.options,
      price: cents(v.price),
      compare_at_price: cents(v.compareAtPrice),
      quantity_rule: { min: 1, max: null, increment: 1 },
      requires_selling_plan: false,
      selling_plan_allocations: [],
    })),
    images: p.images.map((i) => i.src),
    featured_image: p.images[0]?.src ?? null,
    options: p.options.map((o, i) => ({ name: o.name, position: i + 1, values: o.values })),
    media: p.images.map((i, n) => ({ alt: i.alt, id: p.id * 10 + n, position: n + 1, aspect_ratio: i.width / i.height, height: i.height, media_type: "image", src: i.src, width: i.width })),
    requires_selling_plan: false,
    selling_plan_groups: [],
  };
}

