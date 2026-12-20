import fs from "node:fs";
import path from "node:path";

/**
 * Local stand-in for the Kaching Bundles backends: the app's scripts (public/extensions copy, pointed here by
 * scripts/prepare.py) read the shop's deal blocks through the Storefront API (graphql.json on the myshopify domain);
 * those reads are answered with the responses captured on the live page (src/data/kaching). Stats and storefront
 * events are accepted and dropped, so nothing is sent to Kaching or Shopify.
 */
const DIR = path.join(process.cwd(), "src", "data", "kaching");
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

type GraphQLBody = { query?: string; variables?: { productGIDs?: string[] } };

async function handle(request: Request, ctx: RouteContext<"/kaching/[...path]">) {
  const p = (await ctx.params).path.join("/");
  if (p !== "graphql.json") return new Response(null, { status: 204 });
  const body: GraphQLBody = await request.json().catch(() => ({}));
  const op = new URL(request.url).searchParams.get("operation_name") || body.query?.match(/query\s+(\w+)/)?.[1] || "";
  if (op === "FetchNativeBundleProductIds") {
    // none of the shop's products is a native (component) bundle: same answer as live, for whichever ids are asked
    const nodes = (body.variables?.productGIDs ?? []).map((id) => ({ id, variants: { nodes: [{ requiresComponents: false }] } }));
    return json({ data: { nodes } });
  }
  const file = path.join(DIR, `${op}.json`);
  if (/^\w+$/.test(op) && fs.existsSync(file)) return new Response(fs.readFileSync(file, "utf8"), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
  return json({ data: {} });
}

export const GET = handle;
export const POST = handle;
