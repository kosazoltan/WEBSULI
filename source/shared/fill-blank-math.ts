/**
 * MOBIL-KIEG-KETERTELMU (docs/specs/2026-12-07-mobil-kieg-ketertelmu.md): fill-in-the-blank (`try/fillBlank`) blanks that sit in
 * a simple arithmetic equation. One rule for the learner-side checker and the generation boundary:
 *  - `solved`: the blank is the single unknown of `a ∘ b = c` (or `c = a ∘ b`), every other term a number → its value is computable;
 *  - `open`: the other side of the blank's equation is `?` → the blank is not determined by the text (ambiguous item);
 *  - `text`: anything else (words, several blanks in one equation, multi-operator expressions) → key-only check, unchanged.
 * Pure, DOM-free.
 */
import { textAnswerMatches } from "./text-answer";

export type BlankKind = { kind: "solved"; value: number } | { kind: "open" } | { kind: "text" };
export type BlankVerdict = "ok" | "wrong" | "ambiguous";
export type FillBlankCheck = { state: "correct" | "ambiguous" | "wrong"; blanks: BlankVerdict[] };

type Op = "+" | "-" | "*" | "/";
type Tok =
  | { t: "num"; v: number }
  | { t: "blank"; i: number }
  | { t: "q" }
  | { t: "op"; op: Op }
  | { t: "eq" }
  | { t: "math" }
  | { t: "other" };

