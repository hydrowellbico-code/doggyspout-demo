"""Build public/ assets, the document head/body chrome and src/data (catalog, collections, section fragments)
from the raw capture in reference/. Run from the project root: python -I scripts/prepare.py

Theme: Impulse 8.2.1 (Archetype), theme t/17. Header group / popup group / <main> / footer group, cart drawer
and modals in the body tail.
"""
import hashlib
import html as htmllib
import json
import os
import re
import shutil
import sys
from urllib.parse import quote, unquote

sys.path.insert(0, os.path.dirname(__file__))
from capture import ASSET_RE, asset_key  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REF = os.path.join(ROOT, "reference")
PUB = os.path.join(ROOT, "public")
DATA = os.path.join(ROOT, "src", "data")
SECTIONS = os.path.join(DATA, "sections")
THEME_DIR = os.path.join(PUB, "cdn", "shop", "t", "17", "assets")


def copy_assets():
    src_root = os.path.join(REF, "assets")
    n = 0
    for dirpath, _, files in os.walk(src_root):
        for f in files:
            if f.endswith(".part"):  # still downloading (scripts/fast_assets.py)
                continue
            src = os.path.join(dirpath, f)
            rel = os.path.relpath(src, src_root)
            dst = os.path.join(PUB, rel)
            if not os.path.exists(dst) or os.path.getsize(dst) != os.path.getsize(src):
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(src, dst)
                n += 1
    return n


def exists_local(rel):
    return os.path.isfile(os.path.join(PUB, *rel.split("/")))


EXTRA_URL = re.compile(
    r"(?:https?:)?//(?:review-images\.judgeme\.com|judgeme\.imgix\.net|cdn\.shopify\.com/videos)/(?:(?!&quot;)[^\"'\s)<>\\,])+")


def extra_key(url):
    from urllib.parse import urlparse
    u = url.replace("&amp;", "&")
    if u.startswith("//"):
        u = "https:" + u
    p = urlparse(u)
    if p.netloc == "cdn.shopify.com" and p.path.startswith("/videos/"):
        return f"https://cdn.shopify.com{p.path}", "cdn/shop" + p.path
    return f"https://{p.netloc}{p.path}", f"cdn/judgeme/{p.netloc}{p.path}"


_rm = os.path.join(REF, "remote-map.json")
REMOTE = json.load(open(_rm)) if os.path.exists(_rm) else {}
REMOTE_RE = re.compile(
    r"(?:https?:)?//(?:ucarecdn\.com|assets\.replocdn\.com|replocdn\.com|flagcdn\.com|d2xvgzwm836rzd\.cloudfront\.net|"
    r"d1um8515vdn9kb\.cloudfront\.net|review-images\.judgeme\.com|cdn\.trustpilot\.net|"
    r"shopify-blog-app\.s3\.eu-west-3\.amazonaws\.com|cdn\.shopify\.com/static|cdn\.shopify\.com/videos|fonts\.shopifycdn\.com|i\.pinimg\.com)/(?:(?!&quot;)[^\"'\s)<>\\,])*")


