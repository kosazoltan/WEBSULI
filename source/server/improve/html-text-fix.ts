// docs/specs/2026-12-07-html-szovegcsere-eszkoz.md — deterministic text-literal fixes for legacy HTML materials.
//
// This is NOT a general HTML writer and it does not replace the verifyLessonMethodHtml publication gate: a fix may only change
// characters inside a text node, an attribute value or a JavaScript string/template literal of a <script>. Two independent guards
// enforce that: (1) the slot guard — the changed core of every fix lies inside ONE such slot of the original HTML; (2) the
// structure guard — the parse5 DOM signature (element order and names, attribute keys, comments, <style> text, script code with
// the string-literal contents masked) is identical before and after.
import { createHash } from "node:crypto";
import { parse as parseJs, type Token } from "acorn";
import { parse as parseHtml, type DefaultTreeAdapterMap } from "parse5";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
type ParentNode = DefaultTreeAdapterMap["parentNode"];

export type HtmlTextFix = { fileId: string; find: string; replace: string; label?: string };
export type HtmlTextFixInput = Pick<HtmlTextFix, "find" | "replace" | "label">;
export type HtmlTextSlotKind = "text" | "attribute" | "script-string";
export type HtmlTextChange = { label?: string; offset: number; find: string; replace: string; slot: HtmlTextSlotKind };
export type HtmlTextFixPlan = { html: string; changes: HtmlTextChange[] };

export class HtmlTextFixError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HtmlTextFixError";
  }
}

export const sha256Hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

const FIX_KEYS = new Set(["fileId", "find", "replace", "label"]);

/** The input file is a non-empty JSON list of {fileId, find, replace[, label]} items. */
export function parseHtmlTextFixList(raw: unknown): HtmlTextFix[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HtmlTextFixError("A javításlista nem üres JSON-lista kell legyen ({fileId, find, replace}).");
  return raw.map((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new HtmlTextFixError(`#${i + 1}: objektum kell.`);
    const o = item as Record<string, unknown>;
    const extra = Object.keys(o).filter(k => !FIX_KEYS.has(k));
    if (extra.length) throw new HtmlTextFixError(`#${i + 1}: ismeretlen mező: ${extra.join(", ")}`);
    if (typeof o.fileId !== "string" || !o.fileId) throw new HtmlTextFixError(`#${i + 1}: a fileId kötelező szöveg.`);
    if (typeof o.find !== "string" || !o.find) throw new HtmlTextFixError(`#${i + 1}: a find kötelező, nem üres szöveg.`);
    if (typeof o.replace !== "string") throw new HtmlTextFixError(`#${i + 1}: a replace kötelező szöveg.`);
    if (o.label !== undefined && typeof o.label !== "string") throw new HtmlTextFixError(`#${i + 1}: a label szöveg.`);
    return { fileId: o.fileId, find: o.find, replace: o.replace, ...(o.label !== undefined ? { label: o.label as string } : {}) };
  });
}

// ---------------------------------------------------------------- script tokens

const JS_TYPES = /^(|text\/javascript|application\/javascript|module|text\/ecmascript|application\/ecmascript)$/i;

/** acorn tokens of a script body, or null when it is not parseable JS/JSON (then the script is opaque: no slots, raw signature). */
type Tok = { label: string; start: number; end: number };

function scriptTokens(code: string, type: string): Tok[] | null {
  const attempts: Array<{ src: string; shift: number; sourceType: "script" | "module" }> = JS_TYPES.test(type.trim())
    ? [{ src: code, shift: 0, sourceType: "script" }, { src: code, shift: 0, sourceType: "module" }]
    : [{ src: `(${code}\n)`, shift: 1, sourceType: "script" }]; // JSON-like payloads are a JS expression
  for (const a of attempts) {
    const tokens: Token[] = [];
    try {
      parseJs(a.src, { ecmaVersion: "latest", sourceType: a.sourceType, allowReturnOutsideFunction: true, allowHashBang: true, onToken: tokens });
    } catch {
      continue;
    }
    return tokens
      .filter(t => t.start >= a.shift && t.end <= a.shift + code.length)
      .map(t => ({ label: t.type.label, start: t.start - a.shift, end: t.end - a.shift }));
  }
  return null;
}

