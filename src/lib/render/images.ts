import "server-only";
import fs from "node:fs";
import path from "node:path";

/**
 * Responsive images served from the local /cdn copy.
 *
 * On the original every srcset candidate (`…/file.jpg?width=360 360w`) is a CDN rendition exactly that wide, so an
 * <img> with srcset + sizes has the intrinsic width given by `sizes` (e.g. 304 px for a product card at 1440).
 * The local copy has one file per image behind every candidate: Chrome then derives the intrinsic width from that
 * file divided by the candidate's density (1200 px / (360w / 304 px) = 1013 px), which changes every shrink-to-fit
 * layout that contains the image (live /search?q=bra: results grid 1291 px wide with 304 px columns; with the local
 * files 1330 px / 313.7 px; live /collections/bhs USP card image 302.5 px wide).
 * When all candidates of a local srcset are the same file, describe that file once with its real pixel width (read
 * from the file header): the intrinsic width is `sizes` again, as on the original, and the same file is displayed.
 */
const PUBLIC = path.join(process.cwd(), "public");
const widths = new Map<string, number | null>();

function readWidth(file: string): number | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const b = buf.subarray(0, n);
    // PNG: IHDR width at byte 16
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16);
    // GIF
    if (b.toString("ascii", 0, 3) === "GIF") return b.readUInt16LE(6);
    // WebP
    if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
      const chunk = b.toString("ascii", 12, 16);
      if (chunk === "VP8 ") return b.readUInt16LE(26) & 0x3fff;
      if (chunk === "VP8L") return 1 + (((b[22] & 0x3f) << 8) | b[21]);
      if (chunk === "VP8X") return 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      return null;
    }
    // JPEG: walk the markers up to a SOFn
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1];
        const len = b.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return b.readUInt16BE(i + 7);
        i += 2 + len;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

function fileWidth(url: string): number | null {
  const clean = decodeURIComponent(url.split(/[?#]/)[0]);
  if (!widths.has(clean)) {
    const file = path.join(PUBLIC, clean);
    widths.set(clean, file.startsWith(PUBLIC) ? readWidth(file) : null);
  }
  return widths.get(clean) ?? null;
}

const SRCSET = /(\ssrcset=")([^"]*)(")/gi;

export function fixLocalSrcset(html: string): string {
  if (!html.includes("srcset")) return html;
  return html.replace(SRCSET, (all, open: string, value: string, close: string) => {
    const urls = value
      .split(",")
      .map((c) => c.trim().split(/\s+/)[0])
      .filter(Boolean);
    if (!urls.length || !urls[0].startsWith("/") || urls[0].startsWith("//")) return all;
    if (urls.some((u) => u !== urls[0])) return all;
    if (!/\d+w\b/.test(value)) return all;
    const w = fileWidth(urls[0]);
    return w ? `${open}${urls[0]} ${w}w${close}` : all;
  });
}