def rewrite(text):
    """Original asset URLs -> local /cdn/... paths (only when we have the file), site links -> relative."""
    def sub(m):
        _, rel = asset_key(m.group(0))
        return "/" + rel if exists_local(rel) else m.group(0)
    text = ASSET_RE.sub(sub, text)
    # the same URLs JSON-escaped inside inline scripts ("\/\/www.doggyspout.com\/cdn\/shop\/files\/x.svg?v=1&width=220")
    def sub_esc(m):
        raw = m.group(0).replace("\\/", "/").replace("\\u0026", "&")
        new = ASSET_RE.sub(sub, raw)
        return new.replace("/", "\\/") if new != raw else m.group(0)
    text = re.sub(r'(?:https?:)?\\/\\/(?:(?:www\.)?doggyspout\.com|cdn\.shopify\.com)\\/(?:cdn|s)\\/[^"\s<>]+', sub_esc, text)
    # image_url templates the theme fills at runtime ("name_{width}x.png"): local when the original is here
    # (src/app/api/cdn answers every size from the original)
    def subw(m):
        orig = m.group(1).replace("_{width}x", "")
        return m.group(1) if exists_local(orig.lstrip("/")) else m.group(0)
    text = re.sub(r"(?:https?:)?//(?:www\.)?doggyspout\.com(/cdn/shop/files/[^\"'\s?]*_\{width\}x\.[a-z]+)", subw, text)

    def sub2(m):
        _, rel = extra_key(m.group(0))
        return "/" + rel if exists_local(rel) else m.group(0)
    text = EXTRA_URL.sub(sub2, text)
    # media on other hosts (Replo, Uploadcare, flags, review photos...): local copies (scripts/remote_assets.py)
    def sub3(m):
        u = m.group(0)
        return REMOTE.get(re.sub(r"^https?:", "", u.replace("&amp;", "&")), u)
    text = REMOTE_RE.sub(sub3, text)
    text = re.sub(r"(?:https?:)?//flagcdn\.com/w40/", "/ext/flagcdn.com/w40/", text)
    text = re.sub(r"(?:https?:)?//cdn\.shopify\.com/static/images/flags/", "/ext/cdn.shopify.com/static/images/flags/", text)
    # visitor geolocation (shipping flag / country texts): answered locally with the clone's market (US)
    text = text.replace("https://ipapi.co/json/", "/geo/ipapi.json").replace("https://get.geojs.io/v1/ip/geo.json", "/geo/geojs.json")
    # Alia popup app: its backend is served locally (src/app/alia), its media from public/alia-files
    text = re.sub(r"(?:https?:)?//widget\.trustpilot\.com/bootstrap/v5/tp\.widget\.bootstrap\.min\.js", "/tp/bootstrap.js", text)
    # Judge.me bootstrap (escaped URLs in its inline script): widget files from the local extension copy, its
    # backends answered by src/app/jdgm
    # (absolute: the loader treats URLs without "//" as file names and flattens them)
    for old, new in ((r'"https:\/\/cdn.shopify.com\/extensions\/', r'location.origin+"\/extensions\/'),
                     (r'"https:\/\/cdnwidget.judge.me\/', r'location.origin+"\/jdgm\/cdn\/'),
                     (r'"https:\/\/cdn2.judge.me\/cdn\/widget_frontend\/', r'location.origin+"\/jdgm\/cdn\/'),
                     (r'"https:\/\/api.judge.me\/', r'location.origin+"\/jdgm\/api\/'),
                     (r'"https:\/\/cdn.judge.me\/', r'location.origin+"\/jdgm\/cdnapi\/')):
        text = text.replace(old, new)
    text = text.replace('"https://backend.alia-prod.com"', '"/alia"').replace("https://files.alia-prod.com/", "/alia-files/")
    text = re.sub(r"https?://(?:www\.)?doggyspout.com(/[^\"'\s<>]*)", r"\1", text)
    text = re.sub(r"(href=[\"'])https?://(?:www\.)?doggyspout.com([\"'])", r"\1/\2", text)
    return text


# ---------- scripts ----------

# Platform, analytics, tracking and third-party app runtimes that would call real services.
DROP_SCRIPT = re.compile(
    r"shopifycloud|shop-js|hcaptcha|privacy-banner|klaviyo|SignInWithShop|TriplePixel|trekkie|standard-actions|"
    r"intelligems|igTheme|heatmap|googletagmanager|gtm\.start|gtag\(|hotjar|clarity\.ms|fbq\(|ttq\.|snaptr|pintrk|"
    r"ShopifyAnalytics|__st=|monorail|wpmLoader|web-pixels|ShopifyPay|PaymentButton|portableWallets|dynamic_checkout|"
    r"exit_interstitial|captcha|shopify-features|apple-pay|perf-kit|webmcp|loadfeatures|origin-trials|shopify\.modules|"
    r"Shopify\.shop\s*=|applovin|_nostra|nostra|socialsnowball|popsixle|pop6serve|littledata|colibrius|"
    r"jdgm|judge\.me|judgeme|trustpilot|kachingBundlesApp|kaching-bundles-\d+/assets/loader|loox\.io|"
    r"getredo|redo-|redoStorefront|adsagentclient|frontendInjection|sezzle|rebuy|postscript|attentive|northbeam|triplewhale|elevar|wonderment|"
    r"youtube\.com/iframe_api|checkouts/internal/preloads|function asyncLoad\(|preloads\.js|challenge-platform|"
    # advertorial pages: the live store sends doggyspout.com visitors to the same page on its bestfountains.org domain
    # (same store and theme, same content); the clone shows the page in place instead of leaving for that site
    r"l\.replace\('https://bestfountains\.org'",
    re.I,
)
# Theme / section scripts that mention an app keyword but only drive local markup
KEEP_SCRIPT = re.compile(
    r"window\.theme\s*=|theme\.strings|theme\.settings|document\.documentElement\.className|"
    # theme sections whose ids / comments merely mention an app (review wall, announcement threshold, collection grid
    # config, 4L gallery, custom-html visibility, TrustBox loader -> local /tp/bootstrap.js)
    r"ks-tp-template--|acc-top-bar__center|FROM #40 TEST|window\.__CBS|var productImages = \[|"
    r"const targetID = 'WS--sections|Load the TrustBox bootstrap once per page|"
    # Loop subscriptions widget config (product + selling plans) read by the app block's own loop_widget.js
    r"window\.LOOP_WIDGET\s*=|"
    # DoggySpout theme snippets that only mention Intelligems / Rebuy: buy box (prices, gifts, countdown, ATC via the
    # local /cart/add.js), split-test page copies, straight-to-checkout pages, sticky price mirror, template ids
    r"getElementById\('ds-buybox-|window\.__dsControlLi|Straight to checkout on these fountain pages|"
    r"__cwPriceMirrorInit|window\._template = \{", re.I)
