/**
 * MOBIL-KOZMETIKAI-KOR (docs/specs/2026-12-07-mobil-kozmetikai-kor.md, C3b): an uploaded full HTML material may forbid pinch-zoom
 * (`user-scalable=no`, `maximum-scale=1`). A child on a phone must be able to zoom, like everywhere else in the app (index.html:
 * `maximum-scale=5.0, user-scalable=yes`). Only the zoom-blocking parts of the viewport meta change; everything else is kept.
 */
const VIEWPORT_META = /<meta\b[^>]*\bname\s*=\s*["']?viewport["']?[^>]*>/giu;
const CONTENT_ATTR = /(\bcontent\s*=\s*)(["'])([^"']*)\2/iu;

function zoomableContent(content: string): string {
  return content
    .replace(/(user-scalable\s*=\s*)(?:no|0)\b/giu, "$1yes")
    .replace(/(maximum-scale\s*=\s*)(\d+(?:\.\d+)?)/giu, (whole, key: string, value: string) => (Number(value) < 5 ? `${key}5.0` : whole));
}

export function allowViewportZoom(html: string): string {
  return html.replace(VIEWPORT_META, (tag) => tag.replace(CONTENT_ATTR, (_whole, key: string, quote: string, content: string) => `${key}${quote}${zoomableContent(content)}${quote}`));
}
