/**
 * Spec docs/specs/2026-11-20-tgm-valtozatossag-abrak.md (14. szakasz; alap: TGM-terv S6c): ábrafajta-terv. Tantárgyi ajánlás az
 * ábrakészítőnek (csak a promptban hirdetett fajtákból) és a fajta-arány jelzése (nem kapu). Tiszta modul.
 */
import type { CatalogSubject } from "./catalog-taxonomy";
import { subjectKeyOf } from "./subject-key";

export const SUBJECT_KIND_HINTS: Record<CatalogSubject, readonly string[]> = {
  matematika: ["fraction", "numberLine", "labeledShape", "barChart", "venn"],
  "magyar-nyelvtan": ["sentenceParts", "wordBuilder", "venn"],
  "magyar-irodalom": ["timeline", "decisionStory", "illustration"],
  tortenelem: ["timeline", "map", "process"],
  "tarsadalmi-ismeretek": ["process", "venn", "barChart"],
  kornyezetismeret: ["cycle", "illustration", "map"],
  termeszetismeret: ["cycle", "labeledShape", "illustration"],
  biologia: ["labeledShape", "cycle", "illustration"],
  kemia: ["process", "barChart", "labeledShape"],
  fizika: ["process", "barChart", "numberLine", "scene3d"],
  foldrajz: ["map", "cycle", "barChart"],
  angol: ["wordBuilder", "sentenceParts", "timeline"],
  nemet: ["wordBuilder", "sentenceParts", "timeline"],
  francia: ["wordBuilder", "sentenceParts", "timeline"],
  informatika: ["process", "decisionStory", "venn"],
  "enek-zene": ["timeline", "barChart", "illustration"],
  "hit-es-erkolcstan": ["decisionStory", "timeline", "venn"],
  "vizualis-kultura": ["illustration", "labeledShape", "scene3d"],
  technika: ["process", "scene3d", "labeledShape"],
};

/**
 * A paraméterleírásokban LEÍRT ábrafajták: a fajta neve önállóan áll, utána „ — ” vagy „ params:” (pl. „cycle — …”, „decisionStory
 * params: …”). Az ábrakészítőnek ténylegesen elküldött leírásokból kell hívni (1. vak kör L2).
 */
export function describedKinds(contract: string, kinds: readonly string[]): string[] {
  return kinds.filter((kind) => new RegExp(`(?<![\\p{L}\\p{N}_])${kind}(?: — | params:)`, "u").test(contract));
}

/**
 * Az ábrakészítő promptjának tantárgyi sora. Csak olyan fajtát ajánl, amelynek paraméter-alakja a kapott szerződésben le van írva (a
 * leíratlan fajtát a modell nem tudná helyesen kitölteni); ismeretlen tantárgynál vagy ajánlható fajta nélkül nincs sor (1. vak kör L1:
 * egyetlen ajánlható fajta is ajánlás).
 */
export function subjectKindHintLine(subject: string, contract: string): string {
  const key = subjectKeyOf(subject);
  if (!key) return "";
  const kinds = describedKinds(contract, SUBJECT_KIND_HINTS[key]);
  if (!kinds.length) return "";
  return `TANTÁRGYI ÁBRA-AJÁNLÁS (${key}): ebben a tantárgyban ezek a fajták mutatják meg legjobban a tartalmat — ${kinds.join(", ")}. Ahol illik, ezekből válassz; ha a leckében legalább öt saját (nem forrásból átvett) ábra van, egy fajta lehetőleg ne tegye ki többet az ábrák 40%-ánál (kevesebb ábránál ez nem cél).`;
}

type LessonLike = { sections: ReadonlyArray<{ blocks: ReadonlyArray<{ kind: string; animKind?: unknown; sourceVisualId?: unknown }> }> };

/**
 * A lecke NEM forráshoz kötött ábráinak fajtánkénti darabszáma (a forráshoz kötött ábra fajtáját a forrás adja). Forráshoz kötött
 * csak az az ábra, amelynek `sourceVisualId`-ja a futás leltárában LÉTEZIK (review #540: a leltárban nem létező, formailag érvényes
 * azonosító saját ábrának számít).
 */
