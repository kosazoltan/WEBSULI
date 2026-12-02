/**
 * P-054 J9 (docs/specs/2026-12-02-or-j9-dontobiro-indoklas-szures.md): the arbiter's model-written reason reaches a child (and, via
 * the cache, other children). It is cleaned (markup, links, addresses, control characters) and rejected when it echoes the prompt /
 * redaction or — for a not-fully-correct verdict — leaks the sample solution. A rejected reason becomes a neutral, state-bound text.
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
  if (PROMPT_ECHO.some(re => re.test(text))) return "";
  text = text
    .replace(/<[^>]*>/g, "")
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

/** The verdict as it may be shown / cached: filtered reason, or the neutral text of its state. */
export function filteredVerdict(verdict: ArbiterVerdict, sample: string): ArbiterVerdict {
  return { ...verdict, reason: sanitizeArbiterReason(verdict.reason, { state: verdict.state, sample }) };
}
