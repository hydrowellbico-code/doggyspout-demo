import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RawHtml } from "@/components/RawHtml";
import { pageKeyFor, resolvePage } from "@/lib/pages";
import { readSection, templateSections } from "@/lib/sections";
import { renderBody } from "@/lib/shell";
import { renderPageMain } from "@/lib/render/page-main";

type Props = PageProps<"/[[...slug]]">;

async function keyOf({ params, searchParams }: Props) {
  const { slug } = await params;
  const { q, page } = await searchParams;
  let segs: string[] = [];
  try {
    segs = slug?.map(decodeURIComponent) ?? [];
  } catch {
    segs = slug ?? [];
  }
  return pageKeyFor(segs, typeof q === "string" ? q : undefined, Number(typeof page === "string" ? page : 1) || 1);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const r = resolvePage(await keyOf(props));
  return r?.own ? { title: { absolute: r.page.title } } : {};
}

/** Every captured template, rendered from the original section markup inside the original <main>. */
export default async function CapturedPage(props: Props) {
  const key = await keyOf(props);
  const r = resolvePage(key);
  if (!r) notFound();
  const custom = r.own ? null : await renderPageMain(key);
  if (!r.own && custom == null) notFound();
  const sections = custom ?? templateSections(r.key).map((s) => readSection(s.file)).join("\n");
  return <RawHtml html={await renderBody(r.page, `<main ${r.page.mainAttrs}>${sections}</main>`)} />;
}
