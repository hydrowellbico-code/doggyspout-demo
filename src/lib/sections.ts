import "server-only";
import fs from "node:fs";
import path from "node:path";
import pages from "@/data/pages.json";

const DIR = path.join(process.cwd(), "src", "data", "sections");

export type SectionRef = { id: string; type: string; file: string; group: boolean };

/** Captured pages keyed like the reference HTML files: "index", "products__2-2l-fountain", "pages__faqs". */
export type CapturedPage = {
  head: string;
  title: string;
  bodyTag: string;
  mainAttrs: string;
  prelude: string;
  between: string | null;
  afterMain: string | null;
  tail: string | null;
  groups: Record<"header-group" | "popup-group" | "footer-group", string[]>;
  sections: SectionRef[];
};

export const capturedPages = pages as unknown as Record<string, CapturedPage>;

const cache = new Map<string, string>();

/** Original server-rendered HTML of one section (assets point at /cdn/..., platform/app scripts stripped). */
export function readSection(file: string): string {
  const hit = cache.get(file);
  if (process.env.NODE_ENV === "production" && hit != null) return hit;
  const html = fs.readFileSync(path.join(DIR, file), "utf8");
  cache.set(file, html);
  return html;
}

export function templateSections(pageKey: string): SectionRef[] {
  return capturedPages[pageKey]?.sections ?? [];
}