export function visualKindCounts(lesson: LessonLike, sourceIds: ReadonlySet<string> = new Set()): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const section of lesson.sections) for (const b of section.blocks) {
    if (b.kind !== "animate" || typeof b.animKind !== "string" || (typeof b.sourceVisualId === "string" && sourceIds.has(b.sourceVisualId))) continue;
    counts[b.animKind] = (counts[b.animKind] ?? 0) + 1;
  }
  return counts;
}

/** Jelzés (nem kapu): egy fajta a nem forráshoz kötött ábrák több mint 40%-a, legalább 5 ábránál. */
export function kindShareProblems(lesson: LessonLike, sourceIds: ReadonlySet<string> = new Set()): string[] {
  const counts = visualKindCounts(lesson, sourceIds);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total < 5) return [];
  return Object.entries(counts)
    .filter(([, n]) => n / total > 0.4)
    .map(([kind, n]) => `A lecke ${total} ábrájából ${n} „${kind}” fajtájú (${Math.round((n / total) * 100)}%) — a változatosság célja legfeljebb 40%.`);
}

/**
 * A fajta-arány minőségi jelzése a megadott (végleges) leckére: a korábbi `visual_kind_share` bejegyzéseket lecseréli vagy törli, a
 * többit megtartja (1. vak kör L6 — a jelzés a publikált leckére szóljon, a lektori csere és a folytatás után is).
 */
export function withKindShareNotes<N extends { reason?: unknown }>(notes: readonly N[], lesson: LessonLike, sourceIds: ReadonlySet<string> = new Set()): Array<N | { reason: "visual_kind_share"; note: string; round: number }> {
  const others = notes.filter((n) => n?.reason !== "visual_kind_share");
  return [...others, ...kindShareProblems(lesson, sourceIds).map((note) => ({ reason: "visual_kind_share" as const, note, round: 0 }))];
}

/**
 * P-030-FAJTA-EGYHANGU (docs/specs/2026-11-30-p030-fajta-egyhangu.md): determinisztikus ábrafajta-terv. A 40%-os cél eddig csak egy
 * promptmondat és utólagos jelzés volt — a nyelvtani S10-leckén 12/12 wordBuilder lett. A terv fejezetenként fajtát + tartalékot ad,
 * egy fajta legfeljebb ⌊0,4·n⌋ fejezetet kap; a túlreprezentált kész ábrákra `kindRebalanceTargets` ad célzott cserét.
 */
export const MIN_KIND_SHARE_FIGURES = 5;
export const MAX_KIND_SHARE = 0.4;
/** Tantárgytól független tartalék fajták (a tantárgyi ajánlás után, gyengébb alap-illeszkedéssel). */
export const GENERIC_FALLBACK_KINDS = ["process", "venn", "timeline", "barChart", "illustration"] as const;

/** Tartalmi illeszkedés: a fejezet címe + ábrajavaslatai (kisbetűsítve) — találatonként +2 pont. Lookbehind nélkül (kliens-kompatibilis). */
const KIND_FIT: Record<string, readonly RegExp[]> = {
  wordBuilder: [/szót[őo]/u, /képz[őo]/u, /toldalék/u, /\brag(ok|ként|ja)?\b/u, /\bjel(ek|ként|e)?\b/u, /bontás/u, /szóépít/u, / \+ /u],
  sentenceParts: [/mondat/u, /alany/u, /állítmány/u, /tárgy\b/u, /határozó/u, /jelző/u],
  venn: [/összehasonlít/u, /összevet/u, /párhuzamos/u, /eltérő/u, /azonos/u, /közös/u, /különbség/u, / vagy /u, /\?/u, /kétféle/u, /halmaz/u],
  process: [/→/u, /lépés/u, /sorrend/u, /leválaszt/u, /\bmajd\b/u, /végül/u, /először/u, /építkez/u, /folyamat/u, /eljárás/u, /menete/u],
  timeline: [/évszám/u, /század/u, /időrend/u, /korszak/u, /i\. ?e\./u, /\b1\d{3}\b/u],
  cycle: [/körforgás/u, /ciklus/u, /fázis/u, /évszak/u, /ismétlőd/u],
  barChart: [/mennyiség/u, /átlag/u, /diagram/u, /gyakoriság/u, /százalék/u],
  numberLine: [/számegyenes/u, /kerekít/u, /negatív/u, /intervallum/u],
  fraction: [/\btört/u, /nevező/u, /számláló/u, /\d+\/\d+/u],
  labeledShape: [/terület/u, /kerület/u, /kocka/u, /téglalap/u, /háromszög/u, /\btest\b/u],
  map: [/térkép/u, /folyó/u, /ország/u, /tájegység/u, /megye/u],
  decisionStory: [/döntés/u, /mit tennél/u, /helyzet/u],
  scene3d: [/épület/u, /forgat/u, /térbeli/u],
  illustration: [/részei/u, /felépítés/u, /szerkezete/u],
};