/** [start, end) interiors of the string/template literals of a script body (offsets relative to the body). */
function literalInteriors(tokens: Tok[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const t of tokens) {
    if (t.label === "string") out.push([t.start + 1, t.end - 1]);
    else if (t.label === "template") out.push([t.start, t.end]);
  }
  return out;
}

function maskLiterals(code: string, tokens: Tok[]): string {
  let out = "";
  let at = 0;
  for (const [s, e] of literalInteriors(tokens)) {
    out += code.slice(at, s);
    at = e;
  }
  return out + code.slice(at);
}

// ---------------------------------------------------------------- DOM walk

const isElement = (n: Node): n is Element => "tagName" in n;
const attrOf = (n: Element, name: string) => n.attrs.find(a => a.name === name)?.value;
/** Event-handler and style attributes hold code, not text: their values are part of the structure, never a fix slot. */
const codeAttribute = (name: string) => /^on/i.test(name) || name.toLowerCase() === "style";
/** Raw-text containers other than <script>: their text may hold markup or CSS, so it is structure, never a fix slot. */
const RAW_TEXT = new Set(["style", "noscript", "iframe", "xmp", "noembed", "noframes", "plaintext"]);

function children(n: Node): Node[] {
  const own = "childNodes" in n ? (n as ParentNode).childNodes : [];
  const content = isElement(n) && n.tagName === "template" ? (n as unknown as { content?: ParentNode }).content : undefined;
  return content ? [...own, ...content.childNodes] : own;
}

type Slot = { start: number; end: number; kind: HtmlTextSlotKind };

function walk(html: string, visit: { element?(e: Element): void; text?(n: DefaultTreeAdapterMap["textNode"], parent: Element | null): void; comment?(n: DefaultTreeAdapterMap["commentNode"]): void; doctype?(n: DefaultTreeAdapterMap["documentType"]): void }) {
  const doc = parseHtml(html, { sourceCodeLocationInfo: true });
  const rec = (n: Node, parent: Element | null) => {
    if (isElement(n)) visit.element?.(n);
    else if (n.nodeName === "#text") visit.text?.(n as DefaultTreeAdapterMap["textNode"], parent);
    else if (n.nodeName === "#comment") visit.comment?.(n as DefaultTreeAdapterMap["commentNode"]);
    else if (n.nodeName === "#documentType") visit.doctype?.(n as DefaultTreeAdapterMap["documentType"]);
    for (const c of children(n)) rec(c, isElement(n) ? n : parent);
  };
  rec(doc as unknown as Node, null);
}

/** Every place where a text-literal fix may change characters, in source offsets of the original HTML. */
function textSlots(html: string): Slot[] {
  const slots: Slot[] = [];
  walk(html, {
    element(e) {
      const loc = e.sourceCodeLocation?.attrs;
      if (!loc) return;
      for (const a of e.attrs) {
        const l = loc[a.name];
        if (!l || codeAttribute(a.name)) continue;
        const raw = html.slice(l.startOffset, l.endOffset);
        const eq = raw.indexOf("=");
        if (eq < 0) continue;
        let v = eq + 1;
        while (/\s/.test(raw[v] ?? "")) v++;
        const quoted = raw[v] === "\"" || raw[v] === "'";
        slots.push({ start: l.startOffset + v + (quoted ? 1 : 0), end: l.endOffset - (quoted ? 1 : 0), kind: "attribute" });
      }
    },
    text(n, parent) {
      const loc = n.sourceCodeLocation;
      if (!loc) return;
      if (parent && RAW_TEXT.has(parent.tagName)) return;
      if (parent?.tagName === "script") {
        const tokens = scriptTokens(n.value, attrOf(parent, "type") ?? "");
        // The raw source of a script text equals its value (no entity decoding inside <script>).
        if (!tokens || html.slice(loc.startOffset, loc.endOffset) !== n.value) return;
        for (const [s, e] of literalInteriors(tokens)) slots.push({ start: loc.startOffset + s, end: loc.startOffset + e, kind: "script-string" });
        return;
      }
      slots.push({ start: loc.startOffset, end: loc.endOffset, kind: "text" });
    },
  });
  return slots;
}