# Inert JSON payloads read by theme scripts (Kaching deal config, cart drawer config)
KEEP_JSON = re.compile(r'type="application/(?:json|ld\+json)"')


def script_filter(m):
    tag = m.group(0)
    opening = tag[: tag.find(">") + 1]
    if KEEP_JSON.search(opening) and not re.search(r"web-pixels|shopify-features|jdgm", opening, re.I):
        return tag
    # Judge.me review widgets: settings, bootstrap, embedded review data and the app's loader run locally
    if re.search(r"class='jdgm-(?:script|settings-script|review-widget-data)'", opening) or re.search(r"judgeme-\d+/assets/loader\.js", opening):
        return tag
    # Kaching Bundles: app embed (init shim, fetch/XHR passthrough wrappers) and its loader run locally; the app's
    # Storefront API reads and stats are answered by src/app/kaching from the responses captured on the live page
    if re.search(r"kaching-bundles-\d+/assets/loader\.js", opening) or (
            not re.search(r"\bsrc=", opening) and re.search(r"kachingBundlesAppEmbedLoaded|__kachingBundles", tag)):
        return tag
    if "tp.widget.bootstrap" in opening:  # Trustpilot TrustBox, served locally from public/tp (widget + its data)
        return re.sub(r'src="[^"]*"', 'src="/tp/bootstrap.js"', tag)
    if KEEP_SCRIPT.search(tag) and not re.search(r"\bsrc=", opening):
        return tag
    if DROP_SCRIPT.search(tag):
        return ""
    return tag


def strip_scripts(text):
    # <style> blocks set aside first: a CSS comment can mention "<script>" (DoggySpout buy box snippet), which would
    # otherwise start a bogus match that runs into the next real script and gets it dropped
    styles = []

    def keep_style(m):
        styles.append(m.group(0))
        return f"\x00STYLE{len(styles) - 1}\x00"

    text = re.sub(r"<style\b[^>]*>.*?</style>", keep_style, text, flags=re.S | re.I)
    text = re.sub(r"<script\b[^>]*>.*?</script>", script_filter, text, flags=re.S | re.I)
    text = re.sub(r"\x00STYLE(\d+)\x00", lambda m: styles[int(m.group(1))], text)
    # "Your Privacy Choices" page: Shopify's privacy script (dropped) fills the opt-out container; for a visitor outside
    # the applicable US states (what the live page shows here) it is the data-not-applicable message, with its stylesheet
    text = text.replace('<link rel="stylesheet" type="text/css" href="https://cdn.shopify.com/shopifycloud/privacy-banner/data-sale-opt-out.css">',
                        '<link rel="stylesheet" type="text/css" href="/ext/cdn.shopify.com/shopifycloud/privacy-banner/data-sale-opt-out.css">')
    text = re.sub(r"""(<div id="pc--optOutFormContainer" data-not-applicable='([^']*)'[^>]*>)""",
                  lambda m: m.group(1) + '\n  <p id="pc--opt-out-not-applicable" style="display: block;">\n    <strong>'
                  + htmllib.unescape(m.group(2)) + "</strong>\n  </p>", text)
    # its two scripts (privacy + hCaptcha) stay as inert tags: the container must not become the .rte's :last-child
    # (the theme zeroes the last child's 15px bottom margin)
    text = re.sub(r'(<p id="pc--opt-out-not-applicable"[^>]*>.*?</p>\s*</div>)',
                  lambda m: m.group(1) + '\n<script type="text/plain" data-dropped-src="https://cdn.shopify.com/shopifycloud/privacy-banner/data-sale-opt-out.js"></script>'
                  '\n<script type="text/plain" data-dropped-src="https://js.hcaptcha.com/1/api.js?onload=optOutOnLoad"></script>', text, flags=re.S)
    text = re.sub(r"<link [^>]*(privacy-banner/(?!data-sale-opt-out)|portable-wallets|shopify-plyr|accelerated-checkout)[^>]*>", "", text, flags=re.I)
    return text


