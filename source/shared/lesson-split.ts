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
const BREAK_RE = new RegExp(`(?:bont|oszd|oszt)[${L}]*\\s+(?:fel\\s+)?(?:leckékre|tananyagokra)|(?:leckékre|tananyagokra)\\s+(?:bont|oszt)`, "i");
const ONLY_ONE_RE = new RegExp(`csak\\s+egy\\s+${LESSON_NOUN}`, "i");
const CONDITIONAL_RE = /^(?:amennyiben|ha)\s/i;

const sentencesOf = (text: string) => text.replace(/([.!?])\s+/g, "$1\n").split(/\n+/).map(s => s.trim()).filter(Boolean);
const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase("hu-HU") + s.slice(1);
const cleanTopic = (s: string) => s.trim().replace(/[.!?;:,]+$/, "").trim();
function listOf(text: string): string[] {
  return text.split(/\s*[,;]\s*|\s+és\s+|\s+valamint\s+/i).map(cleanTopic).filter(t => t.length > 0 && t.length <= 160);
}
/** Topics of the trigger sentence: a parenthesized list, else the list after its colon. */
function topicsOf(sentence: string): string[] {
  for (const m of sentence.matchAll(/\(([^()]+)\)/g)) { const list = listOf(m[1]); if (list.length >= 2) return list; }
  const colon = sentence.lastIndexOf(":");
  if (colon >= 0) { const list = listOf(sentence.slice(colon + 1)); if (list.length >= 2) return list; }
  return [];
}
const isCountSentence = (s: string) => COUNT_RE.test(s) || BREAK_RE.test(s) || ONLY_ONE_RE.test(s) || SEPARATE_ONE_RE.test(s);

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
    if (broken) { topics = topicsOf(broken); count = topics.length; reason = broken; }
  }
  if (count < 2) return null;
  const capped = count > MAX_SPLIT_LESSONS;
  const n = Math.min(count, MAX_SPLIT_LESSONS);
  const generic = topics.length < 2;
  const chosen = generic ? [] : topics.slice(0, n);
  const base = sentences.filter(s => !isCountSentence(s)).join(" ");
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
