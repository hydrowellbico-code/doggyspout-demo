import { NextResponse } from "next/server";
import { findVariant } from "@/lib/products";
import { productJs } from "@/lib/product-js";

/** Shopify `/variants/<id>.js` (gift-sync.js reads it): the variant of the product payload. */
export async function GET(_request: Request, ctx: RouteContext<"/api/variants/[id]">) {
  const { id } = await ctx.params;
  const found = findVariant(Number(id));
  if (!found) return NextResponse.json({ status: 404, message: "Not Found", description: "Not Found" }, { status: 404 });
  const js = productJs(found.product) as { variants: { id: number }[] };
  const v = js.variants.find((x) => x.id === found.variant.id);
  return NextResponse.json({ ...v, product_id: found.product.id });
}
