/**
 * PONTOZO-SZOREND-MERES (spec docs/specs/2026-12-06-pontozo-szorend.md): offline, 0 USD measurement of the open-answer scorer's
 * word-order and inflection sensitivity on the LIVE task banks (a read-only JSON export of the published lessons' tasks).
 *
 * Deterministic variants of each task's own sample answer:
 *  - F1 (requiredPhrases): the words of one phrase occurrence reversed in place (positive = Hungarian lesson; in a foreign-language
 *    lesson the reversed English/French phrase is a WRONG answer, so it is reported as a negative that must stay < 1).
 *  - N1 (requiredPhrases, negative): the last words of two phrase occurrences swapped between groups (a swapped pairing).
 *  - N2 (requiredPhrases, negative): the last word of one phrase occurrence deleted (a missing keyword).
 *  - F2 (required, positive): a short (< 5 letters) rubric word ending in a/e written with Hungarian final-vowel lengthening and the
 *    accusative suffix (Gíza → Gízát) in an accented answer.
 *  - F3 (typedAnswers unit, positive): the unit word after the value inflected (360 nap → 360 napot); negatives: the same with a
 *    wrong value (N3a) and the unit glued into another word (N3b: nap → napszak).
 *  - S0: the sample itself (must get full score on its own rubric).
 *
 * Usage: npx tsx scripts/measure/pontozo-szorend-meres.mts --in <live-tasks.json> --out <result.json>
 * The input is `[{ lesson_id, html_file_id, title, tasks: OpenTask[] }]` (psql `json_agg`, read-only transaction).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { evaluateOpenAnswer, normalizeAnswerV2 } from "../../shared/lesson-experience-score";
import type { OpenTask } from "../../shared/lesson-experience";

type Lesson = { lesson_id: string; html_file_id: string | null; title: string; tasks: OpenTask[] | null };
type Row = { family: string; polarity: "pos" | "neg"; lang: "hu" | "foreign"; lesson: string; task: string; answer: string; score: number; reason: string };

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const input = arg("--in"), output = arg("--out");
if (!input || !output) throw new Error("usage: --in <live-tasks.json> --out <result.json>");
const lessons = JSON.parse(readFileSync(input, "utf8")) as Lesson[];

const FOREIGN_TITLE = /angol|english|francia|fran[cç]ais|német|deutsch|german|spanyol|olasz|latin|orosz|grammar/i;
const FOREIGN_Q = /angolul|franciául|németül|spanyolul|olaszul|angol|english|francia|német/i;
/** A foreign function word in the phrase marks a foreign-language phrase even in a Hungarian-titled lesson. */
const FOREIGN_WORD = new Set(["the", "are", "am", "was", "were", "there", "he", "she", "it", "we", "they", "you", "i", "my", "your", "his", "her", "do", "does", "did", "can", "have", "has", "got", "to", "of", "in", "on", "at", "with", "some", "any", "how", "many", "much", "an", "this", "that", "will", "and", "le", "la", "les", "un", "une", "des", "du", "il", "elle", "est", "der", "die", "das", "ein", "eine", "ist", "und"]);
/** The question asks for an order / sequence: the phrase order is the answer itself. */
const ORDER_Q = /sorrend|sorba|szórend|egymás után|egymásután/i;

/** Raw tokens with their source spans; each must normalise to exactly the v2 token at the same index. */
const RAW_TOKEN = /\d+(?:[.,]\d+)?(?:\/\d+)?|\p{L}+|[+\-−–·×*÷:]/gu;
function rawTokens(text: string): { text: string; start: number; end: number }[] {
  return [...text.matchAll(RAW_TOKEN)].map((m) => ({ text: m[0], start: m.index!, end: m.index! + m[0].length }));
}
function aligned(text: string): { raw: ReturnType<typeof rawTokens>; norm: string[] } | null {
  const raw = rawTokens(text), norm = normalizeAnswerV2(text).split(/\s+/).filter(Boolean);
  if (raw.length !== norm.length) return null;
  for (let i = 0; i < raw.length; i++) if (normalizeAnswerV2(raw[i].text) !== norm[i]) return null;
  return { raw, norm };
}
const isOp = (t: string) => /^[+\-·:]$/.test(t);
/** First contiguous occurrence (token index range) of one alternative of the group in the sample, with ≥ 2 word tokens. */
function occurrence(norm: string[], group: readonly string[]): { start: number; len: number } | null {
  for (const alt of group) {
    const need = normalizeAnswerV2(alt).split(/\s+/).filter(Boolean);
    if (need.filter((t) => !isOp(t)).length < 2) continue;
    for (let i = 0; i + need.length <= norm.length; i++) if (need.every((w, k) => norm[i + k] === w)) return { start: i, len: need.length };
  }
  return null;
}
/** Rebuild the text with the raw token at each index replaced (undefined = keep, "" = delete). */
function rebuild(text: string, raw: ReturnType<typeof rawTokens>, repl: Map<number, string>): string {
  let out = "", at = 0;
  raw.forEach((t, i) => { out += text.slice(at, t.start) + (repl.has(i) ? repl.get(i)! : t.text); at = t.end; });
  return (out + text.slice(at)).replace(/\s{2,}/g, " ");
}

