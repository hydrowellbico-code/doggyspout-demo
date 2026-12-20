import "server-only";
import { readSection, capturedPages } from "@/lib/sections";
import { pageKeyFor } from "@/lib/pages";

/**
 * Section Rendering API: theme.js asks for `<url>?section_id=<id>` and swaps the returned markup in.
 * Each area registers a renderer for the section types it makes dynamic (cart drawer, main product for
 * a variant, collection facets, predictive search…). Anything else falls back to the captured markup.
 */
export type SectionRequest = {
  /** Section id as theme.js sends it, e.g. "sections--24815511634257__cart-drawer" or "template--…__main". */
  sectionId: string;
  /** Section type: the part after "__" ("cart-drawer", "main", "faq_g6t3WQ"). */
  type: string;
  /** Page path the request was made against ("/", "/products/lift-up-bra-black", "/collections/shop-all"). */
  path: string;
  searchParams: URLSearchParams;
  cookieHeader: string;
};

export type SectionRenderer = (req: SectionRequest) => string | null | Promise<string | null>;

const renderers: SectionRenderer[] = [];
const keyed = new Map<string, number>();

/**
 * Register from src/lib/render/index.ts (one import per area). Return null to pass.
 * Pass a `key` to make the registration HMR-safe: re-registering the same key replaces the previous
 * renderer instead of leaving a stale one in front of it during `next dev` (cart, product… use it).
 */
export function registerSectionRenderer(renderer: SectionRenderer, key?: string) {
  const index = key == null ? undefined : keyed.get(key);
  if (index != null) {
    renderers[index] = renderer;
    return;
  }
  if (key != null) keyed.set(key, renderers.length);
  renderers.push(renderer);
}

export async function renderSection(req: SectionRequest): Promise<string | null> {
  for (const render of renderers) {
    const html = await render(req);
    if (html != null) return html;
  }
  // fallback: the captured section with that type on the requested page, or on any page
  const key = pageKeyFor(req.path.split("/").filter(Boolean));
  const pages = [capturedPages[key], ...Object.values(capturedPages)].filter(Boolean);
  for (const page of pages) {
    const ref = page.sections.find((s) => s.id === req.sectionId || s.id.split("__")[1] === req.type);
    if (ref) return readSection(ref.file);
  }
  return null;
}
