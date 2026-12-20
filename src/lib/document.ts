/** Theme asset folder (local copies of the original Impulse 8.2.1 bundle, theme t/17). */
export const THEME_ASSETS = "/cdn/shop/t/17/assets";

/** Minimal `window.Shopify` the theme and section scripts read (routes, currency); no analytics. */
export const shopifyGlobals = `var Shopify = window.Shopify || {};
window.Shopify = Shopify;
Shopify.shop = "doggyspout.myshopify.com";
Shopify.locale = "en";
Shopify.currency = {"active":"USD","rate":"1.0"};
Shopify.country = "US";
Shopify.theme = {"name":"CW - Cart Drawer Optimization ","id":190923505947,"schema_name":"Impulse","schema_version":"8.2.1","theme_store_id":null,"role":"main"};
Shopify.routes = Shopify.routes || {};
Shopify.routes.root = "/";
Shopify.loadFeatures = Shopify.loadFeatures || function (features, cb) { if (cb) setTimeout(function () { cb(); }, 0); };`;