export type KindPlanSection = { heading?: unknown; plannedBlocks?: unknown; animationSuggestions?: unknown };
export type VisualKindPlanEntry = { kind: string; fallbacks: string[] };
export type VisualKindPlan = { entries: VisualKindPlanEntry[]; cap: number; allowed: string[] };

function sectionText(s: KindPlanSection): string {
  const parts = [typeof s.heading === "string" ? s.heading : "", ...(Array.isArray(s.animationSuggestions) ? s.animationSuggestions.filter((x): x is string => typeof x === "string") : [])];
  return ` ${parts.join(" ")} `.toLowerCase();
}

/** Fajtánkénti illeszkedési pontszám egy fejezetre: tantárgyi ajánlás (első 2, többi 1) + tartalmi találat ×2 — a tartalom dönt. */
function fitScores(text: string, allowed: readonly string[], hints: readonly string[]): Map<string, number> {
  const scores = new Map<string, number>();
  for (const kind of allowed) {
    const rank = hints.indexOf(kind);
    const base = rank < 0 ? 0 : rank === 0 ? 2 : 1;
    const hits = (KIND_FIT[kind] ?? []).filter((re) => re.test(text)).length;
    scores.set(kind, base + 2 * hits);
  }
  return scores;
}

/** Rendezett fajtalista pontszám szerint (egyenlőségnél a megengedett lista sorrendje — determinisztikus). */
function ranked(scores: Map<string, number>, allowed: readonly string[]): string[] {
  return [...allowed].sort((a, b) => (scores.get(b)! - scores.get(a)!) || (allowed.indexOf(a) - allowed.indexOf(b)));
}

/**
 * A lecke ábrafajta-terve a vázlat fejezeteiből. Minden fejezet kap ábrát (az ábrakészítő szabálya: minden fejezetben legalább egy).
 * `null`: 5-nél kevesebb fejezet (a 40%-os cél ott nem érvényes) vagy nincs megengedett fajta. Kiosztás: a fejezetek a legjobb és a
 * második legjobb fajtájuk pontkülönbsége szerint csökkenő sorrendben (egyenlőségnél fejezetsorrend) kapják a legjobb, még keret
 * alatti fajtájukat; a tartalék a következő két keret alatti illő fajta.
 */
export function planVisualKinds(sections: ReadonlyArray<KindPlanSection>, subject: string, contract: string): VisualKindPlan | null {
  const n = sections.length;
  if (n < MIN_KIND_SHARE_FIGURES) return null;
  const key = subjectKeyOf(subject);
  const hints = key ? describedKinds(contract, SUBJECT_KIND_HINTS[key]) : [];
  const allowed = [...new Set([...hints, ...describedKinds(contract, GENERIC_FALLBACK_KINDS)])];
  if (allowed.length < 2) return null;
  const cap = Math.max(1, Math.floor(MAX_KIND_SHARE * n));
  const order = sections.map((s, i) => {
    const scores = fitScores(sectionText(s), allowed, hints);
    const list = ranked(scores, allowed);
    return { i, scores, list, margin: scores.get(list[0])! - scores.get(list[1])! };
  }).sort((a, b) => (b.margin - a.margin) || (a.i - b.i));
  const used = new Map<string, number>();
  const entries: VisualKindPlanEntry[] = new Array(n);
  for (const s of order) {
    const open = s.list.filter((k) => (used.get(k) ?? 0) < cap);
    const kind = open[0] ?? s.list[0];
    used.set(kind, (used.get(kind) ?? 0) + 1);
    entries[s.i] = { kind, fallbacks: s.list.filter((k) => k !== kind).slice(0, 2) };
  }
  return { entries, cap, allowed };
}

