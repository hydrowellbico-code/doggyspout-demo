import "server-only";

type ChromePatch = (html: string, cookieHeader: string) => string;

/**
 * Render-time patches of the header/overlay group sections (cart count bubble, etc.).
 * Areas register a patch for a group section name ("header", "quick-cart"…) from their own module.
 * Several areas may patch the same section: pass a `key` (e.g. "cart") so each area keeps its own patch
 * (re-registering the same name+key replaces it, HMR-safe); patches run in registration order.
 */
const patches = new Map<string, Map<string, ChromePatch>>();

export function registerChromePatch(name: string, patch: ChromePatch, key = "default") {
  const forName = patches.get(name) ?? new Map<string, ChromePatch>();
  forName.set(key, patch);
  patches.set(name, forName);
}

export function applyChrome(name: string, html: string, cookieHeader: string): string {
  const forName = patches.get(name);
  if (!forName) return html;
  let out = html;
  for (const patch of forName.values()) out = patch(out, cookieHeader);
  return out;
}
