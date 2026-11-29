import { z } from "zod";
import { ANIM_KINDS, legacyAnimKindSchema, modelBlockSchema, type Block, type Lesson } from "../../shared/lesson-schema";
import { renderedVisualTexts, visualParamProblems } from "../../shared/lesson-visual-params";
import { sanitizeIllustration, ungroundedLabels } from "../../shared/illustration-svg";
import { blockText, checkGrounding } from "./grounding";
import type { MapConcept } from "./coverage";
import { sourceVisualsEnabled } from "./source-visuals-flag";
import { sourceVisualTexts, type SourceVisual } from "../../shared/source-visuals";

/**
 * Spec 2026-09-24 (docs/specs/2026-09-24-magyarazo-abrak.md, 3. szelet): az ábrakészítő CSAK az
 * ábrákat adja vissza, a program illeszti be őket.
 *
 * Eddig a modell a teljes leckét visszaírta; erős (Claude Opus 5.5) modellel ez drága és lassú volna,
 * és a tanítás véletlen átírását csak utólag lehetett kiszűrni. A folt alakja:
 *   { "sections": [{ "index": 0, "visuals": [{ "after": 2, "replace"?: 3, "animKind": …, "params": …,
 *     "caption": …, "coversConceptIds": [...] }] }] }
 * A nem-animate blokkok így szerkezetileg érintetlenek. Az érvénytelen ábra kimarad (okkal naplózva);
 * a fejezet meglévő ábrája csak kifejezett `replace`-szel cserélődik.
 */

const visualSchema = z.object({
  after: z.number().int().min(-1).optional(),
  replace: z.number().int().min(0).optional(),
  animKind: z.enum(ANIM_KINDS),
  params: z.record(z.unknown()),
  caption: z.string().trim().min(1).max(500),
  coversConceptIds: z.array(z.string().trim().min(1).max(64)).min(1),
  /** Spec 2026-11-18 (S1b / SK1): az ábra által megjelenített forrás-vizuális tétel azonosítója; a hibás alak elmarad. */
  sourceVisualId: z.string().trim().min(1).max(12).optional().catch(undefined),
});
/** A folt BŐVÍTÉS ELŐTTI sémája (a főágéval azonos): régi ábrafajta-felsorolás, `sourceVisualId` nélkül (a kéretlen mező levágva). */
const legacyVisualSchema = visualSchema.omit({ sourceVisualId: true }).extend({ animKind: legacyAnimKindSchema });
export const visualPatchSchema = z.object({
  sections: z.array(z.object({ index: z.number().int().min(0), visuals: z.array(z.unknown()).max(4) })).min(1),
});

/** S3a-1b: egy kiesett ábra — fejezet (0-tól), a válasz fajtája és (csak leltárbeli) forrás-azonosítója, az ok. */
export type DroppedVisual = { section: number; animKind?: string; sourceVisualId?: string; reason: string };
export type VisualPatchResult = { lesson: Lesson; added: number; replaced: number; rejected: string[]; notes: string[];
  /** A folt ábráinak száma (az érvénytelen is). */
  proposed: number;
  /** Minden kiesett ábra egy sora (a `rejected[]` szövege mellett, a telemetriának és a javító fordulónak). */
  dropped: DroppedVisual[] };

/**
 * A folt a leckébe illesztve, vagy `null`, ha a válasz nem folt (pl. régi alakú teljes lecke).
 * `opts.sourceVisualKinds`: elfogadható-e a modell foltjában a forrás-ábrák új fajtája (`table`, `ruleBox`, `compareCards`) — alapból a
 * forrás vizuális leltárának funkciókapcsolója dönt (KI: az ilyen ábra a bővítés előtti hibával kimarad, és a folt kéretlen
 * `sourceVisualId` mezője sem kerül a blokkba — mint a kapcsoló előtt).
 * `opts.sourceVisuals` (S3a-1b, docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md): a futás leltára. Megadva a leltárban nem
 * szereplő `sourceVisualId` lekerül (jegyzettel); a leltárbeli tételhez kötött ábra feliratai a tétel szövegéből is jöhetnek, és a
 * „felirat nevezze meg a fogalmat” szabály nem fut rá (a tétel oldalszámmal igazolt). Leltár nélkül a mai viselkedés.
 */
