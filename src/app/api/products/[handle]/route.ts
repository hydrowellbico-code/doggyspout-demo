import { NextResponse, type NextRequest } from "next/server";
import { getProduct } from "@/lib/products";
import { productJs } from "@/lib/product-js";

type Js = ReturnType<typeof productJs>;

const money = (cents: number | null | undefined) => (cents == null ? null : (cents / 100).toFixed(2));

/** Shopify `/products/<handle>.json` shape ({ product: … }, prices as strings), read by app scripts (Bloggle blocks). */
function productJson(js: Js) {
  const p = js as Record<string, unknown> & Js;
  const images = ((p.images as string[] | undefined) ?? []).map((src, i) => ({ id: i + 1, position: i + 1, src, alt: null }));
  const featured = typeof p.featured_image === "string" ? p.featured_image : images[0]?.src ?? null;
  return {
    product: {
      id: p.id,
      title: p.title,
      handle: p.handle,
      vendor: p.vendor,
      product_type: p.type,
      body_html: p.description ?? "",
      tags: Array.isArray(p.tags) ? (p.tags as string[]).join(", ") : "",
      variants: p.variants.map((v, i) => ({
        id: v.id,
        product_id: p.id,
        title: v.title,
        price: money(v.price),
        compare_at_price: money(v.compare_at_price),
        position: i + 1,
        sku: (v as Record<string, unknown>).sku ?? null,
        available: v.available,
      })),
      images,
      image: featured ? { src: featured, alt: null } : null,
    },
  };
}

export async function GET(request: NextRequest, ctx: RouteContext<"/api/products/[handle]">) {
  const { handle } = await ctx.params;
  const product = getProduct(decodeURIComponent(handle));
  if (!product) return NextResponse.json({ status: 404, message: "Not Found", description: "Not Found" }, { status: 404 });
  const js = productJs(product);
  const original = request.headers.get("x-shopify-path") ?? request.nextUrl.searchParams.get("path") ?? "";
  const asJson = original.endsWith(".json");
  return NextResponse.json(asJson ? productJson(js) : js);
}
