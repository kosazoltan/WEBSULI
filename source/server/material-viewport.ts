/**
 * MOBIL-KOZMETIKAI-KOR (docs/specs/2026-12-07-mobil-kozmetikai-kor.md, C3b): an uploaded full HTML material may forbid pinch-zoom
 * (`user-scalable=no`, `maximum-scale=1`). A child on a phone must be able to zoom, like everywhere else in the app (index.html:
 * `maximum-scale=5.0, user-scalable=yes`). Only the zoom-blocking parts of the viewport meta change; everything else is kept.
 *
 * Review PR #867: this runs on every public `/dev/:id` render of uploaded HTML, so the scan is linear — each `<meta` start is
 * found by a forward search, its end is the first `>` after it, and the scan stops when no `>` is left (no complete tag can
 * follow). Attributes are tokenized, so only a real `name` / `content` attribute counts (`data-content` is not `content`).
 * Codex #867: the text of comments and raw-text elements (script, style, textarea, title) is not markup — skipped to their end; an
 * unclosed one swallows the rest of the document, as in the browser.
 */
const SCAN = /<!--|<(script|style|textarea|title|meta)(?=[\s/>])/giu;
const RAW_TEXT_END: Readonly<Record<string, RegExp>> = Object.fromEntries(["script", "style", "textarea", "title"].map((name) => [name, new RegExp(`</${name}(?=[\\s/>])`, "giu")]));

/** The position after the comment / raw text starting at `from`; -1 when it is never closed. */
function rawTextEnd(html: string, name: string | undefined, from: number): number {
  if (name === undefined) { const end = html.indexOf("-->", from); return end < 0 ? -1 : end + 3; }
  const close = RAW_TEXT_END[name]!;
  close.lastIndex = from;
  return close.exec(html) ? close.lastIndex : -1;
}
// name[=value]; value: "…", '…' or unquoted. No nested quantifiers — every attempt is bounded by the next quote or delimiter.
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/gu;

function zoomableContent(content: string): string {
  return content
    .replace(/(user-scalable\s*=\s*)(?:no|0)\b/giu, "$1yes")
    .replace(/(maximum-scale\s*=\s*)(\d+(?:\.\d+)?)/giu, (whole, key: string, value: string) => (Number(value) < 5 ? `${key}5.0` : whole));
}

/** Rewrites the `content` of one complete `<meta …>` tag if (and only if) its `name` is `viewport`; HTML keeps the first duplicate. */
function rewriteMetaTag(tag: string): string {
  let name: string | undefined;
  let content: { start: number; end: number; value: string } | undefined;
  for (const match of tag.slice("<meta".length, -1).matchAll(ATTRIBUTE)) {
    const key = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4];
    if (value === undefined) continue;
    if (key === "name" && name === undefined) name = value;
    if (key === "content" && content === undefined) {
      const end = "<meta".length + match.index + match[0].length - (match[4] === undefined ? 1 : 0);
      content = { start: end - value.length, end, value };
    }
  }
  if (name?.trim().toLowerCase() !== "viewport" || !content) return tag;
  return `${tag.slice(0, content.start)}${zoomableContent(content.value)}${tag.slice(content.end)}`;
}

export function allowViewportZoom(html: string): string {
  let out = "";
  let copied = 0;
  SCAN.lastIndex = 0;
  for (let start = SCAN.exec(html); start; start = SCAN.exec(html)) {
    const name = start[1]?.toLowerCase();
    if (name !== "meta") {
      const next = rawTextEnd(html, name, SCAN.lastIndex);
      if (next < 0) break;
      SCAN.lastIndex = next;
      continue;
    }
    const end = html.indexOf(">", start.index);
    if (end < 0) break;
    const tag = html.slice(start.index, end + 1);
    const rewritten = rewriteMetaTag(tag);
    if (rewritten !== tag) {
      out += html.slice(copied, start.index) + rewritten;
      copied = end + 1;
    }
    SCAN.lastIndex = end + 1;
  }
  return copied === 0 ? html : out + html.slice(copied);
}