export function applyVisualPatch(original: Lesson, json: unknown, concepts: ReadonlyArray<MapConcept> = [], opts: { sourceVisualKinds?: boolean; sourceVisuals?: ReadonlyArray<SourceVisual> } = {}): VisualPatchResult | null {
  const sourceVisualKinds = opts.sourceVisualKinds ?? sourceVisualsEnabled();
  const inventory = sourceVisualKinds && opts.sourceVisuals ? new Map(opts.sourceVisuals.map((v) => [v.id, v] as const)) : null;
  const conceptById = new Map(concepts.map((c) => [c.localId, c] as const));
  const patch = visualPatchSchema.safeParse(json);
  if (!patch.success) return null;
  const rejected: string[] = [];
  const dropped: DroppedVisual[] = [];
  // Spec 2026-09-29: nem blokkoló jelzések (pl. a kontraszt-őr javította egy illusztráció feliratszínét).
  const notes: string[] = [];
  let added = 0, replaced = 0, proposed = 0;
  // Az illusztráció feliratainak forrása: a lecke látható tanítása (ábrák nélkül).
  const corpus = [original.title, ...original.sections.flatMap((s) => [s.heading, ...s.blocks.filter((b) => b.kind !== "animate").map((b) => JSON.stringify(b))])].join("\n");
  const sections = original.sections.map((section) => ({ ...section, blocks: [...section.blocks] }));
  for (const entry of patch.data.sections) {
    const section = sections[entry.index];
    proposed += entry.visuals.length;
    if (!section) {
      rejected.push(`${entry.index + 1}. fejezet: nincs ilyen fejezet`);
      for (const raw of entry.visuals) dropped.push({ section: entry.index, ...rawTags(raw, inventory), reason: "nincs ilyen fejezet" });
      continue;
    }
    const taught = new Set(section.blocks.flatMap((b) => ("coversConceptIds" in b ? b.coversConceptIds : [])));
    // Apply from the highest position down so earlier indices stay valid (they refer to the original blocks).
    const items = entry.visuals.map((raw, n) => ({ raw, n, parsed: sourceVisualKinds ? visualSchema.safeParse(raw) : legacyVisualSchema.safeParse(raw) }));
    const valid: Array<{ block: Block; after: number; replace?: number }> = [];
    for (const { raw, parsed, n } of items) {
      const where = `${entry.index + 1}. fejezet ${n + 1}. ábra`;
      if (!parsed.success) {
        const reason = parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ");
        rejected.push(`${where}: ${reason}`);
        dropped.push({ section: entry.index, ...rawTags(raw, inventory), reason });
        continue;
      }
      const v = parsed.data;
      let sourceVisualId = "sourceVisualId" in v && typeof v.sourceVisualId === "string" ? v.sourceVisualId : undefined;
      if (sourceVisualId && inventory && !inventory.has(sourceVisualId)) {
        notes.push(`${where}: a leltárban nincs ${sourceVisualId} azonosítójú tétel — a sourceVisualId törölve`);
        sourceVisualId = undefined;
      }
      // A leltárbeli tételhez kötött ábra: a feliratok a tétel szövegéből is jöhetnek.
      const source = sourceVisualId ? inventory?.get(sourceVisualId) : undefined;
      const labelCorpus = source ? `${corpus}\n${sourceVisualTexts(source).join("\n")}` : corpus;
      const problems = visualParamProblems(v.animKind, v.params);
      let params = v.params;
      let contrastNote: string | null = null;
      if (v.animKind === "illustration" && !problems.length) {
        // Spec 2026-09-24 (2. szelet): a tisztított SVG kerül tárolásra; minden felirat a lecke szövegéből.
        const check = sanitizeIllustration(v.params.svg);
        if (check.ok) {
          const ungrounded = ungroundedLabels(check.labels, labelCorpus);
          if (ungrounded.length) problems.push(`a leckében nem szereplő felirat: ${ungrounded.join(", ").slice(0, 160)}`);
          params = { svg: check.svg };
          if (check.contrastFixes.length) contrastNote = `${where}: a kontraszt-őr ${check.contrastFixes.length} felirat színét javította (${check.contrastFixes.join(", ").slice(0, 160)}) — kitöltött alakzaton explicit, kontrasztos szövegszín kell`;
        }
      }
      if (v.animKind === "scene3d" && !problems.length) {
        // Spec 2026-09-30: a 3D-jelenet feliratai is a lecke szavaiból (ugyanaz a mérce, mint az illusztrációnál).
        const ungrounded = ungroundedLabels(renderedVisualTexts("scene3d", v.params), labelCorpus);
        if (ungrounded.length) problems.push(`a leckében nem szereplő felirat: ${ungrounded.join(", ").slice(0, 160)}`);
      }
      const block = modelBlockSchema(sourceVisualKinds).safeParse({ kind: "animate", animKind: v.animKind, params, caption: v.caption, coversConceptIds: v.coversConceptIds, ...(sourceVisualId ? { sourceVisualId } : {}) });
      if (!block.success) problems.push(...block.error.issues.map((i) => `${i.path.join(".")} ${i.message}`));
      const foreign = v.coversConceptIds.filter((id) => !taught.has(id));
      if (foreign.length) problems.push(`a fejezetben nem tanított fogalom: ${foreign.join(", ")}`);
      if (v.replace !== undefined && section.blocks[v.replace]?.kind !== "animate") problems.push(`a ${v.replace}. blokk nem ábra, nem cserélhető`);
      // Élő mérés (2026-09-24, új lecke): a címke-őr 20 címkét levett, 4 fejezet ábra nélkül maradt, mert a felirat
      // átfogalmazva, nem szó szerint nevezte meg a fogalmat. Ha EGYIK jelölt fogalmat sem nevezi meg az ábra
      // látható szövege, itt utasítjuk el — okkal, amit a célzott újrakérés visszakap. A leltárbeli tételhez kötött ábrára nem fut.
      if (block.success && conceptById.size && !source) {
        const text = blockText(block.data as unknown as Record<string, unknown>);
        const labelled = v.coversConceptIds.map((id) => conceptById.get(id)).filter((c): c is MapConcept => !!c?.term);
        if (labelled.length && !labelled.some((c) => checkGrounding(text, c))) {
          problems.push(`a felirat egyik jelölt fogalmat sem nevezi meg szó szerint — írd bele: ${labelled.map((c) => `„${c.term}”`).join(", ")}`);
        }
      }
      if (problems.length || !block.success) {
        rejected.push(`${where} (${v.animKind}): ${problems.join("; ")}`);
        dropped.push({ section: entry.index, animKind: v.animKind, ...(source ? { sourceVisualId } : {}), reason: problems.join("; ") });
        continue;
      }
      if (contrastNote) notes.push(contrastNote);
      valid.push({ block: block.data, after: Math.min(v.after ?? section.blocks.length - 1, section.blocks.length - 1), replace: v.replace });
    }
    const replacements = new Map(valid.filter((v) => v.replace !== undefined).map((v) => [v.replace!, v.block] as const));
    const inserts = valid.filter((v) => v.replace === undefined);
    const blocks: Block[] = [];
    // Visuals that go before the first block (after = -1).
    for (const v of inserts.filter((i) => i.after < 0)) { blocks.push(v.block); added++; }
    section.blocks.forEach((b, i) => {
      if (replacements.has(i)) { blocks.push(replacements.get(i)!); replaced++; } else blocks.push(b);
      for (const v of inserts.filter((x) => x.after === i)) { blocks.push(v.block); added++; }
    });
    section.blocks = blocks;
  }
  return { lesson: { ...original, sections }, added, replaced, rejected, notes, proposed, dropped };
}

/** A sémán bukott ábra olvasható fajtája és (csak leltárbeli) forrás-azonosítója a nyers válaszból. */
function rawTags(raw: unknown, inventory: ReadonlyMap<string, SourceVisual> | null): { animKind?: string; sourceVisualId?: string } {
  const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const animKind = typeof r.animKind === "string" && r.animKind.trim() ? r.animKind.trim().slice(0, 40) : undefined;
  const id = typeof r.sourceVisualId === "string" ? r.sourceVisualId.trim() : "";
  return { ...(animKind ? { animKind } : {}), ...(id && inventory?.has(id) ? { sourceVisualId: id } : {}) };
}