const BLANK = /^_{3,}/;
const NUMBER = /^\d+(?:[.,]\d+)?/;
const OPS: Record<string, Op> = { "+": "+", "-": "-", "−": "-", "–": "-", "×": "*", "·": "*", "*": "*", ":": "/", "/": "/", "÷": "/" };

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  let blank = 0;
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const ch = text[i];
    if (/\s/u.test(ch)) { i++; continue; }
    const b = BLANK.exec(rest);
    if (b) { out.push({ t: "blank", i: blank++ }); i += b[0].length; continue; }
    const n = NUMBER.exec(rest);
    if (n) { out.push({ t: "num", v: Number(n[0].replace(",", ".")) }); i += n[0].length; continue; }
    // A minus right before a digit, where no term precedes it, is the sign of a negative number (`−5 + 3 = ___`), not an operator.
    if ((ch === "-" || ch === "−" || ch === "–" || ch === "+") && !isTerm(out[out.length - 1])) {
      const sn = NUMBER.exec(text.slice(i + 1));
      if (sn) { const mag = Number(sn[0].replace(",", ".")); out.push({ t: "num", v: ch === "+" ? mag : -mag }); i += 1 + sn[0].length; continue; }
    }
    if (ch === "?") {
      // A `?` right after a number / blank that no operator or `=` follows is sentence punctuation (`3 + 4 = ___?`), not an unknown term.
      const prev = out[out.length - 1];
      const next = /^\s*(.)/u.exec(text.slice(i + 1))?.[1];
      const punctuation = !!prev && (prev.t === "num" || prev.t === "blank") && !(next && (next === "=" || OPS[next]));
      out.push(punctuation ? { t: "other" } : { t: "q" });
      i++;
      continue;
    }
    // Keep an explanation after an open result ("= ? (itt is …)") separate from implicit multiplication.
    if (ch === "(" || ch === ")") {
      const note = ch === "(" && out.at(-1)?.t === "q" && /^\(\s*\p{L}{2,}/u.test(rest);
      out.push({ t: note ? "other" : "math" });
      i++;
      continue;
    }
    if (ch === ":" && out.at(-1)?.t === "other") { out.push({ t: "other" }); i++; continue; }
    if (ch === "=") { out.push({ t: "eq" }); i++; continue; }
    if (OPS[ch]) { out.push({ t: "op", op: OPS[ch] }); i++; continue; }
    // Only prose and sentence delimiters can end an equation. An exponent, root, factorial
    // or attached variable is part of the expression, even if the solver cannot interpret it.
    const w = /^[^\s_\d?=+\-−–×·*:/÷()]+/u.exec(rest);
    const raw = w?.[0] ?? ch;
    const glued = /[\d_]/u.test(text[i - 1] ?? "") || /[\d_]/u.test(text[i + raw.length] ?? "");
    const leadingDecimal = /^[.,]$/u.test(raw) && /\d/u.test(text[i + raw.length] ?? "");
    const prose = (!leadingDecimal && /^[.,;…„“”"'»«]+$/u.test(raw)) || (!glued && /^[\p{L}\p{M}]{2,}[.,;!]?$/u.test(raw));
    out.push({ t: prose ? "other" : "math" });
    i += raw.length;
  }
  return out;
}

const isTerm = (t: Tok | undefined): boolean => !!t && (t.t === "num" || t.t === "blank" || t.t === "q");

/** Allow roundoff such as 0.1 + 0.2. Cap the absolute error at a trillionth and never round a nonzero value to zero. */
const sameNumber = (a: number, b: number): boolean =>
  a === b || (a !== 0 && b !== 0 && Math.abs(a - b) <= Math.min(1e-12, Number.EPSILON * 16 * Math.max(Math.abs(a), Math.abs(b))));

/** `x op y = z` with exactly one of x / y / z unknown (`null`); `null` when not solvable (division by zero, non-finite). */
function solve(x: number | null, op: Op, y: number | null, z: number | null): number | null {
  // Once integer precision is lost, the equation cannot override the author's exact text key.
  if ([x, y, z].some((n) => n !== null && Math.abs(n) > Number.MAX_SAFE_INTEGER)) return null;
  let v: number | null = null;
  if (z === null && x !== null && y !== null) v = op === "+" ? x + y : op === "-" ? x - y : op === "*" ? x * y : y === 0 ? null : x / y;
  else if (x === null && y !== null && z !== null) v = op === "+" ? z - y : op === "-" ? z + y : op === "*" ? (y === 0 ? null : z / y) : y === 0 ? null : z * y;
  else if (y === null && x !== null && z !== null) v = op === "+" ? z - x : op === "-" ? x - z : op === "*" ? (x === 0 ? null : z / x) : z === 0 ? null : x / z;
  if (y === null && op === "/" && v === 0) return null; // 0 / ? = z (z ≠ 0) has no solution
  return v !== null && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? v : null;
}

/** Classifies every `___` blank of a fill-in text (in order). */
export function classifyFillBlank(text: string): BlankKind[] {
  const toks = tokenize(text);
  const count = toks.filter((t) => t.t === "blank").length;
  const kinds: BlankKind[] = Array.from({ length: count }, () => ({ kind: "text" }));
  for (let s = 0; s + 4 < toks.length; s++) {
    const w = toks.slice(s, s + 5);
    // A: x op y = z      B: z = x op y
    const a = isTerm(w[0]) && w[1].t === "op" && isTerm(w[2]) && w[3].t === "eq" && isTerm(w[4]);
    const b = isTerm(w[0]) && w[1].t === "eq" && isTerm(w[2]) && w[3].t === "op" && isTerm(w[4]);
    if (!a && !b) continue;
    // Never use a five-token substring of a longer expression as a complete equation.
    if ((s > 0 && toks[s - 1].t !== "other") || (s + 5 < toks.length && toks[s + 5].t !== "other")) continue;
    const terms = [w[0], w[2], w[4]];
    const blanks = terms.filter((t) => t.t === "blank") as Array<{ t: "blank"; i: number }>;
    if (blanks.length !== 1) continue;
    const opTok = (a ? w[1] : w[3]) as { t: "op"; op: Op };
    const [x, y, z] = a ? [w[0], w[2], w[4]] : [w[2], w[4], w[0]];
    const val = (t: Tok): number | null => (t.t === "num" ? t.v : null);
    if (terms.some((t) => t.t === "q")) {
      kinds[blanks[0].i] = { kind: "open" };
      continue;
    }
    const v = solve(val(x), opTok.op, val(y), val(z));
    if (v !== null) kinds[blanks[0].i] = { kind: "solved", value: v };
  }
  return kinds;
}

/** A learner's entry as a number (decimal comma allowed, spaces ignored); `null` when it is not a plain number. */
function asNumber(raw: string): number | null {
  const s = raw.replace(/\s/gu, "").replace(/[.!]+$/u, "").replace("−", "-").replace(",", ".");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Learner-side verdict. A blank is `ok` when it matches the key (`textAnswerMatches`) or, on a `solved` blank, when its number
 * equals the computed value; an `open` blank with a number other than the key is `ambiguous` (the text does not determine it).
 */
export function checkFillBlank(text: string, answers: readonly string[], values: readonly string[]): FillBlankCheck {
  const kinds = classifyFillBlank(text);
  const blanks: BlankVerdict[] = answers.map((key, i) => {
    const given = values[i] ?? "";
    if (!given.trim()) return "wrong";
    if (textAnswerMatches(given, key)) return "ok";
    const kind = kinds[i] ?? { kind: "text" };
    const n = asNumber(given);
    if (kind.kind === "solved" && n !== null && sameNumber(n, kind.value)) return "ok";
    if (kind.kind === "open" && n !== null) return "ambiguous";
    return "wrong";
  });
  const state = blanks.every((b) => b === "ok") ? "correct" : blanks.includes("wrong") ? "wrong" : "ambiguous";
  return { state, blanks };
}

/** The neutral message for an `ambiguous` check: the learner's reasoning is not marked wrong, the lesson's value is shown. */
export function fillBlankAmbiguousNote(answers: readonly string[], blanks: readonly BlankVerdict[]): string {
  const keys = answers.filter((_, i) => blanks[i] === "ambiguous");
  return keys.length > 1
    ? `Jól számoltál! Ezek a helyek többféleképpen is érthetők — a lecke itt ezeket várta: ${keys.join(", ")}.`
    : `Jól számoltál! Ez a hely többféleképpen is érthető — a lecke itt ezt várta: ${keys[0] ?? ""}.`;
}

const huNumber = (v: number): string => String(Number.isInteger(v) ? v : Number(v.toPrecision(15))).replace(".", ",");

/** Generation-boundary problems (repair round): an open blank, or a key that contradicts its blank's equation. */
export function fillBlankSpecProblems(text: string, answers: readonly string[]): string[] {
  const problems: string[] = [];
  classifyFillBlank(text).forEach((kind, i) => {
    if (kind.kind === "open") {
      problems.push(`A kitöltős feladat ${i + 1}. helye nem számolható ki egyértelműen: az egyenlőség másik oldala is ismeretlen („?”). Adj meg számot az egyenlőség mindkét oldalán, vagy a „?” helyére tedd a kitöltendő helyet.`);
      return;
    }
    if (kind.kind !== "solved") return;
    const key = answers[i] ?? "";
    const n = asNumber(key);
    if (n === null || !sameNumber(n, kind.value)) {
      problems.push(`A kitöltős feladat ${i + 1}. helyének kulcsa (${key}) nem elégíti ki a hely egyenletét — a kiszámított érték ${huNumber(kind.value)}.`);
    }
  });
  return problems;
}
