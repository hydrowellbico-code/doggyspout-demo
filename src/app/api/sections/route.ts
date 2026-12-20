import type { NextRequest } from "next/server";
import { renderSection } from "@/lib/render/registry";
import "@/lib/render";
import { fixLocalSrcset } from "@/lib/render/images";

/**
 * Shopify Section Rendering API (src/proxy.ts rewrites any page URL carrying ?section_id= / ?sections= here):
 *   <path>?section_id=<id>   -> the section's HTML
 *   <path>?sections=<a>,<b>  -> JSON { "<a>": html, "<b>": html } (null for unknown sections, like Shopify)
 */
export async function GET(request: NextRequest) {
  const path = request.headers.get("x-shopify-path") ?? "/";
  const searchParams = new URLSearchParams(request.nextUrl.searchParams);
  searchParams.delete("path");
  const cookieHeader = request.headers.get("cookie") ?? "";
  const render = async (sectionId: string) => {
    const html = await renderSection({ sectionId, type: sectionId.split("__")[1] ?? sectionId, path, searchParams, cookieHeader });
    return html == null ? html : fixLocalSrcset(html);
  };
  const sections = searchParams.get("sections");
  if (sections != null) {
    const ids = sections.split(",").map((s) => s.trim()).filter(Boolean);
    const entries = await Promise.all(ids.map(async (id) => [id, await render(id)] as const));
    return Response.json(Object.fromEntries(entries));
  }
  const html = await render(searchParams.get("section_id") ?? "");
  if (html == null) return new Response("", { status: 404 });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
