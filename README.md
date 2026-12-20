# DoggySpout — rebuild of a Shopify store (portfolio project)

**Live demo: https://hydrowellbico-code.github.io/doggyspout-demo/**

![Home page](docs/home.jpg)

Faithful rebuild of the DoggySpout Shopify store (water fountains for dogs), customized Shopify theme **Impulse 8.2.1**
("Cart Drawer Optimization"), served by a **Next.js 16** application that renders the original markup
section by section and itself answers the storefront APIs called by the theme's scripts.

A **100% German version** of the same store was also built (texts translated in the formal register, prices in
euros, DE market); it is not published here.

## What was done

- **88 pages rebuilt**: home, 25 product pages (fountains, packs, filters, "straight to checkout" offers),
  5 collections, blog + 10 articles, ~35 content pages (advertorials, listicles, landing pages, FAQ, about,
  affiliate program), legal pages, cart, search.
- **Section-by-section rendering**: each page is split into Shopify sections (`shopify-section-*`, groups
  header / popup / footer) from the original markup; the split follows tag depth and ignores
  tags written inside scripts and styles (prevents one section from swallowing another).
- **Local "mini Shopify"** (`src/proxy.ts`, `src/app/api`): AJAX cart (`/cart.js`, `/cart/add|change|update|clear.js`)
  in the exact Shopify format — line keys, totals, free gifts added with the fountain and discounted to $0,
  subscription plans —, product payloads `/products/<handle>.js|.json`, `/variants/<id>.js`, Section Rendering API
  (`?section_id=` / `?sections=`), predictive search and results page rendered with the theme's product cards.
- **Cart drawer, Kaching Bundles size selector, Judge.me reviews, Trustpilot TrustBox, Alia popup ("Try your
  luck")**: the original scripts run against local stand-ins that return the captured responses;
  nothing is sent to the apps. Analytics and tracking scripts removed.
- **Responsive images**: fix for local `srcset` (actual width read from the file header) to keep
  the same layout widths as with the Shopify CDN; CDN size variants served from the original.
- `scripts/prepare.py` turns the capture (not published) into `src/data/` (sections, catalog, cards) and `public/`.

## GitHub Pages version

GitHub Pages only serves static files. `scripts/export-static.mjs` renders each page from the Next server
(`next start`), prefixes all URLs with `/doggyspout-demo/` and copies only the media actually referenced.
The server endpoints are taken over in the browser by a **service worker** (`static/sw.js`): locally kept
cart, Section Rendering API, search, app stand-ins. The videos were re-encoded (H.264, 1280 px wide max) to lighten the demo.

Portfolio demo: **checkout disabled** (the checkout buttons display a message), forms don't send anything,
pages are `noindex`.

The media (`public/`, ~735 MB originally) are not in the `main` branch: the published version, pruned to only the
referenced files, is in the `gh-pages` branch.

![Product page](docs/product.jpg)

## Stack

Next.js 16 (App Router, proxy, route handlers) · React 19 · TypeScript · Shopify Liquid / Impulse theme (Online
Store 2.0, original markup) · Service Worker · Python (data preparation)

## Run locally

```
npm ci
npx next build && npx next start -p 3920
```

---

Rebuilt for portfolio purposes only; the brand and its content belong to their respective owners. This is not the official site and no purchase is possible.
