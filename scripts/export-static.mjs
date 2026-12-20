// Static export for GitHub Pages.
//
// The clone is a Next.js server app (it serves the captured Shopify markup and answers the storefront endpoints the
// theme calls). GitHub Pages only serves files, so this script:
//   1. renders every captured page from the running Next server (`next start`) and saves it as out/<path>/index.html,
//   2. rewrites every root-relative URL under the repo prefix (/doggyspout-demo),
//   3. copies only the assets the pages reference (CSS / JS are scanned recursively),
//   4. saves the storefront JSON (products .js/.json, variants .js) as static files and the data the service worker
//      (static/sw.js) needs to answer the cart, Section Rendering, search and app endpoints in the browser.
//
// Usage: node scripts/export-static.mjs http://127.0.0.1:3961
import fs from "node:fs";
import path from "node:path";

const ORIGIN = process.argv[2] ?? "http://127.0.0.1:3961";
const BASE = "/doggyspout-demo";
const ROOT = process.cwd();
const OUT = path.join(ROOT, "out");
const PUBLIC = path.join(ROOT, "public");
const NEXT_STATIC = path.join(ROOT, ".next", "static");

const pages = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/pages.json"), "utf8"));
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/catalog.json"), "utf8"));

// first path segments of the app (asset folders + storefront routes) that get the prefix inside JS / CSS strings
const SEGMENTS = [
  "cdn", "ext", "extensions", "tp", "geo", "alia", "alia-files", "kaching", "kaching-assets", "jdgm", "_next",
  "products", "collections", "pages", "blogs", "policies", "cart", "search", "account", "checkout", "checkouts",
  "variants", "localization", "apps", "contact",
];
const SEG = SEGMENTS.map((s) => s.replace(/[-]/g, "\\-")).join("|");
const LITERAL = new RegExp(`(["'\`(])/(${SEG})(?=[/"'\`?.#)]|$)`, "g");
const LITERAL_ESC = new RegExp(`(["'])\\\\/(${SEG})(?=\\\\/|["'?.#])`, "g");
const ORIGIN_PLUS = /(location\.origin\s*\+\s*["'])\/(?!doggyspout-demo\/)/g;
const ATTR = /(\s(?:href|src|action|poster|data-src|data-href|data-url|data-bgset|data-srcset|data-zoom|srcset)\s*=\s*["'])\/(?![/\\])/gi;
const SRCSET_NEXT = /(\s(?:srcset|data-srcset|data-bgset|imagesrcset)\s*=\s*")([^"]*)(")/gi;

function prefix(text) {
  let t = text;
  t = t.replace(/\/collections\/[^/"'\s?#]+\/products\//g, "/products/");
  t = t.replace(ATTR, `$1${BASE}/`);
  t = t.replace(SRCSET_NEXT, (all, a, v, c) => a + v.replace(/(,\s*)\/(?![/\\]|doggyspout-demo\/)/g, `$1${BASE}/`) + c);
  t = t.replace(LITERAL, `$1${BASE}/$2`);
  t = t.replace(LITERAL_ESC, "$1" + BASE.replace(/\//g, "\\/") + "\\/$2");
  t = t.replace(ORIGIN_PLUS, `$1${BASE}/`);
  t = t.replace(/Shopify\.routes\.root\s*=\s*"\/"/g, `Shopify.routes.root = "${BASE}/"`);
  t = t.replace(/(\bhome:\s*)"\/"/g, `$1"${BASE}/"`);
  // redirects to the home page written in the captured pages (`window.location.replace("\/")`)
  t = t.replace(/(location\.(?:replace|assign)\(\s*["'])\\?\/(["'])/g, `$1${BASE}/$2`);
  t = t.replace(/(location\.href\s*=\s*["'])\\?\/(["'])/g, `$1${BASE}/$2`);
  return t;
}

const BANNER = `<div id="portfolio-banner" style="position:relative;z-index:2147483000;background:#111;color:#fff;font:13px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;text-align:center;padding:8px 12px;letter-spacing:0;text-transform:none">Reproduction réalisée pour mon portfolio — ce n'est pas le site officiel de la marque. Aucun achat possible. <a href="https://github.com/hydrowellbico-code/doggyspout-demo" style="color:#fff;text-decoration:underline;margin-left:8px">Voir le code</a> <a href="https://hydrowellbico-code.github.io/" style="color:#fff;text-decoration:underline;margin-left:8px">← Portfolio</a></div>`;
const HEAD_INJECT = `<meta name="robots" content="noindex, nofollow"><script src="${BASE}/demo-shim.js"></script>`;

function cleanNext(html) {
  let h = html;
  // Next.js runtime: the pages are fully server-rendered markup (theme scripts run on load), React is not needed
  h = h.replace(/<script\b[^>]*\bsrc="\/_next\/[^"]*"[^>]*>\s*<\/script>/g, "");
  h = h.replace(/<link\b[^>]*\brel="(?:preload|modulepreload)"[^>]*\bas="script"[^>]*>/g, "");
  h = h.replace(/<link\b[^>]*\bas="script"[^>]*\brel="(?:preload|modulepreload)"[^>]*>/g, "");
  h = h.replace(/<script>\(self\.__next_f[\s\S]*?<\/script>/g, "");
  h = h.replace(/<script>self\.__next_f[\s\S]*?<\/script>/g, "");
  h = h.replace(/<script\b[^>]*\bid="_R_"[^>]*>[\s\S]*?<\/script>/g, "");
  return h;
}

function finishPage(html) {
  let h = prefix(cleanNext(html));
  h = h.replace(/<head>/i, `<head>${HEAD_INJECT}`);
  h = h.replace(/(<body\b[^>]*>)/i, `$1${BANNER}`);
  return h;
}

function write(rel, data) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

async function get(url) {
  const res = await fetch(ORIGIN + url, { redirect: "manual" });
  return res;
}

const keyToPath = (key) => (key === "index" ? "/" : "/" + key.split("__").join("/"));
const keyToFile = (key) => {
  if (key === "index") return "index.html";
  const segs = key.split("__").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  return path.join(...segs, "index.html");
};

const textFiles = [];

async function exportPages() {
  for (const key of Object.keys(pages)) {
    if (key === "search__q_q-fountain") continue;
    const url = keyToPath(key).split("/").map((s) => (/[^\x20-\x7e]/.test(s) ? encodeURIComponent(s) : s)).join("/");
    const res = await get(url);
    if (res.status !== 200 && res.status !== 404) {
      console.warn("page", key, res.status);
      continue;
    }
    const html = finishPage(await res.text());
    write(keyToFile(key), html);
    textFiles.push(keyToFile(key));
  }
  // search results template (any query is rendered from it by the service worker)
  const sr = await get("/search?q=fountain");
  write("_data/search-results.html", finishPage(await sr.text()));
  textFiles.push("_data/search-results.html");
  // 404 page for any other URL under the repo
  const nf = await get("/pages/this-page-does-not-exist-404");
  write("404.html", finishPage(await nf.text()));
  textFiles.push("404.html");
}

async function exportJson() {
  for (const p of catalog) {
    for (const ext of ["js", "json"]) {
      const res = await get(`/products/${encodeURIComponent(p.handle)}.${ext}`);
      if (res.status === 200) write(path.join("products", `${p.handle}.${ext}`), prefix(await res.text()));
    }
    for (const v of p.variants) {
      const res = await get(`/variants/${v.id}.js`);
      if (res.status === 200) write(path.join("variants", `${v.id}.js`), prefix(await res.text()));
    }
  }
  // data read by the service worker (cart, predictive search, app stand-ins)
  write("_data/catalog.json", prefix(JSON.stringify(catalog)));
  write("_data/collections.json", fs.readFileSync(path.join(ROOT, "src/data/collections.json")));
  write("_data/cards.json", prefix(fs.readFileSync(path.join(ROOT, "src/data/cards.json"), "utf8")));
  const pageTitles = Object.fromEntries(Object.entries(pages).filter(([k]) => k.startsWith("pages__")).map(([k, p]) => [k, p.title]));
  write("_data/page-titles.json", JSON.stringify(pageTitles));
  for (const f of fs.readdirSync(path.join(ROOT, "src/data/alia"))) {
    const t = fs.readFileSync(path.join(ROOT, "src/data/alia", f), "utf8");
    write(path.join("_data/alia", f), prefix(t));
  }
  for (const f of fs.readdirSync(path.join(ROOT, "src/data/kaching"))) write(path.join("_data/kaching", f), fs.readFileSync(path.join(ROOT, "src/data/kaching", f)));
  // Alia scripts at the URLs the launcher asks for
  for (const f of ["app.js", "pick-a-card.js", "launcher.js"]) write(path.join("alia/public", f), prefix(fs.readFileSync(path.join(ROOT, "src/data/alia", f), "utf8")));
  write("alia/public/launcher/doggyspout.myshopify.com.js", prefix(fs.readFileSync(path.join(ROOT, "src/data/alia/launcher.js"), "utf8")));
  for (const f of ["sw.js", "demo-shim.js"]) write(f, fs.readFileSync(path.join(ROOT, "static", f), "utf8").replaceAll("__BASE__", BASE));
  write("robots.txt", "User-agent: *\nDisallow: /\n");
  write(".nojekyll", "");
}

// ---- assets -------------------------------------------------------------------------------------------------
const SIZE = /_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+$)/i;
const ASSET_RE = new RegExp(`(?:${BASE.replace(/\//g, "\\\\?/")})(\\\\?/(?:cdn|ext|extensions|tp|geo|alia-files|kaching-assets|_next)\\\\?/[^"'\\s)<>?#,]+)`, "g");
const done = new Set();
const missing = new Set();

function sourceFor(rel) {
  if (rel.startsWith("/_next/static/")) return path.join(NEXT_STATIC, rel.slice("/_next/static/".length));
  return path.join(PUBLIC, rel);
}

function copyAsset(rel) {
  if (done.has(rel)) return;
  done.add(rel);
  // theme image templates (`name_{width}x.png`): the theme builds the size at runtime, the service worker answers
  // any size with the original
  if (rel.includes("{width}")) {
    missing.delete(rel);
    return copyAsset(rel.replace(/_\{width\}x/, ""));
  }
  let src = sourceFor(rel);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
    // Shopify CDN size variant that was not downloaded: the local original (same as src/app/api/cdn)
    const alt = [rel.replace(SIZE, ""), rel.replace(SIZE, "").replace(/\.webp$/i, ".png")].map(sourceFor).find((f) => f !== src && fs.existsSync(f) && fs.statSync(f).isFile());
    if (!alt) {
      missing.add(rel);
      return;
    }
    src = alt;
  }
  const ext = path.extname(rel).toLowerCase();
  if (ext === ".css" || ext === ".js" || ext === ".mjs" || ext === ".json" || ext === ".html") {
    const t = prefix(fs.readFileSync(src, "utf8"));
    write(rel, t);
    scan(t, rel);
  } else {
    const dest = path.join(OUT, rel);
    if (fs.existsSync(dest)) return; // already exported (videos may have been re-encoded in place)
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function scan(text, from) {
  for (const m of text.matchAll(ASSET_RE)) {
    let rel = m[1].replace(/\\\//g, "/").replace(/&amp;.*$/, "");
    try {
      rel = decodeURIComponent(rel);
    } catch {}
    rel = rel.replace(/\\+$/, "");
    copyAsset(rel);
  }
  // relative url(...) inside CSS files
  if (from && from.endsWith(".css")) {
    for (const m of text.matchAll(/url\(\s*["']?(?![a-z]+:|\/|#|data:)([^"')?#]+)/gi)) {
      copyAsset(path.posix.normalize(path.posix.join(path.posix.dirname(from), m[1])));
    }
  }
}

// small app folders loaded by app scripts at runtime (paths built in JS): copied whole
const WHOLE = ["tp", "geo", "alia-files", "kaching-assets", "extensions"];
function copyDir(rel) {
  for (const e of fs.readdirSync(path.join(PUBLIC, rel), { withFileTypes: true })) {
    const r = rel + "/" + e.name;
    if (e.isDirectory()) copyDir(r);
    else copyAsset("/" + r);
  }
}

await exportPages();
await exportJson();
for (const f of [...textFiles, "_data/cards.json", "_data/catalog.json"]) scan(fs.readFileSync(path.join(OUT, f), "utf8"), f);
for (const d of WHOLE) copyDir(d);
for (const dir of ["products", "variants", "_data/alia", "alia"]) {
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|json)$/.test(e.name)) scan(fs.readFileSync(p, "utf8"), p);
    }
  };
  if (fs.existsSync(path.join(OUT, dir))) walk(path.join(OUT, dir));
}
console.log("assets copied:", done.size - missing.size, "missing:", missing.size);
fs.writeFileSync(path.join(ROOT, "export-missing.txt"), [...missing].join("\n"));