def read_html(name):
    return open(os.path.join(REF, "html", name), encoding="utf-8").read()


# ---------- head ----------

HEAD_DROP_LINK = re.compile(r'rel="(?:preconnect|dns-prefetch|canonical|ucp|modulepreload|preconnect dns-prefetch|alternate)"|rel=\'preconnect', re.I)


def build_head(h):
    """Theme part of the original <head>: styles, theme settings, jQuery, vendor scripts, theme.js, swiper.
    Rendered at the very top of <body> (inline scripts execute on load)."""
    head = h[h.find("<head"): h.find("</head>")]
    head = head[head.find(">") + 1:]
    head = re.sub(r"<noscript>.*?</noscript>", "", head, flags=re.S | re.I)
    out = []
    for m in re.finditer(r"<(script|style)\b[^>]*>.*?</\1>|<link\b[^>]*>|<meta\b[^>]*>|<title>.*?</title>", head, re.S | re.I):
        tag = m.group(0)
        low = tag[:10].lower()
        if low.startswith(("<meta", "<title")):
            continue
        if low.startswith("<link"):
            if HEAD_DROP_LINK.search(tag) or "icon" in tag or "monorail" in tag:
                continue
            if "stylesheet" not in tag:
                continue
            if re.search(r"accelerated-checkout|portable-wallets|kaching-bundles\.js", tag):
                continue
            out.append(tag)
            continue
        if low.startswith("<style"):
            if "shopify-accelerated-checkout" in tag:
                continue
            out.append(tag)
            continue
        kept = script_filter(m)
        if kept:
            out.append(kept)
    return rewrite("\n".join(out))


# ---------- sections ----------

SECTION_OPEN = re.compile(r'<(div|section|header|footer|aside)\b[^>]*\bid="shopify-section-([^"]+)"[^>]*>')


def split_sections(h):
    out = []
    # tags written inside scripts / styles / comments ("<div" in a JS string) must not count: matched on a copy where
    # those contents are blanked out (same length, so positions stay valid)
    masked = re.sub(r"(<(script|style|template|textarea)\b[^>]*>)(.*?)(</\2>)|<!--.*?-->",
                    lambda m: (m.group(1) + " " * len(m.group(3)) + m.group(4)) if m.group(1) else " " * len(m.group(0)),
                    h, flags=re.S | re.I)
    for m in SECTION_OPEN.finditer(masked):
        tag = m.group(1)
        depth = 0
        pat = re.compile(rf"<{tag}(?=[\s>])|</{tag}>")
        for t in pat.finditer(masked, m.start()):
            if t.group(0).startswith("</"):
                depth -= 1
                if depth == 0:
                    out.append((m.start(), m.group(2), h[m.start(): t.end()]))
                    break
            else:
                depth += 1
    res, end = [], -1
    for pos, sid, frag in out:
        if pos >= end:
            res.append((pos, sid, frag))
            end = pos + len(frag)
    return res


def cf_decode(hexs):
    key = int(hexs[:2], 16)
    return "".join(chr(int(hexs[i:i + 2], 16) ^ key) for i in range(2, len(hexs), 2))


