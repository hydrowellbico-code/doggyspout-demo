import "server-only";

/**
 * Pages that were not captured themselves but exist in the store: areas return the <main> content for them here;
 * null = 404 like Shopify.
 */
type MainRenderer = (key: string) => string | null | Promise<string | null>;
const renderers = new Map<string, MainRenderer>();

export function registerMainRenderer(name: string, fn: MainRenderer) {
  renderers.set(name, fn);
}

export async function renderPageMain(key: string): Promise<string | null> {
  for (const fn of renderers.values()) {
    const html = await fn(key);
    if (html != null) return html;
  }
  return null;
}
