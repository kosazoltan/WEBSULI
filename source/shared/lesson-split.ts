import { RUN_COST_BASELINE } from "./run-budget";

/**
 * GYARTAS-TOBB-LECKE (docs/specs/2026-12-02-gyartas-tobb-lecke.md; owner decision 2026-12-02): "if the request asks for several
 * lessons, separate productions start — but first I approve the split on the card". Deterministic, 0 USD detection of a multi-lesson
 * request (like the GYARTAS-KEZDO-KERES brief): only a LESSON noun counts ("két tananyagot", "három külön leckét", "két leckére",
 * repeated "külön leckét …") — "két mese" (two source works) does not. The proposal gives each lesson a title (its topic) and its own
 * sub-request; production starts only on the owner's click. No lookbehind (older Safari).
 */
export const MAX_SPLIT_LESSONS = 4;
const REQUEST_MAX = 4000;
export type LessonSplitItem = { title: string; instructions: string };
export type LessonSplitProposal = {
  items: LessonSplitItem[];
  /** The request is conditional ("Amennyiben…/Ha…") — the owner decides from the source. */
  conditional: boolean;
  /** No topic list matched the count: generic titles, the sub-request points at the source's order. */
  generic: boolean;
  /** More lessons were asked than MAX_SPLIT_LESSONS. */
  capped: boolean;
  /** The sentence that triggered the split. */
  reason: string;
};

const L = "a-záéíóöőúüű";
const NUMBERS: Record<string, number> = { "két": 2, "kettő": 2, "három": 3, "négy": 4, "öt": 5, "hat": 6 };
const LESSON_NOUN = `(?:tananyag|lecké|lecke|tanegység)[${L}]*`;
const COUNT_RE = new RegExp(`(?:^|[^${L}0-9])(két|kettő|három|négy|öt|hat|[2-6])\\s+(?:(?:külön|különálló|önálló|különböző)\\s+)?${LESSON_NOUN}`, "i");
const SEPARATE_RE = new RegExp(`külön\\s+${LESSON_NOUN}`, "gi");
const SEPARATE_ONE_RE = new RegExp(`külön\\s+${LESSON_NOUN}`, "i");
const SEPARATE_TOPIC_RE = new RegExp(`külön\\s+${LESSON_NOUN}\\s+([^,.;!?]+?)(?:\\s+és\\s+|[,.;!?]|$)`, "gi");
const BREAK_RE = new RegExp(`(?:bont|oszd|oszt)[${L}]*\\s+(?:fel\\s+)?(?:\\S+\\s+)?(?:leckékre|tananyagokra)|(?:leckékre|tananyagokra)\\s+(?:bont|oszt)`, "i");
const ONLY_ONE_RE = new RegExp(`csak\\s+egy\\s+${LESSON_NOUN}`, "i");
const CONDITIONAL_RE = /^(?:amennyiben|ha)\s/i;

