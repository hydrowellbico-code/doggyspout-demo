import "server-only";
import crypto from "node:crypto";
import { findVariant, type Product, type Variant } from "@/lib/products";

/**
 * Local "mini Shopify" cart. State lives in the `ks_cart` cookie; everything Shopify computes (keys, totals,
 * discount allocations, selling plan prices) is derived here, in the exact `/cart.js` shape the theme's cart drawer
 * (cart-drawer.js, gift-sync.js) reads.
 *
 * Store rules reproduced: free gifts are lines added by gift-sync.js with `properties._gift = "true"`; the live store
 * makes them free with an automatic discount titled "FREE" (cd-config `giftDiscountTitle`), allocated per line.
 */
export const CART_COOKIE = "ks_cart";
const GIFT_DISCOUNT_TITLE = "FREE";

export type StoredLine = { uid: string; variantId: number; qty: number; properties: Record<string, string>; sellingPlan?: number; parentKey?: string };
export type CartState = { token: string; note: string; attributes: Record<string, string>; lines: StoredLine[] };

const cents = (dollars: number) => Math.round(dollars * 100);
const md5 = (s: string) => crypto.createHash("md5").update(s).digest("hex");
const newToken = () => `hWN${crypto.randomBytes(12).toString("base64url")}?key=${crypto.randomBytes(16).toString("hex")}`;
const uid = () => crypto.randomBytes(6).toString("hex");

export function emptyCart(): CartState {
  return { token: newToken(), note: "", attributes: {}, lines: [] };
}

export function parseCartCookieHeader(header: string | undefined | null): CartState {
  const match = (header ?? "").split(/;\s*/).find((c) => c.startsWith(`${CART_COOKIE}=`));
  return parseCart(match?.slice(CART_COOKIE.length + 1));
}

export function parseCart(raw: string | undefined | null): CartState {
  if (!raw) return emptyCart();
  try {
    let value = raw;
    for (let i = 0; i < 2 && !value.startsWith("{"); i++) value = decodeURIComponent(value);
    const data = JSON.parse(value) as Partial<CartState>;
    const lines = Array.isArray(data.lines)
      ? data.lines.filter((l): l is StoredLine => !!l && typeof l.variantId === "number" && l.qty > 0 && !!findVariant(l.variantId))
      : [];
    return {
      token: typeof data.token === "string" ? data.token : newToken(),
      note: typeof data.note === "string" ? data.note : "",
      attributes: data.attributes && typeof data.attributes === "object" ? data.attributes : {},
      lines: lines.map((l) => ({ ...l, uid: l.uid || uid(), properties: l.properties ?? {} })),
    };
  } catch {
    return emptyCart();
  }
}

export const serializeCart = (cart: CartState) => JSON.stringify(cart);
export const cartCookieHeader = (cart: CartState) => `${CART_COOKIE}=${encodeURIComponent(serializeCart(cart))}`;

export const lineKey = (line: StoredLine) => `${line.variantId}:${md5(line.uid)}`;

const sameLine = (a: StoredLine, variantId: number, properties: Record<string, string>, sellingPlan?: number) =>
  a.variantId === variantId && JSON.stringify(a.properties) === JSON.stringify(properties) && (a.sellingPlan ?? 0) === (sellingPlan ?? 0);

/** Shopify appends new lines at the top of the cart; same variant + properties + plan increments the line. */
export function addLine(cart: CartState, variantId: number, qty: number, properties: Record<string, string> = {}, sellingPlan?: number, parentKey?: string) {
  const existing = cart.lines.find((l) => sameLine(l, variantId, properties, sellingPlan));
  if (existing) {
    existing.qty += qty;
    return existing;
  }
  const line: StoredLine = { uid: uid(), variantId, qty, properties, ...(sellingPlan ? { sellingPlan } : {}), ...(parentKey ? { parentKey } : {}) };
  cart.lines.unshift(line);
  return line;
}

export function findLine(cart: CartState, ref: { id?: string | number; line?: number }) {
  if (ref.line) return cart.lines[ref.line - 1];
  if (ref.id == null) return undefined;
  const id = String(ref.id);
  return id.includes(":") ? cart.lines.find((l) => lineKey(l) === id) : cart.lines.find((l) => String(l.variantId) === id);
}

export function changeLine(cart: CartState, ref: { id?: string | number; line?: number }, quantity: number | undefined, properties?: Record<string, string>, sellingPlan?: number | null) {
  const line = findLine(cart, ref);
  if (!line) return false;
  if (quantity !== undefined) line.qty = Math.max(0, quantity);
  if (properties) line.properties = properties;
  if (sellingPlan === null) delete line.sellingPlan;
  else if (sellingPlan) line.sellingPlan = sellingPlan;
  dropEmpty(cart);
  return true;
}

/** Removing a parent line removes the lines attached to it (gifts with `parent_line_key`), like Shopify nested lines. */
function dropEmpty(cart: CartState) {
  const gone = new Set(cart.lines.filter((l) => l.qty <= 0).map(lineKey));
  cart.lines = cart.lines.filter((l) => l.qty > 0 && !(l.parentKey && gone.has(l.parentKey)));
}