/**
 * Structure signature: element names and order, attribute keys (plus the values of event-handler/style attributes), comments,
 * doctype, raw-text container text (<style>, <noscript>, <iframe> …) and script code outside string literals. Text-node contents, other attribute values and script
 * string-literal contents are NOT part of it.
 */
export function htmlStructureSignature(html: string): string {
  const parts: string[] = [];
  walk(html, {
    doctype: d => parts.push(`!${d.name}`),
    comment: c => parts.push(`#c:${c.data}`),
    element: e => parts.push(`<${e.tagName} ${e.attrs.map(a => codeAttribute(a.name) ? `${a.name}=${JSON.stringify(a.value)}` : a.name).join(" ")}>${e.childNodes.length}`),
    text(n, parent) {
      if (parent && RAW_TEXT.has(parent.tagName)) parts.push(`#raw:${parent.tagName}:${n.value}`);
      else if (parent?.tagName === "script") {
        const tokens = scriptTokens(n.value, attrOf(parent, "type") ?? "");
        parts.push(tokens ? `#js:${maskLiterals(n.value, tokens)}` : `#opaque:${n.value}`);
      } else parts.push("#t");
    },
  });
  return sha256Hex(parts.join("\n"));
}

// ---------------------------------------------------------------- planning

function occurrences(haystack: string, needle: string): number[] {
  const out: number[] = [];
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/**
 * Plans all fixes on ONE html at once (positions are taken on the original). Throws HtmlTextFixError — and nothing is
 * produced — when any find does not occur exactly once, finds overlap, a changed core leaves its text slot, or the DOM
 * structure would change.
 */
export function planHtmlTextFixes(html: string, fixes: HtmlTextFixInput[]): HtmlTextFixPlan {
  if (fixes.length === 0) throw new HtmlTextFixError("Nincs javítás.");
  const name = (f: HtmlTextFixInput, i: number) => f.label ? `"${f.label}"` : `#${i + 1}`;
  const located = fixes.map((f, i) => {
    if (!f.find) throw new HtmlTextFixError(`${name(f, i)}: üres keresett szöveg.`);
    if (f.find === f.replace) throw new HtmlTextFixError(`${name(f, i)}: a csere nem változtat semmit.`);
    const at = occurrences(html, f.find);
    if (at.length !== 1) throw new HtmlTextFixError(`${name(f, i)}: a keresett szöveg ${at.length}× fordul elő (pontosan 1 kell).`);
    return { f, i, start: at[0], end: at[0] + f.find.length };
  });
  const sorted = [...located].sort((a, b) => a.start - b.start);
  for (let k = 1; k < sorted.length; k++) {
    if (sorted[k].start < sorted[k - 1].end) throw new HtmlTextFixError(`${name(sorted[k - 1].f, sorted[k - 1].i)} és ${name(sorted[k].f, sorted[k].i)}: átfedő találat.`);
  }
  const slots = textSlots(html);
  const changes: HtmlTextChange[] = located.map(({ f, i, start }) => {
    let p = 0;
    while (p < f.find.length && p < f.replace.length && f.find[p] === f.replace[p]) p++;
    let q = 0;
    while (q < f.find.length - p && q < f.replace.length - p && f.find[f.find.length - 1 - q] === f.replace[f.replace.length - 1 - q]) q++;
    const a = start + p;
    const b = start + f.find.length - q;
    const slot = slots.find(s => s.start <= a && b <= s.end);
    if (!slot) throw new HtmlTextFixError(`${name(f, i)}: a változó rész (${JSON.stringify(f.find.slice(p, f.find.length - q))}) nem egyetlen szövegcsomópontban / attribútumértékben / script-sztringben van.`);
    return { ...(f.label !== undefined ? { label: f.label } : {}), offset: start, find: f.find, replace: f.replace, slot: slot.kind };
  });
  let out = "";
  let at = 0;
  for (const { f, start, end } of sorted) {
    out += html.slice(at, start) + f.replace;
    at = end;
  }
  out += html.slice(at);
  if (htmlStructureSignature(out) !== htmlStructureSignature(html)) throw new HtmlTextFixError("A csere megváltoztatná a HTML szerkezetét (tag / attribútumkulcs / script-kód) — leállítva.");
  return { html: out, changes };
}
