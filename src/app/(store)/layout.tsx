import type { Metadata } from "next";
import { shopifyGlobals } from "@/lib/document";
import { resolvePage } from "@/lib/pages";
import { currentPageKey, headStylesheets } from "@/lib/shell";
import "../globals.css";

export const metadata: Metadata = {
  title: { default: "DoggySpout", template: "%s" },
  icons: { icon: "/cdn/shop/files/Favicon_32x32.png" },
};

const KLAVIYO_FONTS =
  "https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,500;1,600;1,700;1,800;1,900&family=Montserrat:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900&family=Open+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,500;1,600;1,700;1,800&family=Poppins:ital,wght@0,100;0,200;0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,100;1,200;1,300;1,400;1,500;1,600;1,700;1,800;1,900&family=Poppins:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400;1,500;1,600;1,700;1,800&display=swap";

/** `<body class="template-index" data-center-text="false" …>` of the captured page -> React props. */
function bodyProps(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = m[1].toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? "";
    out[name === "class" ? "className" : name] = value;
  }
  return out;
}

/**
 * Root layout: <html> + <body> with the original template attributes. Pages render the whole body content
 * through `renderBody()` (src/lib/shell.ts) inside one RawHtml. The page's head stylesheets are also linked in the
 * real <head> so they block the first paint like on the original (same links stay in the body copy, same cascade).
 */
export default async function StoreLayout({ children }: LayoutProps<"/">) {
  const resolved = resolvePage(await currentPageKey());
  const page = resolved?.page;
  return (
    <html lang="en" className="no-js" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: shopifyGlobals }} />
        {headStylesheets(page).map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
        {/* Loaded on every live page by the Klaviyo onsite runtime (dropped here); the theme's 700/800 Poppins text
            relies on these faces, without them the browser synthesizes bold and lines wrap differently. */}
        <link rel="stylesheet" href={KLAVIYO_FONTS} />
      </head>
      <body {...bodyProps(page?.bodyTag ?? `class="template-page"`)} suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
