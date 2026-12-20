import fs from "node:fs";
import path from "node:path";

/**
 * Shopify's CDN renders any size of an image on request (`name_160x160.png`, `name_grande.jpg`,
 * `name_400x400_crop_center.png`, …); theme scripts build such URLs at runtime (cart drawer thumbnails). Only the
 * sizes the pages referenced were downloaded, so a missing variant is answered with the local original.
 */
const PUBLIC = path.join(process.cwd(), "public");
const SIZE = /_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+$)/i;
const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".avif": "image/avif",
};

export async function GET(_request: Request, ctx: RouteContext<"/api/cdn/[...path]">) {
  const parts = (await ctx.params).path.map(decodeURIComponent);
  if (parts.some((p) => p === ".." || p.includes("\\"))) return new Response("", { status: 400 });
  const rel = parts.join("/");
  const candidates = [rel.replace(SIZE, ""), rel.replace(SIZE, "").replace(/\.webp$/i, ".png")];
  for (const c of candidates) {
    const file = path.join(PUBLIC, "cdn", c);
    if (c !== rel && file.startsWith(PUBLIC) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return new Response(fs.readFileSync(file), {
        headers: { "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "public, max-age=86400" },
      });
    }
  }
  return new Response("Not Found", { status: 404 });
}