const sentencesOf = (text: string) => text.replace(/([.!?])\s+/g, "$1\n").split(/\n+/).map(s => s.trim()).filter(Boolean);
const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase("hu-HU") + s.slice(1);
const cleanTopic = (s: string) => s.trim().replace(/[.!?;:,]+$/, "").trim();
function listOf(text: string): string[] {
  return text.split(/\s*[,;]\s*|\s+és\s+|\s+valamint\s+/i).map(cleanTopic).filter(t => t.length > 0 && t.length <= 160);
}
/** Topics of the trigger sentence: a parenthesized list, else the list after its colon. */
// Review #832: a parenthesized list of requirements ("rövid, érthető") is style, not a topic list.
const STYLE_ITEM_RE = /^(?:(?:nagyon|elég|kicsit|legyen|legyenek)\s+)?(?:rövid|hosszú|hosszabb|rövidebb|érthető|egyszerű|játékos|vidám|szemléletes|részletes|tömör|színes|közérthető|gyerekbarát|kreatív|szórakoztató|világos|ábrás|képes|izgalmas|tárgyilagos|szakszerű)[a-záéíóöőúüű]*$/i;
const isStyleList = (list: string[]) => list.some(t => STYLE_ITEM_RE.test(t));
function topicsOf(sentence: string): string[] {
  for (const m of sentence.matchAll(/\(([^()]+)\)/g)) { const list = listOf(m[1]); if (list.length >= 2 && !isStyleList(list)) return list; }
  const colon = sentence.lastIndexOf(":");
  if (colon >= 0) { const list = listOf(sentence.slice(colon + 1)); if (list.length >= 2 && !isStyleList(list)) return list; }
  return [];
}
const isCountSentence = (s: string) => COUNT_RE.test(s) || BREAK_RE.test(s) || ONLY_ONE_RE.test(s) || SEPARATE_ONE_RE.test(s);
const COUNT_PHRASE_RE = new RegExp(`(^|[^${L}0-9])(?:két|kettő|három|négy|öt|hat|[2-6])\\s+(?:(?:külön|különálló|önálló|különböző)\\s+)?${LESSON_NOUN}`, "gi");
const SEPARATE_PHRASE_RE = new RegExp(`(?:egy\\s+)?külön\\s+${LESSON_NOUN}(?:\\s+[^,.;!?]+?(?=\\s+és\\s+|[,.;!?]|$))?`, "gi");
const BREAK_PHRASE_RE = new RegExp(`(?:bont|oszd|oszt)[${L}]*\\s+(?:fel\\s+)?(?:\\S+\\s+)?(?:leckékre|tananyagokra)|(?:leckékre|tananyagokra)\\s+(?:bont|oszt)[${L}]*`, "gi");
/**
 * Review #832: of a count sentence only the split itself goes (the count + lesson noun, the topic list, the break verb) — the shared
 * requirements in the same sentence (grade, length, style) stay in every part. A remainder of at most one word (the bare verb) is dropped.
 */
