import fs from "node:fs";
import path from "node:path";

/**
 * Local stand-in for backend.alia-prod.com (Alia popup app): the app's own scripts (launcher.js, app.js,
 * pick-a-card.js) are served from src/data/alia with their backend URL pointed here, and the API answers with the
 * responses captured on the live home page (personal data removed). Nothing is sent to Alia.
 */
const DIR = path.join(process.cwd(), "src", "data", "alia");
const read = (f: string) => fs.readFileSync(path.join(DIR, f), "utf8");
const json = (body: string) => new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function handle(request: Request, ctx: RouteContext<"/alia/[...path]">) {
  const p = (await ctx.params).path.join("/");
  if (p.startsWith("public/") && p.endsWith(".js")) {
    // the launcher is now requested as public/launcher/<shop>.myshopify.com.js
    const file = p.startsWith("public/launcher/") ? "launcher.js" : p.slice("public/".length);
    if (!/^[a-z-]+\.js$/.test(file) || !fs.existsSync(path.join(DIR, file))) return new Response("", { status: 404 });
    return new Response(read(file), { headers: { "content-type": "application/javascript; charset=utf-8" } });
  }
  if (p === "launcher/users/partial") return json(read("users-partial.json"));
  if (p === "launcher/users") return json(read("users.json"));
  if (p === "launcher/user-flows") return json(read("user-flows.json"));
  if (p === "user/claimed-rewards/all") return json(read("claimed-rewards.json"));
  if (p === "user/settings") return json(read("settings.json")); // smart-trigger weights (shop-wide, no visitor data)
  // writes the app reads back (popup progress, user actions): echoed like the Alia backend does, nothing is stored
  if (p === "user/user-flows" && request.method === "PUT") {
    const state = await request.json().catch(() => ({}));
    return json(JSON.stringify({ state, updatedAt: new Date().toISOString() }));
  }
  if (p === "launcher/user-actions" && request.method === "POST") {
    const action = await request.json().catch(() => ({}));
    return json(JSON.stringify({ ...action, type: action?.data?.type, id: 1, createdAt: new Date().toISOString() }));
  }
  // tracking / action events: accepted and dropped
  return request.method === "GET" ? json("{}") : new Response(null, { status: 204 });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