/** A terv promptsora a szerzőnek és az ábrakészítőnek (üres, ha nincs terv). */
export function kindPlanLine(plan: VisualKindPlan | null): string {
  if (!plan) return "";
  const rows = plan.entries.map((e, i) => `${i + 1}. ${e.kind} (ha nem illik: ${e.fallbacks.join(" / ") || "—"})`);
  return `ÁBRAFAJTA-TERV (a program osztotta ki, tartalmi illeszkedés szerint): ${rows.join("; ")}. Egy fajta legfeljebb ${plan.cap} saját (nem forrásból átvett) ábra lehet a leckében (40%) — a fejezet ábrája a tervezett fajta, és csak ha az a fejezet tartalmát nem mutatja meg, a tartalék.`;
}

export type KindRebalanceTarget = { section: number; block: number; from: string; to: string; alternatives: string[] };

/**
 * A túlreprezentált (a saját ábrák > 40%-a, legalább 5 ábránál) fajtájú kész ábrák közül a keret feletti darabok, mindegyikhez a
 * következő illő, keret alatti fajta. Megtartva elsőként a tervben erre a fajtára szánt fejezetek ábrái (fejezetsorrendben); a cél a
 * fejezet tervezett fajtája, ha az eltér és keret alatt van, különben az első keret alatti tartalék, végül bármely keret alatti
 * megengedett fajta (a terv sorrendjében). Tiszta, determinisztikus.
 */
export function kindRebalanceTargets(lesson: LessonLike, plan: VisualKindPlan | null, sourceIds: ReadonlySet<string> = new Set()): KindRebalanceTarget[] {
  if (!plan) return [];
  const counts = visualKindCounts(lesson, sourceIds);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total < MIN_KIND_SHARE_FIGURES) return [];
  const cap = Math.max(1, Math.floor(MAX_KIND_SHARE * total));
  const over = Object.keys(counts).filter((k) => counts[k] > cap).sort();
  if (!over.length) return [];
  const projected = new Map(Object.entries(counts));
  const targets: KindRebalanceTarget[] = [];
  for (const kind of over) {
    const figures: Array<{ section: number; block: number; planned: boolean }> = [];
    lesson.sections.forEach((section, si) => section.blocks.forEach((b, bi) => {
      if (b.kind === "animate" && b.animKind === kind && !(typeof b.sourceVisualId === "string" && sourceIds.has(b.sourceVisualId))) figures.push({ section: si, block: bi, planned: plan.entries[si]?.kind === kind });
    }));
    const keep = [...figures.filter((f) => f.planned), ...figures.filter((f) => !f.planned)].slice(0, cap);
    for (const f of figures) {
      if (keep.includes(f)) continue;
      const entry = plan.entries[f.section];
      const prefs = [...(entry ? [entry.kind, ...entry.fallbacks] : []), ...plan.allowed].filter((k, i, all) => k !== kind && all.indexOf(k) === i);
      const open = prefs.filter((k) => (projected.get(k) ?? 0) < cap);
      const to = open[0];
      if (!to) continue;
      projected.set(to, (projected.get(to) ?? 0) + 1);
      projected.set(kind, (projected.get(kind) ?? 0) - 1);
      targets.push({ section: f.section, block: f.block, from: kind, to, alternatives: open.slice(1, 3) });
    }
  }
  return targets.sort((a, b) => (a.section - b.section) || (a.block - b.block));
}