def cf_emails(text):
    """Cloudflare email obfuscation (its decoder script lives on the origin's /cdn-cgi/): decoded in the markup."""
    # plain addresses Cloudflare wrapped (its decoder swaps the whole <a> for the text)
    text = re.sub(r'<a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="([0-9a-f]+)">[^<]*</a>', lambda m: cf_decode(m.group(1)), text)
    text = re.sub(r'<span class="__cf_email__" data-cfemail="([0-9a-f]+)">[^<]*</span>', lambda m: cf_decode(m.group(1)), text)
    text = re.sub(r'href="/cdn-cgi/l/email-protection#([0-9a-f]+)"', lambda m: f'href="mailto:{cf_decode(m.group(1))}"', text)
    return re.sub(r'<script[^>]*cdn-cgi/scripts/[^>]*email-decode[^>]*></script>', "", text)


def clean(frag):
    return cf_emails(rewrite(strip_scripts(frag)))


GROUPS = ("header-group", "popup-group", "footer-group")


def group_of(h, pos):
    for g in GROUPS:
        a = h.find(f"<!-- BEGIN sections: {g} -->")
        b = h.find(f"<!-- END sections: {g} -->")
        if a >= 0 and a <= pos < b:
            return g
    return None


def build_sections():
    os.makedirs(SECTIONS, exist_ok=True)
    for f in os.listdir(SECTIONS):
        os.remove(os.path.join(SECTIONS, f))
    index = {}
    group_files = {}
    for f in sorted(os.listdir(os.path.join(REF, "html"))):
        h = read_html(f)
        key = f[:-5]
        title = re.search(r"<title>\s*(.*?)\s*</title>", h, re.S)
        body_tag = re.search(r"<body[^>]*>", h)
        main_m = re.search(r"<main\b[^>]*>", h)
        main_end = h.find("</main>")
        secs = []
        groups = {g: [] for g in GROUPS}
        for pos, sid, frag in split_sections(h):
            kind = sid.split("__", 1)[-1]
            name = re.sub(r"[^a-z0-9_-]", "_", kind.lower())
            g = group_of(h, pos)
            if g:
                # the localization form's return_to is the page path: filled at render time (src/lib/shell.ts)
                content = re.sub(r'(name="return_to" value=")[^"]*', lambda m: m.group(1) + '__RETURN_TO__', clean(frag))
                digest = hashlib.md5(content.encode("utf-8")).hexdigest()[:8]
                fn = group_files.get((name, digest))
                if not fn:
                    fn = f"_group__{name}__{digest}.html"
                    group_files[(name, digest)] = fn
                    open(os.path.join(SECTIONS, fn), "w", encoding="utf-8").write(content)
                groups[g].append(fn)
                continue
            if main_m and not (main_m.start() < pos < main_end):
                continue
            fn = f"{key}__{len(secs):02d}_{name}.html"
            open(os.path.join(SECTIONS, fn), "w", encoding="utf-8").write(clean(frag))
            secs.append({"id": sid, "type": kind, "file": fn, "group": False})
        if main_m and not secs:
            fn = f"{key}__main.html"
            open(os.path.join(SECTIONS, fn), "w", encoding="utf-8").write(clean(h[main_m.end(): main_end]))
            secs.append({"id": "main", "type": "main", "file": fn, "group": False})

        def put(prefix, content):
            fn = f"_{prefix}__{hashlib.md5(content.encode('utf-8')).hexdigest()[:10]}.html"
            p = os.path.join(SECTIONS, fn)
            if not os.path.exists(p):
                open(p, "w", encoding="utf-8").write(content)
            return fn

        body = h[h.find("<body"):]
        body = body[body.find(">") + 1:]
        hg = body.find("<!-- BEGIN sections: header-group -->")
        prelude = put("prelude", clean(body[: hg if hg >= 0 else 0]))
        # between the popup group and <main> (Impulse: nothing much, keep it)
        pe = h.find("<!-- END sections: popup-group -->")
        between = put("between", clean(h[pe + len("<!-- END sections: popup-group -->"): main_m.start()])) if pe >= 0 and main_m else None
        fe = h.find("<!-- END sections: footer-group -->")
        tail = put("tail", clean(h[fe: h.rfind("</body>")])) if fe >= 0 else None
        # anything between </main> and the footer group (Impulse closes page wrappers there)
        fb = h.find("<!-- BEGIN sections: footer-group -->")
        after_main = put("aftermain", clean(h[main_end + len("</main>"): fb])) if main_m and fb > main_end else None
        index[unquote(key)] = {  # page keys are decoded URL segments (src/lib/pages.ts)
            "head": put("head", build_head(h)),
            "title": htmllib.unescape(title.group(1)) if title else "",
            "bodyTag": body_tag.group(0)[5:-1].strip() if body_tag else "",
            "mainAttrs": main_m.group(0)[5:-1].strip() if main_m else "",
            "prelude": prelude, "between": between, "afterMain": after_main, "tail": tail,
            "groups": groups,
            "sections": secs,
        }
    json.dump(index, open(os.path.join(DATA, "pages.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    return index


# ---------- catalog ----------

def img_local(u):
    _, rel = asset_key(u)
    return "/" + rel if exists_local(rel) else u


def build_catalog():
    prods = json.load(open(os.path.join(REF, "products.json"), encoding="utf-8"))["products"]
    cat = []
    for p in prods:
        js_path = os.path.join(REF, "product-js", p["handle"] + ".json")
        js = {}
        if os.path.exists(js_path):
            try:
                js = json.loads(rewrite(open(js_path, encoding="utf-8").read().replace("\\/", "/")))
            except ValueError:
                js = {}
        cat.append({
            "id": p["id"], "handle": p["handle"], "title": p["title"], "vendor": p["vendor"],
            "type": p["product_type"], "tags": p["tags"], "bodyHtml": rewrite(p["body_html"] or ""),
            "options": [{"name": o["name"], "values": o["values"]} for o in p["options"]],
            "variants": [{"id": v["id"], "title": v["title"],
                          "options": [v.get(f"option{i}") for i in (1, 2, 3) if v.get(f"option{i}")],
                          "price": float(v["price"]),
                          "compareAtPrice": float(v["compare_at_price"]) if v["compare_at_price"] else None,
                          "available": v["available"], "sku": v["sku"], "requiresShipping": v.get("requires_shipping", True),
                          "image": img_local(v["featured_image"]["src"]) if v.get("featured_image") else None}
                         for v in p["variants"]],
            "images": [{"src": img_local(im["src"]), "width": im["width"], "height": im["height"],
                        "alt": im.get("alt") or p["title"]} for im in p["images"]],
            "js": js,
        })
    # hidden products (gifts, bundle/subscription variants, ad-page products): only their /products/<h>.js payload
    listed = {p["handle"] for p in prods}
    pj = os.path.join(REF, "product-js")
    for f in sorted(os.listdir(pj)) if os.path.isdir(pj) else []:
        handle = f[:-5]
        if handle in listed:
            continue
        try:
            js = json.loads(rewrite(open(os.path.join(pj, f), encoding="utf-8").read().replace("\\/", "/")))
        except ValueError:
            continue
        media = [m for m in js.get("media", []) if m.get("media_type") == "image"]
        imgs = [{"src": m["src"], "width": m.get("width") or 1000, "height": m.get("height") or 1000, "alt": m.get("alt") or js["title"]} for m in media]
        if not imgs:
            imgs = [{"src": u if u.startswith("/") else "https:" + u if u.startswith("//") else u, "width": 1000, "height": 1000, "alt": js["title"]} for u in js.get("images", [])]
        cat.append({
            "id": js["id"], "handle": js["handle"], "title": js["title"], "vendor": js.get("vendor", ""),
            "type": js.get("type", ""), "tags": js.get("tags", []), "bodyHtml": js.get("description") or "",
            "options": [{"name": o["name"], "values": o["values"]} for o in js.get("options", [])],
            "variants": [{"id": v["id"], "title": v["title"], "options": v.get("options", []),
                          "price": v["price"] / 100, "compareAtPrice": (v["compare_at_price"] / 100) if v.get("compare_at_price") else None,
                          "available": v["available"], "sku": v.get("sku"), "requiresShipping": v.get("requires_shipping", True),
                          "image": (v.get("featured_image") or {}).get("src")} for v in js["variants"]],
            "images": imgs, "js": js, "hidden": True,
        })
    json.dump(cat, open(os.path.join(DATA, "catalog.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    return cat


def build_collections(cat):
    cols = json.load(open(os.path.join(REF, "collections.json"), encoding="utf-8"))["collections"]
    handles = {p["handle"] for p in cat}
    out = []
    for c in cols + [{"handle": "all", "title": "Products", "body_html": ""}]:
        if any(o["handle"] == c["handle"] for o in out):
            continue
        f = os.path.join(REF, "html", f"collections__{quote(c['handle'])}.html")
        order = []
        if os.path.exists(f):
            h = open(f, encoding="utf-8").read()
            main = h[h.find("<main"): h.find("</main>")]
            for m in re.finditer(r'href="(?:/collections/[^/"]+)?/products/([^"?#/]+)', main):
                hd = htmllib.unescape(m.group(1))
                from urllib.parse import unquote
                hd = unquote(hd)
                if hd in handles and hd not in order:
                    order.append(hd)
        out.append({"handle": c["handle"], "title": c["title"], "description": rewrite(c.get("body_html") or ""),
                    "image": img_local(c["image"]["src"]) if c.get("image") else None, "products": order})
    json.dump(out, open(os.path.join(DATA, "collections.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    return out


def end_div(h, i):
    d = 0
    for m in re.finditer(r"<(/?)div\b", h[i:]):
        d += -1 if m.group(1) else 1
        if d == 0:
            return i + h[i:].find(">", m.start()) + 1
    return len(h)


CARD_OPEN = re.compile(r'<div class="grid__item grid-product[^"]*"[^>]*data-product-handle="([^"]+)"')


def build_cards():
    """The theme's product-grid card (grid-product + its hidden quick-add form) of every product, as rendered on the
    collection / search pages: the predictive search and the search page reuse it (src/lib/render/search.ts).
    Product links are reduced to /products/<handle>; the form's section-id becomes __SECTION_ID__."""
    cards, extra = {}, {}
    files = sorted(f for f in os.listdir(os.path.join(REF, "html")) if f.startswith(("collections__", "search")))
    for f in files:
        h = read_html(f)
        for m in CARD_OPEN.finditer(h):
            hd = htmllib.unescape(m.group(1))
            if hd in cards:
                continue
            frag = h[m.start(): end_div(h, m.start())]
            frag = re.sub(r'href="(?:/collections/[^/"]+)?/products/([^"?#]+)[^"]*"', r'href="/products/\1"', frag)
            frag = re.sub(r'(name="section-id" value=")[^"]*', lambda x: x.group(1) + "__SECTION_ID__", frag)
            cards[hd] = clean(frag)
        if "style" not in extra:
            s = re.search(r"<style>\s*\.currency-suffix.*?</style>", h, re.S)
            j = re.search(r"<script>\s*document\.addEventListener\('DOMContentLoaded', function \(\) \{\s*const observer.*?</script>", h, re.S)
            if s and j:
                extra = {"style": s.group(0), "script": j.group(0)}
    json.dump({"cards": cards, **extra}, open(os.path.join(DATA, "cards.json"), "w", encoding="utf-8"), ensure_ascii=False)
    return cards


def patch_app_scripts():
    """App scripts that build absolute storefront URLs from the hostname (no port) -> same-origin URLs."""
    p = os.path.join(PUB, "ext", "d2xvgzwm836rzd.cloudfront.net", "bloggle-article-min.js")  # Bloggle product blocks
    if os.path.exists(p):
        t = open(p, encoding="utf-8").read()
        open(p, "w", encoding="utf-8").write(t.replace('"https://"+e+"/"+t+"products/"', 'location.origin+"/"+t+"products/"'))
    # Judge.me review widget: its own scripts render the reviews embedded in the page; the backends it would call
    # (API, tracking, widget CDN) are answered locally by src/app/jdgm (nothing is sent to Judge.me)
    jdir = os.path.join(PUB, "extensions")
    for dp, _, fs in os.walk(jdir):
        if "judgeme" not in dp:
            continue
        for f in fs:
            if not f.endswith(".js"):
                continue
            fp = os.path.join(dp, f)
            t = open(fp, encoding="utf-8").read()
            u = (t.replace("https://tracking.aws.judge.me", "/jdgm/track")
                 .replace("https://api.judge.me", "/jdgm/api")
                 .replace("https://judge.me/api/", "/jdgm/api/")
                 .replace('"https://cdnwidget.judge.me/"', '(location.origin+"/jdgm/cdn/")')
                 .replace('"https://cdn2.judge.me/cdn/widget_frontend/"', '(location.origin+"/jdgm/cdn/")')
                 # "localhost" in a URL means Judge.me's own dev server to the loader (skips the widget CSS, other
                 # file paths): the clone runs on localhost, so that test is pointed at a host that never occurs
                 .replace('.includes("localhost")', '.includes("judgeme-dev.invalid")'))
            if f == "loader.js":
                # the page's <head> styles are rendered at the top of <body> in the clone: append the widget's
                # stylesheets after them (live: they follow the head's jdgm-miracle-styles), so the same rules win
                u = u.replace("document.head.appendChild(", "document.body.appendChild(")
            if u != t:
                open(fp, "w", encoding="utf-8").write(u)


    # Loop subscriptions widget: files it loads from its CDN, served from the local copies (reference/assets/ext)
    for dp, _, fs in os.walk(jdir):
        if "loop-subscriptions" in dp:
            for f in fs:
                if f.endswith(".js"):
                    fp = os.path.join(dp, f)
                    t = open(fp, encoding="utf-8").read()
                    # the logo and the widget's config (store.json, widget texts / preferences / styles) captured from its CDN
                    u = (t.replace("https://cdn.loopwork.co/internal/assets/", "/ext/cdn.loopwork.co/internal/assets/")
                         .replace('const LOOP_CDN_URL = "https://cdn.loopwork.co";', 'const LOOP_CDN_URL = location.origin + "/ext/cdn.loopwork.co";'))
                    if u != t:
                        open(fp, "w", encoding="utf-8").write(u)
    # Replo page runtimes: the images of the slides they build (carousel copies) -> local copies (remote-map.json)
    for dp, _, fs in os.walk(os.path.join(PUB, "ext", "replocdn.com", "w")):
        for f in fs:
            fp = os.path.join(dp, f)
            t = open(fp, encoding="utf-8").read()
            u = re.sub(r"https://assets\.replocdn\.com/projects/[0-9a-f-]+/[0-9a-f-]+(?![0-9a-f-])",
                       lambda m: REMOTE.get(m.group(0)[len("https:"):], m.group(0)), t)
            if u != t:
                open(fp, "w", encoding="utf-8").write(u)
    # Kaching Bundles: Storefront API (graphql.json on the shop's myshopify domain), stats and events -> local routes
    for dp, _, fs in os.walk(jdir):
        if "kaching-bundles" not in dp:
            continue
        for f in fs:
            if not f.endswith(".js"):
                continue
            fp = os.path.join(dp, f)
            t = open(fp, encoding="utf-8").read()
            u = (t.replace("`https://${this.shopifyDomain}/api/${this.storefrontApiVersion}/graphql.json`",
                           "`${location.origin}/kaching/graphql.json`")
                 .replace("`https://bundles-stats.kachingappz.app`", "`${location.origin}/kaching/stats`")
                 .replace("`https://storefront-events.kachingappz.app`", "`${location.origin}/kaching/events`")
                 .replace("https://bundles-assets.kachingappz.app/widget/", "/kaching-assets/widget/"))
            if u != t:
                open(fp, "w", encoding="utf-8").write(u)


def rewrite_public_assets():
    """Theme CSS/JS reference images by absolute URLs: point them at the local copy."""
    files = []
    for dp, _, fs in os.walk(os.path.join(PUB, "cdn", "shop", "t")):
        files += [os.path.join(dp, f) for f in fs if f.endswith((".css", ".js"))]
    for dp, _, fs in os.walk(os.path.join(PUB, "extensions")):
        files += [os.path.join(dp, f) for f in fs if f.endswith(".css")]
    n = 0
    for p in files:
        txt = open(p, encoding="utf-8", errors="surrogateescape").read()
        new = rewrite(txt)
        if new != txt:
            open(p, "w", encoding="utf-8", errors="surrogateescape").write(new)
            n += 1
    return n


if __name__ == "__main__":
    os.makedirs(DATA, exist_ok=True)
    print(copy_assets(), "assets copied")
    print(rewrite_public_assets(), "theme css/js files pointed at local assets")
    patch_app_scripts()
    cat = build_catalog()
    print(len(cat), "products")
    print([(c["handle"], len(c["products"])) for c in build_collections(cat)])
    print(len(build_cards()), "product cards")
    idx = build_sections()
    print(len(idx), "pages,", sum(len(v["sections"]) for v in idx.values()), "section refs")
