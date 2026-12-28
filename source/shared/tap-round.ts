/** A koppintós kör menete (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md, 4. és 6. döntés). Tiszta függvények, felület nélkül. */
import type { TapRound, TapTask } from "./tap-lesson";

export type RoundState = {
  index: number;
  /** A mostani feladatnál már elhalványított (hibás) gombok. */
  wrong: number[];
  phase: "kerdes" | "segit" | "jo" | "mutat" | "vege";
  /** Az elsőre nem sikerült feladatok azonosítói. */
  missed: string[];
};
export const startRound = (): RoundState => ({ index: 0, wrong: [], phase: "kerdes", missed: [] });

export function answerTask(state: RoundState, task: TapTask, option: number): RoundState {
  if ((state.phase !== "kerdes" && state.phase !== "segit") || state.wrong.includes(option)) return state;
  if (option === task.correct) return { ...state, phase: "jo" };
  const wrong = [...state.wrong, option];
  // Két gombnál az első hiba után csak a jó marad: azt is a gyerek koppintsa meg.
  return { ...state, wrong, phase: wrong.length >= 2 ? "mutat" : "segit", missed: state.missed.includes(task.id) ? state.missed : [...state.missed, task.id] };
}

export function nextTask(state: RoundState, round: TapRound): RoundState {
  if (state.phase !== "jo" && state.phase !== "mutat") return state;
  return state.index + 1 >= round.tasks.length ? { ...state, wrong: [], phase: "vege" } : { ...state, index: state.index + 1, wrong: [], phase: "kerdes" };
}

/** A válaszok kirakási sorrendje: a jó válasz ne álljon mindig ugyanott. A `random` a teszthez adható meg. */
export function shuffledOptions(count: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  return order;
}

export type RoundResult = { roundId: string; missed: string[] };
const missedTopics = (round: TapRound, missed: readonly string[]) => [...new Set(round.tasks.filter((t) => missed.includes(t.id)).map((t) => t.topic))];
const joined = (list: readonly string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} és ${list[list.length - 1]}`);

/** Egy mondat a szülőnek. */
export function parentSentence(round: TapRound, missed: readonly string[]): string {
  const topics = missedTopics(round, missed), first = round.tasks.length - missed.length;
  if (!missed.length) return `„${round.title}”: mind a ${round.tasks.length} feladat elsőre sikerült.`;
  return `„${round.title}”: ${round.tasks.length} feladatból ${first} sikerült elsőre. Ezt érdemes még gyakorolni: ${joined(topics.slice(0, 3))}.`;
}

/** Az eredménylevél szövege; az első százalék kerül a gyerek naplójába (server/lib/material-result.ts, percentOf). */
export function resultText(rounds: readonly TapRound[], results: readonly RoundResult[]): string {
  const done = results.flatMap((r) => { const round = rounds.find((x) => x.id === r.roundId); return round ? [{ round, missed: r.missed }] : []; });
  const all = done.reduce((n, d) => n + d.round.tasks.length, 0), bad = done.reduce((n, d) => n + d.missed.length, 0);
  return [`Elsőre sikerült: ${all ? Math.round(((all - bad) / all) * 100) : 0}% (${all} feladatból ${all - bad})`, `Kész körök: ${done.length} a ${rounds.length} közül`, "", ...done.map((d) => parentSentence(d.round, d.missed))].join("\n");
}