const BACK = /[aáoóuú]/, FRONT_ROUND = /[öőüű]/;
/** Hungarian accusative of a unit word / name: final a/e lengthens (óra → órát), else a linking vowel by vowel harmony. */
function accusative(word: string): string {
  const last = word.slice(-1);
  if (last === "a") return word.slice(0, -1) + "át";
  if (last === "e") return word.slice(0, -1) + "ét";
  if (/[aáeéiíoóöőuúüű]$/.test(word)) return word + "t";
  const vowels = word.match(/[aáeéiíoóöőuúüű]/g) ?? [];
  const lastVowel = vowels[vowels.length - 1] ?? "e";
  return word + (BACK.test(word) ? "ot" : FRONT_ROUND.test(lastVowel) ? "öt" : "et");
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const rows: Row[] = [];
const counts = { lessons: lessons.length, tasks: 0, phraseTasks: 0, unaligned: 0 };
for (const lesson of lessons) {
  for (const task of lesson.tasks ?? []) {
    counts.tasks++;
    const lang: Row["lang"] = FOREIGN_TITLE.test(lesson.title) || FOREIGN_Q.test(task.q) ? "foreign" : "hu";
    const push = (family: string, polarity: Row["polarity"], answer: string) => {
      const s = evaluateOpenAnswer(answer, task);
      rows.push({ family, polarity, lang, lesson: lesson.html_file_id ?? lesson.lesson_id, task: task.id, answer, score: s.score, reason: s.reason });
    };
    const sample = (task.sample ?? "").normalize("NFC");
    push("S0", "pos", sample);
    const sampleOk = evaluateOpenAnswer(sample, task).score === 1;
    if (!sampleOk) continue;

    if (task.requiredPhrases?.length) {
      counts.phraseTasks++;
      const al = aligned(sample);
      if (!al) { counts.unaligned++; continue; }
      const occ = task.requiredPhrases.map((g) => occurrence(al.norm, g));
      occ.forEach((o, gi) => {
        if (!o) return;
        const idx = Array.from({ length: o.len }, (_, k) => o.start + k);
        const words = idx.map((i) => al.raw[i].text);
        const reversed = [...words].reverse();
        if (reversed.join(" ") === words.join(" ")) return;
        // F1: positive in a Hungarian lesson (free word order), negative in a foreign-language lesson (word order is the grammar).
        // F1k: the phrase holds a bound token (number, operator, single letter, negation) — reversing it can change the meaning
        // („A pontból B pontba”, „jel + jel + rag”), so it is reported apart and must not get more lenient.
        const bound = idx.some((i) => /\d/.test(al.norm[i]) || isOp(al.norm[i]) || al.norm[i].length === 1 || ["nem", "ne", "sem", "not"].includes(al.norm[i]));
        const phraseLang = lang === "foreign" || (words.some((w) => FOREIGN_WORD.has(w.toLowerCase())) && !words.some((w) => /[áéíóöőúüű]/i.test(w))) ? "foreign" : "hu";
        const family = ORDER_Q.test(task.q) ? "F1s" : bound ? "F1k" : "F1";
        push(`${family}#${gi}`, phraseLang === "hu" && family === "F1" ? "pos" : "neg", rebuild(sample, al.raw, new Map(idx.map((i, k) => [i, reversed[k]]))));
        // N2: missing keyword (the phrase's last word deleted).
        push(`N2#${gi}`, "neg", rebuild(sample, al.raw, new Map([[o.start + o.len - 1, ""]])));
      });
      // N1: swapped pairing — the last words of two non-overlapping occurrences exchanged.
      for (let a = 0; a < occ.length; a++) for (let b = a + 1; b < occ.length; b++) {
        const oa = occ[a], ob = occ[b];
        if (!oa || !ob || oa.start + oa.len > ob.start && ob.start + ob.len > oa.start) continue;
        const ia = oa.start + oa.len - 1, ib = ob.start + ob.len - 1;
        if (al.norm[ia] === al.norm[ib]) continue;
        push(`N1#${a}-${b}`, "neg", rebuild(sample, al.raw, new Map([[ia, al.raw[ib].text], [ib, al.raw[ia].text]])));
      }
    }

    // F2: short rubric word with final-vowel lengthening + accusative, only in an accented answer.
    if (/[áéíóöőúüű]/i.test(sample)) {
      const seen = new Set<string>();
      for (const group of task.required ?? []) for (const alt of group) {
        const w = alt.trim();
        // The measured finding is an inflected proper noun (Gíza → Gízához): capitalised rubric words only.
        if (/\s/.test(w) || w.length !== 4 || !/[ae]$/i.test(w) || !/^\p{Lu}/u.test(w) || seen.has(w.toLowerCase())) continue;
        const re = new RegExp(`(^|[^\\p{L}])(${escapeRe(w)})(?![\\p{L}])`, "iu");
        if (!re.test(sample)) continue;
        seen.add(w.toLowerCase());
        push("F2", "pos", sample.replace(re, (_m, pre: string, word: string) => pre + accusative(word)));
      }
    }

    // F3: inflected unit word after the value (and its negatives).
    for (const typed of task.typedAnswers ?? []) {
      const unit = typed.unit?.trim();
      if (!unit || !/^[\p{L} ]+$/u.test(unit) || !/[aáeéiíoóöőuúüű]/i.test(unit)) continue;
      const value = String(typed.value).split(/[.,]/).map(escapeRe).join("[.,]");
      const re = new RegExp(`(^|[^\\d.,])(${value})(\\s+)(${escapeRe(unit)})(?![\\p{L}\\d])`, "iu");
      const m = sample.match(re);
      if (!m) continue;
      push("F3", "pos", sample.replace(re, (_x, pre: string, v: string, sp: string, u: string) => pre + v + sp + accusative(u)));
      const wrong = String(Number(typed.value) + 1);
      if (Number.isFinite(Number(typed.value))) push("N3a", "neg", sample.replace(re, (_x, pre: string, _v: string, sp: string, u: string) => pre + wrong + sp + accusative(u)));
      push("N3b", "neg", sample.replace(re, (_x, pre: string, v: string, sp: string, u: string) => pre + v + sp + u + "szak"));
    }
  }
}

// Summary per family / language: positives below full score, negatives reaching full score.
const summary: Record<string, { n: number; tasks: number; posPartial?: number; posPartialTasks?: number; negFull?: number; negFullTasks?: number }> = {};
const key = (r: Row) => `${r.family.replace(/#.*/, "")}:${r.lang}:${r.polarity}`;
for (const r of rows) {
  const k = key(r);
  const s = summary[k] ??= { n: 0, tasks: 0 };
  s.n++;
}
for (const k of Object.keys(summary)) {
  const rs = rows.filter((r) => key(r) === k);
  summary[k].tasks = new Set(rs.map((r) => r.task)).size;
  if (k.endsWith(":pos")) {
    const bad = rs.filter((r) => r.score < 1);
    summary[k].posPartial = bad.length; summary[k].posPartialTasks = new Set(bad.map((r) => r.task)).size;
  } else {
    const bad = rs.filter((r) => r.score === 1);
    summary[k].negFull = bad.length; summary[k].negFullTasks = new Set(bad.map((r) => r.task)).size;
  }
}
const interesting = rows.filter((r) => (r.polarity === "pos" && r.score < 1) || (r.polarity === "neg" && r.score === 1));
writeFileSync(output, JSON.stringify({ counts, summary, rows }, null, 1));
process.stdout.write(JSON.stringify({ counts, summary, interesting: interesting.length }, null, 1) + "\n");
