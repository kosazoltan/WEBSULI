/**
 * P-054 J9 (docs/specs/2026-12-02-or-j9-dontobiro-indoklas-szures.md): the arbiter's model-written reason reaches a child (and, via
 * the cache, other children). It is cleaned (markup, links, addresses, control characters) and rejected when it echoes the prompt /
 * redaction or — for a not-fully-correct verdict — leaks the sample solution. Rejection yields an EMPTY reason here; the neutral,
 * state-bound text (`NEUTRAL_REASON`) is applied at display time by `judgeOpenAnswer`, so the cache stores the empty reason.
 */
import type { ArbiterVerdict } from "./arbiter";

const REASON_MAX = 200;
const LEAK_NGRAM = 6;

export const NEUTRAL_REASON: Record<ArbiterVerdict["state"], string> = {
  ok: "Jó válasz — a lényeg benne van.",
  partial: "Részben jó — nézd át még egyszer a feladatot!",
  fail: "Ez még nem jó — nézd át még egyszer a feladatot!",
};

const PROMPT_ECHO = [/\bsystem\s*prompt/i, /rendszer\s*prompt/i, /\bjson\b/i, /\bignore\s+(all\s+)?(previous|prior)/i, /utasítás\p{L}*\s+figyelmen\s+kívül/iu, /kitakarva/i];

// Only real markup is stripped: an HTML comment, or a tag whose name is a known HTML element followed by `>`, `/` or attribute-like
// tokens. Maths such as "2 < 4 > 1", "a<b és b>c" or "x<5 és x>2" is kept (review #789: the old `<[^>]*>` ate inequalities).
const HTML_TAG_NAMES = "a|abbr|b|big|blockquote|body|br|button|center|code|del|div|em|embed|font|form|h[1-6]|head|hr|html|i|iframe|img|input|ins|kbd|li|link|mark|meta|object|ol|p|pre|q|s|script|small|span|strike|strong|style|sub|sup|svg|table|tbody|td|textarea|th|thead|title|tr|tt|u|ul|var";
const HTML_MARKUP = new RegExp(`<!--[\\s\\S]*?(?:-->|$)|<\\/?(?:${HTML_TAG_NAMES})(?:\\s+[a-z_:][\\w:.-]*(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'<>=]+))?)*\\s*\\/?>`, "gi");
// Markdown / code emphasis characters, removed only for the prompt-echo test so "**system** prompt" or "`system prompt`" is caught.
const EMPHASIS = /[*_`~]/g;

const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

function leaksSample(reason: string, sample: string): boolean {
  const s = words(sample);
  if (s.length < LEAK_NGRAM) return false;
  const grams = new Set<string>();
  for (let i = 0; i + LEAK_NGRAM <= s.length; i++) grams.add(s.slice(i, i + LEAK_NGRAM).join(" "));
  const r = words(reason);
  for (let i = 0; i + LEAK_NGRAM <= r.length; i++) if (grams.has(r.slice(i, i + LEAK_NGRAM).join(" "))) return true;
  return false;
}

export function sanitizeArbiterReason(reason: string, ctx: { state: ArbiterVerdict["state"]; sample: string }): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is stripped here
  let text = reason.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  text = text.replace(HTML_MARKUP, "");
  // The echo test runs on the markup-free, emphasis-free text: a formatted echo ("<b>system</b> prompt", "**system** prompt") —
  // e.g. in a legacy cache entry written before this filter — is rejected too.
  if (PROMPT_ECHO.some(re => re.test(text.replace(EMPHASIS, "")))) return "";
  text = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "")
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, "")
    .replace(/\+?\d(?:[\s\-/().]*\d){6,}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, REASON_MAX);
  if (ctx.state !== "ok" && leaksSample(text, ctx.sample)) return "";
  return text;
}

/** The verdict as it may be cached: filtered reason, EMPTY when rejected (the caller shows `NEUTRAL_REASON[state]` instead). */
export function filteredVerdict(verdict: ArbiterVerdict, sample: string): ArbiterVerdict {
  return { ...verdict, reason: sanitizeArbiterReason(verdict.reason, { state: verdict.state, sample }) };
}