export function setQuantity(cart: CartState, ref: string, quantity: number) {
  const line = ref.includes(":") ? cart.lines.find((l) => lineKey(l) === ref) : cart.lines.find((l) => String(l.variantId) === ref);
  if (line) line.qty = Math.max(0, quantity);
  else if (!ref.includes(":") && quantity > 0) {
    const id = Number(ref);
    if (findVariant(id)) addLine(cart, id, quantity);
  }
  dropEmpty(cart);
}

const stripHtml = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function planOf(product: Product, variantId: number, planId?: number) {
  if (!planId || !("variants" in product.js)) return null;
  const jsVariant = product.js.variants.find((v) => v.id === variantId);
  const alloc = jsVariant?.selling_plan_allocations?.find((a) => a.selling_plan_id === planId);
  if (!alloc) return null;
  for (const group of product.js.selling_plan_groups ?? []) {
    const plan = group.selling_plans.find((p) => p.id === planId);
    if (plan) return { alloc, plan, group };
  }
  return null;
}

function linePrices(line: StoredLine, product: Product, variant: Variant) {
  const plan = planOf(product, variant.id, line.sellingPlan);
  const price = plan ? plan.alloc.price : cents(variant.price);
  const compare = plan ? plan.alloc.compare_at_price : variant.compareAtPrice ? cents(variant.compareAtPrice) : null;
  const gift = line.properties._gift === "true" && price > 0;
  const final = gift ? 0 : price;
  return { price, compare, final, discount: (price - final) * line.qty, gift, plan };
}

const giftApplication = {
  type: "automatic",
  key: "5f4a3c0e-free-gift",
  title: GIFT_DISCOUNT_TITLE,
  description: null,
  value: "100.0",
  value_type: "percentage",
  allocation_method: "each",
  target_selection: "entitled",
  target_type: "line_item",
};

function featured(product: Product, variant: Variant) {
  const src = variant.image ?? product.images[0]?.src ?? null;
  const img = product.images.find((i) => i.src === src) ?? product.images[0];
  return { src, width: img?.width ?? 1000, height: img?.height ?? 1000 };
}

export function itemJson(line: StoredLine, totalGiftDiscount: number) {
  const { product, variant } = findVariant(line.variantId)!;
  const { price, compare, final, discount, gift, plan } = linePrices(line, product, variant);
  const img = featured(product, variant);
  const defaultOnly = product.variants.length === 1 && variant.title === "Default Title";
  return {
    id: variant.id,
    properties: line.properties,
    quantity: line.qty,
    variant_id: variant.id,
    key: lineKey(line),
    title: defaultOnly ? product.title : `${product.title} - ${variant.title}`,
    price,
    original_price: price,
    presentment_price: price / 100,
    discounted_price: final,
    line_price: final * line.qty,
    original_line_price: price * line.qty,
    total_discount: discount,
    discounts: gift ? [{ amount: discount, title: GIFT_DISCOUNT_TITLE }] : [],
    sku: variant.sku ?? "",
    grams: 0,
    vendor: product.vendor,
    taxable: true,
    product_id: product.id,
    product_has_only_default_variant: defaultOnly,
    gift_card: false,
    final_price: final,
    final_line_price: final * line.qty,
    url: `/products/${product.handle}?variant=${variant.id}`,
    featured_image: img.src ? { aspect_ratio: img.width / img.height, alt: product.title, height: img.height, url: img.src, width: img.width } : null,
    image: img.src,
    handle: product.handle,
    requires_shipping: variant.requiresShipping,
    product_type: product.type ?? "",
    product_title: product.title,
    product_description: stripHtml(product.bodyHtml ?? ""),
    variant_title: defaultOnly ? null : variant.title,
    variant_options: variant.options,
    options_with_values: product.options.map((o, i) => ({ name: o.name, value: variant.options[i] })),
    line_level_discount_allocations: gift
      ? [{ amount: discount, discount_application: { ...giftApplication, total_allocated_amount: totalGiftDiscount } }]
      : [],
    line_level_total_discount: discount,
    ...(plan
      ? {
          selling_plan_allocation: {
            price_adjustments: [{ position: 1, price: plan.alloc.price }],
            price: plan.alloc.price,
            compare_at_price: plan.alloc.compare_at_price,
            per_delivery_price: plan.alloc.per_delivery_price,
            selling_plan: { ...plan.plan, fixed_selling_plan: false },
          },
        }
      : {}),
    variant_compare_at_price: compare,
    quantity_rule: { min: 1, max: null, increment: 1 },
    has_components: false,
    ...(line.parentKey ? { parent_line_key: line.parentKey } : {}),
  };
}

export function cartTotals(cart: CartState) {
  let original = 0, total = 0, count = 0;
  for (const line of cart.lines) {
    const { product, variant } = findVariant(line.variantId)!;
    const p = linePrices(line, product, variant);
    original += p.price * line.qty;
    total += p.final * line.qty;
    count += line.qty;
  }
  return { original, total, discount: original - total, count };
}

export function cartJson(cart: CartState) {
  const { original, total, discount, count } = cartTotals(cart);
  const items = cart.lines.map((l) => itemJson(l, discount));
  return {
    token: cart.token,
    note: cart.note,
    attributes: cart.attributes,
    original_total_price: original,
    total_price: total,
    total_discount: discount,
    total_weight: 0,
    item_count: count,
    items,
    requires_shipping: items.some((i) => i.requires_shipping),
    currency: "USD",
    items_subtotal_price: total,
    cart_level_discount_applications: [] as unknown[],
    discount_codes: [] as unknown[],
  };
}
