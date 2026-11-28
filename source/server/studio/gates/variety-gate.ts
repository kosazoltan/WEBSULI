/**
 * SK2b — leckeszintű változatossági kapu (docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md, SK2 5.).
 * (a) KAPU: a program által kiosztott fejezetminta (S6a, `plannedBlocks`) és a kész fejezet blokksora egyezik. Megengedett eltérés:
 *     a forráshoz kötött ábra (`animate` + a leltárban lévő `sourceVisualId`) és a kiosztott `try` hozzáadása.
 * (b) JELZÉS (nem állít meg): `try`-arány < 1/3; egy ábrafajta > 40% (a meglévő `kindShareProblems`); a régi bátorító nyitással
 *     kezdődő visszajelzések száma — tulajdonosi döntés 2026-11-22 („NINCS LEVÁGÁS”): csak számlálás, a szöveg változatlan.
 * Üzemmód: `GATE_MODES.variety` = `report` (az S10 záró mérése után orkesztrátori döntéssel `enforce`).
 */
import { kindShareProblems } from "../../../shared/visual-kind-plan";
import { legacyOpenerCount, type VarietyLesson } from "../../../shared/variety-metrics";
import { registerGate, type GateInput, type GateResult } from "./types";

type Block = { kind?: unknown; sourceVisualId?: unknown; animKind?: unknown; feedbackPerOption?: unknown; correctIndex?: unknown };
type Section = { heading?: unknown; blocks: ReadonlyArray<object> };

export type PlannedShape = { blocks: ReadonlyArray<string>; tryKind?: string };
export type VarietyGateInput = GateInput & {
  /** Fejezetenként a kiosztott minta (a program kiosztásánál); `undefined` = nincs kiosztás (különleges fejezet). */
  planned?: ReadonlyArray<PlannedShape | undefined>;
  /** A nyitómese (LESSON_OPENER) az 1. fejezet ELÉ tett blokkjainak száma (célkártya + mini mese = 2; kikapcsolva 0). */
  openerBlocks?: number;
};

/**
 * A fejezet összevethető alakja. Élő mérés (2026-11-28, 16 kiosztott lecke / 125 fejezet): az ábrák (`animate`) helye és a terven
 * felüli ábra a fejezetek ~20%-ában eltér (forrásábra, ábrakészítő, a szerző egy második ábrája) — ez nem rontja a változatosságot.
 * Ezért: a nem-ábra blokkok SORRENDJE pontosan a kiosztott; az ábrák száma legalább a kiosztott. A kiosztott `tryKind` try-blokkja
 * kiesik, ha a minta nem írja.
 */
export function comparableKinds(blocks: ReadonlyArray<object>, plan: PlannedShape): { sequence: string[]; animates: number } {
  const dropTry = !!plan.tryKind && !plan.blocks.includes("try");
  const kinds = blocks.map((raw) => (raw as Block).kind).map((k) => (typeof k === "string" ? k : "?")).filter((k) => !(dropTry && k === "try"));
  return { sequence: kinds.filter((k) => k !== "animate"), animates: kinds.filter((k) => k === "animate").length };
}

/**
 * Az 1. fejezet nyitómese-blokkjai (célkártya + mini mese, `explain`) nélkül. Review #674: a nyitóblokkok közé szúrt ábra nem
 * teszi eltérővé a fejezetet — az első nem-ábra, nem-`explain` blokk előtti első `opener` darab `explain` esik ki, az ábrák maradnak.
 */
export function withoutOpener(blocks: ReadonlyArray<object>, opener: number): ReadonlyArray<object> {
  if (opener <= 0) return blocks;
  const drop = new Set<number>();
  for (let j = 0; j < blocks.length && drop.size < opener; j++) {
    const kind = (blocks[j] as Block).kind;
    if (kind === "explain") drop.add(j);
    else if (kind !== "animate") break;
  }
  return drop.size === opener ? blocks.filter((_, j) => !drop.has(j)) : blocks;
}

export function varietyGate(input: VarietyGateInput): GateResult {
  const sections = input.lesson.sections as ReadonlyArray<Section>;
  const sourceIds = new Set(input.visuals.map((v) => v.id));
  const problems: string[] = [];
  // Review #674: a kiosztott és az elkészült fejezetek száma is egyezzen (elhagyott zárófejezet / terven felüli fejezet).
  if (input.planned && input.planned.length !== sections.length) {
    problems.push(`a fejezetszám ${sections.length}, a kiosztott ${input.planned.length}`);
  }
  let checked = 0;
  sections.forEach((s, i) => {
    const planned = input.planned?.[i];
    if (!planned?.blocks.length) return;
    checked++;
    const opener = i === 0 ? Math.max(0, input.openerBlocks ?? 0) : 0;
    const got = comparableKinds(withoutOpener(s.blocks, opener), planned);
    const want = planned.blocks.filter((k) => k !== "animate");
    const wantAnim = planned.blocks.length - want.length;
    if (got.sequence.join(",") !== want.join(",") || got.animates < wantAnim) {
      const heading = typeof s.heading === "string" ? s.heading.slice(0, 60) : `${i + 1}.`;
      problems.push(`${i + 1}. fejezet („${heading}”): a kiosztott minta ${planned.blocks.join(",")}, a kész blokksor ${(s.blocks as ReadonlyArray<Block>).map((b) => String(b.kind)).join(",")}`);
    }
  });
  const lesson = input.lesson as unknown as VarietyLesson;
  const total = sections.length;
  const withTry = sections.filter((s) => (s.blocks as ReadonlyArray<Block>).some((b) => b.kind === "try")).length;
  const signals = [
    ...(total && 3 * withTry < total ? [`jelzés: a try-arány ${withTry}/${total} (< 1/3)`] : []),
    ...kindShareProblems(input.lesson as never, sourceIds).map((p) => `jelzés: ${p}`),
  ];
  const legacy = legacyOpenerCount([lesson]);
  return {
    gate: "variety",
    ok: problems.length === 0,
    problems: [...problems, ...signals],
    metrics: { checkedSections: checked, mismatchedSections: problems.length, legacyOpeners: legacy, trySections: withTry, sections: total, signals: signals.length },
  };
}

registerGate("variety", (input) => varietyGate(input));
