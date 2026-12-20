/**
 * Renders a captured fragment of original markup as-is. `display: contents` keeps the wrapper
 * out of the layout so the original CSS selectors (`.shopify-section + .shopify-section`, …) still apply.
 */
export function RawHtml({ html, className }: { html: string; className?: string }) {
  // suppressHydrationWarning: the original theme.js (module scripts) upgrades the custom elements inside the
  // fragment and mutates their attributes before React hydrates, so innerHTML legitimately differs.
  return (
    <div
      className={className}
      style={{ display: "contents" }}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