function commonPartOf(sentence: string): string {
  let s = sentence.replace(/\(([^()]+)\)/g, (m, inner: string) => (listOf(inner).length >= 2 && !isStyleList(listOf(inner)) ? " " : m));
  const colon = s.lastIndexOf(":");
  if (colon >= 0 && listOf(s.slice(colon + 1)).length >= 2 && !isStyleList(listOf(s.slice(colon + 1)))) s = s.slice(0, colon);
  s = s.replace(COUNT_PHRASE_RE, "$1 ").replace(SEPARATE_PHRASE_RE, " ").replace(BREAK_PHRASE_RE, " ");
  s = s.replace(/\s+és\s*(?=[,.;!?]|$)/gi, " ").replace(/\s+/g, " ").replace(/\s+([,.;!?:])/g, "$1").replace(/([,;:])(?:\s*[,;:])+/g, "$1")
    .replace(/^[\s,;:]+/, "").replace(/[\s,;:]+([.!?]?)$/, "$1").trim();
  const words = s.replace(/[.,;:!?]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length <= 1) return "";
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** The split proposal of an owner request, or null when it asks for one lesson. */
export function lessonSplitOf(text: string | undefined): LessonSplitProposal | null {
  const source = (text ?? "").trim();
  if (!source) return null;
  const sentences = sentencesOf(source);
  let count = 0; let topics: string[] = []; let reason = "";
  const counted = sentences.find(s => COUNT_RE.test(s));
  const separate = source.match(SEPARATE_RE)?.length ?? 0;
  if (counted) {
    const word = COUNT_RE.exec(counted)![1].toLocaleLowerCase("hu-HU");
    count = NUMBERS[word] ?? Number(word);
    topics = topicsOf(counted);
    if (topics.length !== count) topics = topicsOf(source).length === count ? topicsOf(source) : [];
    reason = counted;
  } else if (separate >= 2) {
    count = separate;
    topics = [...source.matchAll(SEPARATE_TOPIC_RE)].map(m => cleanTopic(m[1])).filter(Boolean);
    if (topics.length !== count) topics = [];
    reason = sentences.find(s => SEPARATE_ONE_RE.test(s)) ?? "";
  } else {
    const broken = sentences.find(s => BREAK_RE.test(s));
    // Review #832: a break request without topics or a count ("leckékre bontva") still goes to the owner's card — 2 generic parts.
    if (broken) { topics = topicsOf(broken); count = topics.length >= 2 ? topics.length : 2; reason = broken; }
  }
  if (count < 2) return null;
  const capped = count > MAX_SPLIT_LESSONS;
  const n = Math.min(count, MAX_SPLIT_LESSONS);
  const generic = topics.length < 2;
  const chosen = generic ? [] : topics.slice(0, n);
  // A conditional ("Amennyiben két fő téma van…") or "csak egy lecke" sentence is the split decision itself — it goes whole; a plain
  // count sentence keeps its shared requirements (review #832).
  const base = sentences.map(s => (!isCountSentence(s) ? s : CONDITIONAL_RE.test(s) || ONLY_ONE_RE.test(s) ? "" : commonPartOf(s))).filter(Boolean).join(" ");
  const items: LessonSplitItem[] = Array.from({ length: n }, (_, i) => {
    const suffix = generic
      ? `EZ A LECKE (${i + 1}/${n}): a forrás ${n} fő témája közül a ${i + 1}. témát dolgozd fel (a forrás sorrendjében); a többi téma külön leckében készül — azt itt ne tanítsd.`
      : `EZ A LECKE (${i + 1}/${n}): kizárólag ezt a témát dolgozd fel: ${chosen[i]}. A forrás többi témája (${chosen.filter((_, j) => j !== i).join("; ")}) külön leckében készül — azt itt ne tanítsd.`;
    const room = REQUEST_MAX - suffix.length - 2;
    const head = base.length > room ? base.slice(0, Math.max(0, room)) : base;
    return { title: generic ? `${i + 1}. lecke` : capitalize(chosen[i]), instructions: head ? `${head}\n\n${suffix}` : suffix };
  });
  return { items, conditional: CONDITIONAL_RE.test(reason), generic, capped, reason };
}

/**
 * The start button's decision (owner decision 2026-12-02): a multi-lesson request ONLY shows the proposal — no production starts
 * until the owner approves / rejects on the card; any other request starts the single production at once.
 */
export function planProductionStart(instructions: string | undefined, start: { single: () => void; propose: (proposal: LessonSplitProposal) => void }): void {
  const proposal = lessonSplitOf(instructions);
  if (proposal) start.propose(proposal);
  else start.single();
}

/** Cost estimate of a split: N × one lesson (measured live baseline, `RUN_COST_BASELINE`). */
export function splitCostEstimate(n: number): { meanUsd: number; p95Usd: number } {
  const round2 = (x: number) => Math.round(x * 100) / 100;
  return { meanUsd: round2(n * RUN_COST_BASELINE.meanUsd), p95Usd: round2(n * RUN_COST_BASELINE.p95Usd) };
}

/* ------------------------------------------------------------------------------------------------------------------------------
 * Review #832 (P1): the approved per-lesson scope as STRUCTURED data. The split writes one machine-readable "EZ A LECKE (i/n)" line
 * into each sub-request (above); `lessonScopeOf` reads it back, so the scope travels with the request through resume / remake (the
 * run output keeps `ownerInstruction`). The source station builds the knowledge map of this topic only — the plan and the coverage
 * gate are measured on that map, so a part is never failed for, or "repaired" towards, another part's topic.
 * ---------------------------------------------------------------------------------------------------------------------------- */
export type LessonScope = { index: number; total: number; topic: string | undefined; others: string[] };
const SCOPE_TOPIC_RE = /EZ A LECKE \((\d+)\/(\d+)\): kizárólag ezt a témát dolgozd fel: (.+?)\. A forrás többi témája \((.+?)\) külön leckében készül/;
const SCOPE_GENERIC_RE = /EZ A LECKE \((\d+)\/(\d+)\): a forrás \d+ fő témája közül a \d+\. témát dolgozd fel/;
export function lessonScopeOf(instruction: string | undefined): LessonScope | undefined {
  if (!instruction) return undefined;
  const t = SCOPE_TOPIC_RE.exec(instruction);
  if (t) return { index: Number(t[1]), total: Number(t[2]), topic: t[3].trim(), others: t[4].split(/;\s*/).map((x) => x.trim()).filter(Boolean) };
  const g = SCOPE_GENERIC_RE.exec(instruction);
  return g ? { index: Number(g[1]), total: Number(g[2]), topic: undefined, others: [] } : undefined;
}
/** Station 1 lines of a scoped part — replaces "every teachable concept of the source". */
export function lessonScopeSourceLines(scope: LessonScope): string[] {
  return scope.topic
    ? [`HATÓKÖR (jóváhagyott bontás, ${scope.index}/${scope.total}. lecke): a tudásbankba CSAK a(z) „${scope.topic}” téma tanítandó fogalmai kerüljenek (az átirat a teljes forrás marad).`,
       `A forrás többi témájának (${scope.others.map((o) => `„${o}”`).join(", ")}) fogalmai NEM kerülhetnek ebbe a tudásbankba — azok külön leckében készülnek.`]
    : [`HATÓKÖR (jóváhagyott bontás, ${scope.index}/${scope.total}. lecke): a tudásbankba CSAK a forrás ${scope.index}. fő témájának (a forrás sorrendjében) tanítandó fogalmai kerüljenek; a többi fő téma külön leckében készül.`];
}
const norm = (x: string) => x.toLocaleLowerCase("hu-HU").replace(/[^a-záéíóöőúüű0-9]+/g, " ").trim();
/** Deterministic guard of station 1: a concept named exactly like another part's topic belongs to that part. */
export function lessonScopeConceptProblem(concept: { id: string; term: string }, scope: LessonScope | undefined): string | undefined {
  if (!scope?.topic) return undefined;
  // Review #832: beyond the exact label, a term that CONTAINS another part's topic (whole words) without naming its own topic belongs there.
  const term = ` ${norm(concept.term)} `;
  const own = ` ${norm(scope.topic)} `;
  const other = scope.others.find((o) => norm(o) === norm(concept.term) || (norm(o).length >= 4 && term.includes(` ${norm(o)} `) && (!term.includes(own) || norm(o).includes(norm(scope.topic!)))));
  return other ? `${concept.id}: a(z) „${other}” téma külön leckében készül — ennek a leckének a tudásbankjában (${scope.topic}) nem szerepelhet.` : undefined;
}

/* Review #832 (P2): the started split runs on the form — each keeps its own full sub-request (≤ 4000 chars, the form field is ≤ 2000),
   the list survives a reload, and the form stays attached until every part is done. */
export type SplitRun = { runId: string; title: string; instructions: string; done: boolean };
export function splitRunsToStorage(runs: SplitRun[]): string { return JSON.stringify(runs); }
export function splitRunsFromStorage(raw: string | null | undefined): SplitRun[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const ok = v.every((r) => r && typeof r === "object" && typeof r.runId === "string" && typeof r.title === "string" && typeof r.instructions === "string" && typeof r.done === "boolean");
    return ok ? (v as SplitRun[]) : [];
  } catch { return []; }
}
/** The request a remake of `runId` sends: the split part's own sub-request, else the form's request. */
export function remakeRequestOf(runs: SplitRun[], runId: string | null, formRequest: string): string | undefined {
  const own = runs.find((r) => r.runId === runId)?.instructions;
  if (own) return own;
  return formRequest.trim() || undefined;
}
/** A split part finished: mark it, follow the next unfinished part; `allDone` = the form may reset / hand over (onCreated). */
export function splitRunAfterDone(runs: SplitRun[], runId: string): { runs: SplitRun[]; next: string | undefined; allDone: boolean } {
  if (runs.length < 2) return { runs, next: undefined, allDone: true };
  const marked = runs.map((r) => (r.runId === runId ? { ...r, done: true } : r));
  const next = marked.find((r) => !r.done)?.runId;
  return { runs: marked, next, allDone: next === undefined };
}
