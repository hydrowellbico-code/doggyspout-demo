import type { NextRequest } from "next/server";
import { predictiveJson, renderPredictiveSearch } from "@/lib/render/search";

/**
 * Shopify Predictive Search API (src/proxy.ts rewrites `/search/suggest*` here):
 *   /search/suggest?q=…&section_id=predictive-search  -> the predictive-search section HTML (Impulse theme.js)
 *   /search/suggest.json?q=…                          -> JSON { resources: { results: { products, … } } }
 */
export async function GET(request: NextRequest) {
  const path = request.headers.get("x-shopify-path") ?? request.nextUrl.searchParams.get("path") ?? "/search/suggest";
  const params = request.nextUrl.searchParams;
  const q = params.get("q") ?? "";
  const sectionId = params.get("section_id");
  const limit = Number.parseInt(params.get("resources[limit]") ?? "4", 10) || 4;
  if (sectionId || !path.endsWith(".json")) {
    if (sectionId && sectionId !== "predictive-search") return new Response("", { status: 404 });
    return new Response(renderPredictiveSearch(q, limit), { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  return Response.json(predictiveJson(q, limit));
}
