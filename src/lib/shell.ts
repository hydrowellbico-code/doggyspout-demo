import "server-only";
import { headers } from "next/headers";
import { readSection, type CapturedPage } from "@/lib/sections";
import { pageKeyForPath } from "@/lib/pages";
import { applyChrome } from "@/lib/render/chrome";
import { fixLocalSrcset } from "@/lib/render/images";
import "@/lib/render";

const groupName = (file: string) => file.replace(/^_group__/, "").replace(/__[0-9a-f]{8}\.html$/, "");

/**
 * The whole <body> content as ONE string, in original document order: theme <head> part (styles + theme settings +
 * jQuery/vendor/theme.js), prelude, header-group, popup-group, <main>, footer-group, body tail (cart drawer, modals).
 * Rendered by a single RawHtml so the original markup (not always balanced) can't break React's tree.
 */
export async function renderBody(page: CapturedPage, mainHtml: string): Promise<string> {
  const h = await headers();
  const cookie = h.get("cookie") ?? "";
  const returnTo = (h.get("x-shopify-path") ?? "/").replace(/"/g, "&quot;");
  const group = (g: keyof CapturedPage["groups"]) =>
    page.groups[g].map((f) => applyChrome(groupName(f), readSection(f).replaceAll("__RETURN_TO__", returnTo), cookie)).join("\n");
  const parts = [
    readSection(page.head),
    readSection(page.prelude),
    "<!-- BEGIN sections: header-group -->",
    group("header-group"),
    "<!-- END sections: header-group -->",
    "<!-- BEGIN sections: popup-group -->",
    group("popup-group"),
    "<!-- END sections: popup-group -->",
    page.between ? readSection(page.between) : "",
    mainHtml,
    page.afterMain ? readSection(page.afterMain) : "",
    "<!-- BEGIN sections: footer-group -->",
    group("footer-group"),
    // the tail starts with "<!-- END sections: footer-group -->" (cart drawer, modals, theme scripts)
    page.tail ? applyChrome("tail", readSection(page.tail), cookie) : "<!-- END sections: footer-group -->",
  ];
  const html = fixLocalSrcset(parts.join("\n"));
  return html;
}


export async function currentPageKey(): Promise<string> {
  const h = await headers();
  return pageKeyForPath(h.get("x-shopify-path") ?? "/", h.get("x-shopify-search") ?? "");
}

/** Stylesheet URLs of the page's original <head>, in order (also linked in the real <head> by the layout). */
export function headStylesheets(page: CapturedPage | undefined): string[] {
  if (!page) return [];
  const out: string[] = [];
  for (const m of readSection(page.head).matchAll(/<link[^>]*>/gi)) {
    if (!/stylesheet/i.test(m[0])) continue;
    const href = m[0].match(/href=["']([^"']+)["']/i)?.[1];
    if (href) out.push(href.replace(/&amp;/g, "&"));
  }
  return out;
}
