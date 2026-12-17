import { z } from "zod";
import { illustrationLayoutProblems, sanitizeIllustration } from "./illustration-svg";
import { readDecisionTreeParams } from "./source-visual-render";
import { normalizeSourceVisualParams, splitSourceTable, SOURCE_TABLE_BLOCK_ROWS } from "./source-visual-normalize";
import { FRACTION_MAX_DENOMINATOR, MAP_MAX_SPOTS, SENTENCE_MAX_PARTS, WORD_MAX_PARTS } from "./variety-visual-layout";
import type { CompareCardsVisualParams, DecisionTreeVisualNode, DecisionTreeVisualParams, PictureCardsVisualParams, RuleBoxVisualParams, TableVisualParams } from "./source-visual-render";

/**
 * Spec 2026-09-24 (docs/specs/2026-09-24-magyarazo-abrak.md): a magyarázó ábrák paraméterei.
 *
 * A lecke-séma az egyszerű ábrafajtáknál bármilyen `params`-ot elfogad (régi leckék, üres minta a
 * sématesztben); a TARTALMI érvényességet ez a modul méri. A rajzoló csak érvényes paraméterből
 * rajzol — kitalált alapértéket („1. lépés”, egyetlen kör) nem mutat —, a szerver kapuja ugyanezzel
 * a függvénnyel ellenőriz.
 */

const label = (max = 60) => z.string().trim().min(1).max(max);
const value = z.union([z.number().finite(), label(24)]);

export const cycleParamsSchema = z.object({
  center: label(40).optional(),
  phases: z.array(z.object({
    label: label(40),
    note: label(160).optional(),
    /** Holdfázis: a megvilágított rész aránya (0 = újhold, 1 = telihold). */
    moon: z.number().min(0).max(1).optional(),
    /** Növő (jobb oldalt világos) vagy fogyó hold. */
    waxing: z.boolean().optional(),
  })).min(3).max(12),
});

export const labeledShapeParamsSchema = z.object({
  shape: z.enum(["rectangle", "square", "triangle", "circle", "cuboid"]),
  /** Oldal-/élcímkék: szám (arányos rajz) vagy felirat („7 egység”). */
  width: value.optional(),
  height: value.optional(),
  depth: value.optional(),
  radius: value.optional(),
  unit: label(12).optional(),
  vertices: z.array(label(4)).max(8).optional(),
  /** Téglatestnél a vízszintes rétegek száma (kiskockás feladatok). */
  layers: z.number().int().min(2).max(12).optional(),
  note: label(120).optional(),
}).superRefine((p, ctx) => {
  const need = p.shape === "circle" ? ["radius"] : p.shape === "cuboid" ? ["width", "height", "depth"] : p.shape === "square" ? ["width"] : ["width", "height"];
  for (const key of need) if (p[key as keyof typeof p] === undefined) ctx.addIssue({ code: "custom", path: [key], message: `${p.shape}: hiányzó ${key}` });
});

export const barChartParamsSchema = z.object({
  bars: z.array(z.object({ label: label(30), value: z.number().finite().min(0) })).min(2).max(10),
  unit: label(12).optional(),
  /** Átlagvonal: true = a program számolja, szám = megadott érték. */
  average: z.union([z.boolean(), z.number().finite()]).optional(),
});

const region = z.union([z.number().int().min(0), label(20)]);
export const vennParamsSchema = z.object({
  sets: z.array(label(30)).min(2).max(3),
  /** Tartomány-feliratok: A, B, C, AB, AC, BC, ABC, none (egyik sem). */
  regions: z.partialRecord(z.enum(["A", "B", "C", "AB", "AC", "BC", "ABC", "none"]), region).optional(),
  universe: label(40).optional(),
});

/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): the renderer's tolerance. The production contract
 * above stays strict (short names), but published lessons hold longer names (live 2026-12-07: set names up to 44, a universe of
 * 52 characters) — with the strict schema the renderer drew NOTHING for them. The wrapping layout (venn-layout.ts) fits such text,
 * so the renderer reads with these limits instead of hiding the figure.
 */
const vennRenderSchema = z.object({
  sets: z.array(label(120)).min(2).max(3),
  regions: z.partialRecord(z.enum(["A", "B", "C", "AB", "AC", "BC", "ABC", "none"]), z.union([z.number().int().min(0), label(60)])).optional(),
  universe: label(160).optional(),
});
/** Same for the bar chart: published units up to 15 characters („% (testtömeg)”) hid 17 charts; labels wrap / move to the legend. */
const barChartRenderSchema = barChartParamsSchema.extend({
  bars: z.array(z.object({ label: label(80), value: z.number().finite().min(0) })).min(2).max(10),
  unit: label(40).optional(),
});
export function readBarChartParams(params: unknown): BarChartParams | null {
  const parsed = barChartRenderSchema.safeParse(params);
  return parsed.success ? parsed.data : null;
}
export function readVennParams(params: unknown): VennParams | null {
  const parsed = vennRenderSchema.safeParse(params);
  return parsed.success ? parsed.data : null;
}

export const numberLineParamsSchema = z.object({
  from: z.number().finite(),
  to: z.number().finite(),
  step: z.number().positive().finite().optional(),
  highlightTo: z.number().finite().optional(),
  marks: z.array(z.object({ value: z.number().finite(), label: label(20).optional() })).max(12).optional(),
  // Élő mérés (2 futás, 2026-09-24): a 16 karakteres korlát helyes ábrákat utasított el („+ 3 oldal naponta”); a
  // rajzoló a feliratot a rajzterületen belül tartja és ütközéskor új sorba teszi.
  jumps: z.array(z.object({ from: z.number().finite(), to: z.number().finite(), label: label(24).optional() })).max(10).optional(),
}).refine((p) => p.to > p.from, { message: "to > from" })
  .refine((p) => !p.step || (p.to - p.from) / p.step <= 40, { message: "legfeljebb 40 osztás" });

export const processParamsSchema = z.object({ steps: z.array(label(160)).min(2).max(8) });
export const timelineParamsSchema = z.object({ events: z.array(label(80)).min(2).max(10) });

/**
 * Spec 2026-09-30 (docs/specs/2026-09-30-abratervezo-3d.md): forgatható 3D-jelenet. A modell csak leíró adatot ad
 * (alakzat, hely, méret, szín, felirat); a kliens three.js-szel rajzolja — végrehajtandó kód nem kerül a leckébe.
 * Koordináták: x jobbra, y felfelé, z a néző felé; a talaj az y = 0 sík.
 */
const coord = z.number().finite().min(-10).max(10);
const extent = z.number().finite().min(0.05).max(20);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "#rrggbb szín");
export const SCENE3D_SHAPES = ["box", "cylinder", "cone", "sphere", "stairs", "plane", "river"] as const;
export const SCENE3D_MAX_LABELS = 8;
export const scene3dParamsSchema = z.object({
  objects: z.array(z.object({
    shape: z.enum(SCENE3D_SHAPES),
    /** Az alakzat talppontjának közepe (a lépcső/hasáb alja). */
    at: z.tuple([coord, coord, coord]),
    /** Szélesség (x), magasság (y), mélység (z); hengernél/kúpnál/gömbnél a szélesség az átmérő. */
    size: z.tuple([extent, extent, extent]).optional(),
    color: hexColor,
    label: label(40).optional(),
    /** Lépcsős tömb (zikkurat) szintjeinek száma; felfelé kisebbedő szintek. */
    steps: z.number().int().min(2).max(8).optional(),
    /** Folyó: a talajon futó sáv középvonala [x, z] pontokkal. */
    points: z.array(z.tuple([coord, coord])).min(2).max(12).optional(),
    /** Folyó szélessége. */
    width: z.number().finite().min(0.1).max(4).optional(),
    rotY: z.number().finite().min(-180).max(180).optional(),
  })).min(1).max(40),
  labels: z.array(z.object({ text: label(40), at: z.tuple([coord, coord, coord]) })).max(SCENE3D_MAX_LABELS).optional(),
  ground: hexColor.optional(),
  view: z.enum(["iso", "front", "top"]).optional(),
}).superRefine((p, ctx) => {
  p.objects.forEach((o, i) => {
    if (o.shape === "river" && !o.points) ctx.addIssue({ code: "custom", path: ["objects", i, "points"], message: "river: hiányzó points" });
    if (o.shape !== "river" && !o.size) ctx.addIssue({ code: "custom", path: ["objects", i, "size"], message: `${o.shape}: hiányzó size` });
  });
  const count = p.objects.filter((o) => o.label).length + (p.labels?.length ?? 0);
  if (count > SCENE3D_MAX_LABELS) ctx.addIssue({ code: "custom", path: ["labels"], message: `legfeljebb ${SCENE3D_MAX_LABELS} felirat (most ${count})` });
});

/**
 * Spec 2026-11-18 (tananyaggyártás minősége, S2a): a forrás ábráit újrarajzoló megjelenítők paraméterei. Az ALAK a megosztott
 * szerződésé (`shared/source-visual-render.ts` — a forrás-fedettségi kapu ugyanebből olvas); itt a SZIGORÚ érvényesség áll:
 *  - ismeretlen kulcs (`hidden`, `maxRows`, `collapsed` …) elutasítva (`.strict()`): amit a séma elfogad, az mind megjelenik;
 *  - a korlátok NEM szűkebbek a forrásleltárénál (`shared/source-visuals.ts`): 8 oszlop, 80 karakteres fejléc, a leltár 100 karakteres cellájánál bővebb (120) cella,
 *    8 pontos / 240 karakteres szabálydoboz. Egyetlen kivétel a sorszám: egy blokk legfeljebb `SOURCE_TABLE_BLOCK_ROWS` sor — a
 *    hosszabb forrástáblát a gyártó több, ugyanarra a tételre hivatkozó blokkra bontja (a kapu a hivatkozó blokkokat összeadja).
 */
export { SOURCE_TABLE_BLOCK_ROWS };
const toneSchema = z.enum(["a", "b", "c", "neutral"]);
export const tableParamsSchema = z.object({
  caption: label(160).optional(),
  /** S3a-2a (tt J5 a): az üres sarokfejléc (`["", "jelen", "múlt"]`) érvényes — legalább egy fejléc nem üres. */
  headers: z.array(z.string().trim().max(80)).min(1).max(8),
  /** A cella lehet üres (a forrás üres mezője is adat); minden sor a fejléc sorrendjében, a fejléccel azonos hosszban. */
  rows: z.array(z.array(z.string().trim().max(120)).min(1).max(8)).min(1).max(SOURCE_TABLE_BLOCK_ROWS),
  headerTones: z.array(toneSchema).max(8).optional(),
}).strict().superRefine((p, ctx) => {
  p.rows.forEach((row, i) => { if (row.length !== p.headers.length) ctx.addIssue({ code: "custom", path: ["rows", i], message: `a sor ${row.length} cellás, a fejléc ${p.headers.length} oszlopos` }); });
  if (!p.headers.some((h) => h.length > 0)) ctx.addIssue({ code: "custom", path: ["headers"], message: "minden fejléc üres" });
  if (p.headerTones && p.headerTones.length !== p.headers.length) ctx.addIssue({ code: "custom", path: ["headerTones"], message: "oszloponként egy tónus kell" });
  if (!p.rows.some((row) => row.some((cell) => cell.length > 0))) ctx.addIssue({ code: "custom", path: ["rows"], message: "minden cella üres" });
});
export const ruleBoxParamsSchema = z.object({
  tone: z.enum(["rule", "warning", "tip"]),
  heading: label(80).optional(),
  items: z.array(label(240)).min(1).max(8),
}).strict();
export const compareCardsParamsSchema = z.object({
  cards: z.array(z.object({
    title: label(80),
    tone: toneSchema.optional(),
    lines: z.array(label(200)).min(1).max(8),
    example: label(160).optional(),
  }).strict()).min(2).max(3),
}).strict();
/**
 * S2b-1 (docs/specs/2026-11-22-tgm-s2b1-dontesi-fa-kepes-kartya.md): döntési fa — legfeljebb 3 szint, csomópontonként 2–4 ág,
 * összesen legfeljebb 13 csomópont; a levél az ág nélküli csomópont.
 */
export const DECISION_TREE_MAX_DEPTH = 3;
export const DECISION_TREE_MAX_NODES = 13;
type TreeNode = { text: string; branches?: Array<{ label: string; node: TreeNode }> };
/**
 * Review #533 (Copilot): a csomópontséma VÉGES számú szintből épül (nem rekurzív `z.lazy`) — a legalsó megengedett szint levele
 * szigorú objektum `branches` nélkül, így a séma a mélységi határon túl be sem járja a bemenetet (nagyon mély, sérült tárolt fa
 * szabályos paraméterhiba, nem veremtúlcsordulás). A szöveghatárok a forrásleltáréval (`shared/source-visuals.ts`: csomópont 160,
 * ágfelirat 60) egyeznek — a forrás érvényes felirata nem bukhat a megjelenítő sémáján.
 */
const TREE_TEXT_MAX = 160, TREE_BRANCH_LABEL_MAX = 60;
function treeLevelSchema(levels: number): z.ZodType<TreeNode> {
  if (levels <= 1) {
    const tooDeep = `legfeljebb ${DECISION_TREE_MAX_DEPTH} szint`;
    return z.strictObject({ text: label(TREE_TEXT_MAX) }, { error: (iss) => (iss.code === "unrecognized_keys" && iss.keys?.includes("branches") ? tooDeep : undefined) });
  }
  return z.object({
    text: label(TREE_TEXT_MAX),
    branches: z.array(z.object({ label: label(TREE_BRANCH_LABEL_MAX), node: treeLevelSchema(levels - 1) }).strict()).min(2).max(4).optional(),
  }).strict();
}
const treeNodeSchema = treeLevelSchema(DECISION_TREE_MAX_DEPTH);
const treeDepth = (n: TreeNode): number => 1 + Math.max(0, ...(n.branches ?? []).map((b) => treeDepth(b.node)));
const treeSize = (n: TreeNode): number => 1 + (n.branches ?? []).reduce((a, b) => a + treeSize(b.node), 0);
export const decisionTreeParamsSchema = z.object({ root: treeNodeSchema }).strict().superRefine((p, ctx) => {
  if (treeDepth(p.root) > DECISION_TREE_MAX_DEPTH) ctx.addIssue({ code: "custom", path: ["root"], message: `legfeljebb ${DECISION_TREE_MAX_DEPTH} szint` });
  if (treeSize(p.root) > DECISION_TREE_MAX_NODES) ctx.addIssue({ code: "custom", path: ["root"], message: `legfeljebb ${DECISION_TREE_MAX_NODES} csomópont` });
});
/** Képes kártyák: 2–8 kártya; a rajz a meglévő illusztráció-tisztítón megy át (csak tisztított, felirattal ellátott SVG rajzolódik). */
export const pictureCardsParamsSchema = z.object({
  cards: z.array(z.object({
    // Review #533 (Copilot): a szöveghatárok a forrásleltár `pictureCard` határaival egyeznek (felirat 60, képaláírás 120, példa 160).
    label: label(60),
    svg: z.string().max(6000).refine((svg) => sanitizeIllustration(svg).ok, { message: "a rajz nem megy át az illusztráció-tisztítón" }),
    caption: label(120).optional(),
    example: label(160).optional(),
    // P-028 SK1c: a forrásleltár képes tétele és a feladat képe 1 kártyás is lehet (élő: 4 egyképes feladat) — a 2-es alsó határ miatt
    // ezek soha nem jelenhettek meg (a lejátszó elrejtette, a kapu mégis „megjelent”-et mondott).
  }).strict()).min(1).max(8),
}).strict();
// Fordítási idejű őr: a séma kimenete a megosztott szerződés alakja (ha a szerződés változik, ez a sor nem fordul le).
type Assignable<A extends B, B> = A;
export type SourceVisualSchemaContract = [Assignable<z.infer<typeof tableParamsSchema>, TableVisualParams>,
  Assignable<z.infer<typeof ruleBoxParamsSchema>, RuleBoxVisualParams>, Assignable<z.infer<typeof compareCardsParamsSchema>, CompareCardsVisualParams>,
  Assignable<z.infer<typeof decisionTreeParamsSchema>, DecisionTreeVisualParams>, Assignable<z.infer<typeof pictureCardsParamsSchema>, PictureCardsVisualParams>];

/**
 * Független review B1 (S2a): a forrás-ábrák fajtáinál a hibás paraméterű blokkból a rajzoló SEMMIT nem rajzol — az ilyen blokk
 * (fejléc üres törzzsel) nem kerülhet a tanuló elé. `sourceVisualProblems`: a hibák listája, vagy `null`, ha a blokk nem ilyen fajtájú
 * vagy érvényes. `dropUndrawableSourceVisuals`: a szerző kimenetéből determinisztikusan kiveszi ezeket (javítókör nélkül; a hívó számol
 * és naplóz); a többi blokk és a régi 16 fajta érintetlen.
 */
export const SOURCE_VISUAL_SCHEMA_KINDS = ["table", "ruleBox", "compareCards", "decisionTree", "pictureCards"] as const;
export function sourceVisualProblems(block: unknown): string[] | null {
  const b = block as { kind?: unknown; animKind?: unknown; params?: unknown } | null;
  if (!b || b.kind !== "animate" || !(SOURCE_VISUAL_SCHEMA_KINDS as readonly unknown[]).includes(b.animKind)) return null;
  const problems = visualParamProblems(b.animKind as string, b.params);
  return problems.length ? problems : null;
}
export type DroppedSourceVisual = { path: string; animKind: string; problems: string[] };
export function dropUndrawableSourceVisuals<L extends { sections: ReadonlyArray<{ blocks: ReadonlyArray<unknown> }> }>(lesson: L): { lesson: L; dropped: DroppedSourceVisual[]; normalized: number; split: number } {
  const dropped: DroppedSourceVisual[] = [];
  let normalized = 0, split = 0;
  const sections = lesson.sections.map((section, i) => {
    let changed = false;
    const blocks = section.blocks.flatMap((block, j) => {
      // S3a-2a (vak J4): a séma ELŐTT determinisztikus normalizálás és táblabontás — csak a normalizálhatatlan blokk esik ki.
      const b = block as { kind?: unknown; animKind?: unknown; params?: unknown };
      const kind = b && b.kind === "animate" && typeof b.animKind === "string" && (SOURCE_VISUAL_SCHEMA_KINDS as readonly string[]).includes(b.animKind) ? b.animKind : null;
      let candidates: unknown[] = [block];
      if (kind) {
        const fixed = normalizeSourceVisualParams(kind, b.params);
        const parts = kind === "table" ? splitSourceTable(fixed.params) : [fixed.params];
        if (fixed.fixes.length || parts.length !== 1 || parts[0] !== fixed.params) candidates = parts.map((params) => ({ ...(block as object), params }));
      }
      // Review #740: a bontott tábla darabjai együtt állnak vagy esnek — egy hibás darab az EGÉSZ blokkot kiejti (egy kiesési sorral),
      // csonkolt tábla nem maradhat.
      const failing = candidates.map((candidate) => sourceVisualProblems(candidate)).find((p) => p !== null) ?? null;
      if (failing) dropped.push({ path: `sections[${i}].blocks[${j}]`, animKind: String(b?.animKind), problems: failing.slice(0, 5) });
      const kept = failing ? [] : candidates;
      // Csak a normalizálással MEGMENTETT blokk számít (a normalizálás után is hibás a `dropped` sora).
      if (kept.length && kept[0] !== block) { normalized++; split += kept.length - 1; }
      if (kept.length !== 1 || kept[0] !== block) changed = true;
      return kept;
    });
    return changed ? { ...section, blocks } : section;
  });
  return dropped.length || normalized ? { lesson: { ...lesson, sections }, dropped, normalized, split } : { lesson, dropped, normalized, split };
}

export const VISUAL_PARAM_SCHEMAS = {
  cycle: cycleParamsSchema,
  labeledShape: labeledShapeParamsSchema,
  barChart: barChartParamsSchema,
  venn: vennParamsSchema,
  numberLine: numberLineParamsSchema,
  process: processParamsSchema,
  timeline: timelineParamsSchema,
  scene3d: scene3dParamsSchema,
  table: tableParamsSchema,
  ruleBox: ruleBoxParamsSchema,
  compareCards: compareCardsParamsSchema,
  decisionTree: decisionTreeParamsSchema,
  pictureCards: pictureCardsParamsSchema,
} as const;

export type VisualParamKind = keyof typeof VISUAL_PARAM_SCHEMAS;
export type CycleParams = z.infer<typeof cycleParamsSchema>;
export type LabeledShapeParams = z.infer<typeof labeledShapeParamsSchema>;
export type BarChartParams = z.infer<typeof barChartParamsSchema>;
export type VennParams = z.infer<typeof vennParamsSchema>;
export type NumberLineParams = z.infer<typeof numberLineParamsSchema>;
export type Scene3dParams = z.infer<typeof scene3dParamsSchema>;

/** Validated params, or the reasons they cannot be drawn. Kinds without a schema pass through. */
export function visualParamProblems(kind: string, params: unknown): string[] {
  if (kind === "illustration") {
    const check = sanitizeIllustration((params as { svg?: unknown } | null)?.svg);
    // Spec 2026-10-05: a kliens a hibás szám-attribútumot elhagyja, de új modellkimenetet a kapu visszaküld javításra.
    const attrProblems = check.ok && check.attrFixes.length ? [`érvénytelen szám-attribútum (a böngésző nem rajzolja): ${check.attrFixes.join(", ").slice(0, 160)}`] : [];
    return (check.ok ? [...attrProblems, ...illustrationLayoutProblems(check.svg)] : check.problems).map((p) => `illustration.svg: ${p}`);
  }
  const schema = (VISUAL_PARAM_SCHEMAS as Record<string, z.ZodTypeAny>)[kind];
  if (!schema) return [];
  const parsed = schema.safeParse(params);
  return parsed.success ? [] : parsed.error.issues.map((i) => `${kind}.${i.path.join(".") || "params"}: ${i.message}`);
}


export function parseVisualParams<K extends VisualParamKind>(kind: K, params: unknown): z.infer<(typeof VISUAL_PARAM_SCHEMAS)[K]> | null {
  const parsed = VISUAL_PARAM_SCHEMAS[kind].safeParse(params);
  return parsed.success ? parsed.data as z.infer<(typeof VISUAL_PARAM_SCHEMAS)[K]> : null;
}

/** A holdfázis megvilágított részének SVG-útvonala (cx, cy, r körül). Tiszta függvény, tesztelhető. */
export function moonLitPath(cx: number, cy: number, r: number, lit: number, waxing: boolean): string {
  if (lit <= 0.001) return "";
  if (lit >= 0.999) return `M${cx} ${cy - r} A${r} ${r} 0 1 1 ${cx} ${cy + r} A${r} ${r} 0 1 1 ${cx} ${cy - r} Z`;
  const rx = Math.abs(1 - 2 * lit) * r;
  // Lit limb: the half on the lit side (waxing → right, from top to bottom clockwise).
  const limbSweep = waxing ? 1 : 0;
  // Terminator from bottom back to top: crescent bulges toward the lit side, gibbous away from it.
  const crescent = lit < 0.5;
  const termSweep = waxing ? (crescent ? 0 : 1) : (crescent ? 1 : 0);
  const f = (n: number) => Math.round(n * 100) / 100;
  return `M${f(cx)} ${f(cy - r)} A${f(r)} ${f(r)} 0 0 ${limbSweep} ${f(cx)} ${f(cy + r)} A${f(rx)} ${f(r)} 0 0 ${termSweep} ${f(cx)} ${f(cy - r)} Z`;
}

/**
 * Az ábrafajták paraméter-szerződése a promptokhoz (szerző, ábrakészítő, javító). Egy helyen, hogy a
 * modell ugyanazt az alakot kapja, amelyet a rajzoló és a kapu elfogad.
 */
export const VISUAL_PARAMS_CONTRACT = [
  "MAGYARÁZÓ ÁBRA: az ábra a fogalmat MUTASSA (tárgy, viszony, változás, arány, alak), ne a szöveget ismételje. A caption csak azt ígérje, amit a rajz ténylegesen mutat.",
  'cycle — körforgás/fázisok (holdfázisok, víz körforgása, évszakok): {"center"?:"Föld","phases":[{"label":"Újhold","note"?:"rövid magyarázat","moon"?:0,"waxing"?:true}]} 3–12 fázis; "moon" = a Hold megvilágított része 0–1 (0 újhold, 0.5 negyed, 1 telihold), "waxing" true = növő (jobb oldalt világos).',
  'labeledShape — címkézett alakzat méretekkel: {"shape":"rectangle"|"square"|"triangle"|"circle"|"cuboid","width"?,"height"?,"depth"?,"radius"?,"unit"?:"cm","vertices"?:["A","B","C"],"layers"?:6,"note"?}; szám = arányos rajz, szöveg = felirat. rectangle: width+height; square: width; triangle: width (alap)+height (magasság); circle: radius; cuboid: width+height+depth (+layers a kiskockás rétegekhez).',
  'barChart — mennyiségek összehasonlítása: {"bars":[{"label":"1. bolt","value":500}],"unit"?:"Ft/kg","average"?:true} 2–10 oszlop; average true = átlagvonal.',
  'venn — halmazok: {"sets":["kék kabát","kék sapka"],"regions"?:{"A":7,"B":8,"AB":15,"none":0},"universe"?:"30 fős osztály"} 2–3 halmaz; tartomány: A, B, C, AB, AC, BC, ABC, none.',
  'numberLine — számegyenes: {"from":1400,"to":1600,"step"?:50,"highlightTo"?,"marks"?:[{"value":1452,"label":"1452"}],"jumps"?:[{"from":1452,"to":1500,"label":"kerekítés"}]} legfeljebb 40 osztás.',
  'illustration — szabad SVG-rajz, CSAK ha a fenti fajták nem mutatják a lényeget (pl. Stonehenge kőkörei, egy sejt részei, a Nap–Föld–Hold helyzete): {"svg":"<svg viewBox=\\"0 0 800 520\\" xmlns=\\"http://www.w3.org/2000/svg\\">…</svg>"}. Csak alap alakzatok (path, circle, ellipse, rect, line, polyline, polygon), text/tspan, g, defs, linearGradient/radialGradient, marker; nincs style, script, kép, link. A rajz világos papíron (#f8fafc) jelenik meg minden témában: szabad felirat és vonal #0f172a; kitöltött alakzaton a felirat explicit, kontrasztos színű (világos kitöltésen #0f172a, sötéten #ffffff), currentColor nélkül; kitöltés közepes telítettségű szín. Minden felirat szava szerepeljen a leckében; font-size ≥ 32 a viewBox 800 szélességénél (arányosan: szélesség/25; a program telefonszélességre méri); a feliratok ne fedjék egymást (sortávolság ≥ 1,3 × betűméret, becsült szélesség ≈ 0,55 × betűméret × betűszám), ne lógjanak ki a viewBoxból; transform nélkül; ≤ 30 000 karakter.',
  'scene3d — forgatható 3D-jelenet, ha TÉRBELI forma vagy elrendezés a lényeg (épület és részei, táj folyókkal, egymáshoz viszonyított helyek): {"objects":[{"shape":"stairs","at":[0,0,0],"size":[6,4,6],"steps":4,"color":"#d98c4a","label":"zikkurat"},{"shape":"box","at":[0,4,0],"size":[1.4,1,1.4],"color":"#f1e3c6","label":"szentély"},{"shape":"river","at":[0,0,0],"points":[[-8,-6],[-5,0],[-7,6]],"width":1.2,"color":"#3b82c4","label":"Tigris"}],"labels"?:[{"text":"…","at":[x,y,z]}],"ground"?:"#e6c98f","view"?:"iso"}. shape: box|cylinder|cone|sphere|stairs|plane|river; at = talppont [x,y,z] −10…10 (y felfelé, a talaj y=0); size = [szélesség, magasság, mélység] 0.05–20 (river-nél nem kell); stairs: 2–8 felfelé kisebbedő szint; river: points [x,z] 2–12 pont. Szín #rrggbb; ≤ 40 objektum; legfeljebb 8 felirat összesen; minden felirat szava a leckéből.',
  'timeline — {"events":["i. e. 776: első olimpia","1000: István koronázása"]} (≥ 2 esemény, időrendben). process — {"steps":["…","…"]} CSAK valódi eljárásra (2–8 lépés), SOHA nem a példa lépéseinek szó szerinti ismétlésére.',
].join("\n");

/**
 * TGM S3a-1a (docs/specs/2026-11-29-tgm-s3a1a-forras-fajtak-hirdetese.md): one valid example per source-visual kind. The contract
 * below embeds them verbatim and a test parses each one with the strict renderer schema, so the shape the model is shown is always
 * a shape the renderer accepts (independent review B1: never advertise a kind without its shape).
 */
const EXAMPLE_SVG = '<svg viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg"><circle cx="40" cy="40" r="20" fill="#f4b942"/><text x="70" y="45" font-size="14">Nap</text></svg>';
export const SOURCE_VISUAL_PARAM_EXAMPLES = {
  table: { caption: "Hosszúság-mértékegységek", headers: ["mm", "cm", "dm"], rows: [["10", "1", "0,1"], ["100", "10", "1"]], headerTones: ["a", "b", "c"] },
  ruleBox: { tone: "rule", heading: "Jegyezd meg!", items: ["1 cm = 10 mm", "1 dm = 10 cm"] },
  compareCards: { cards: [{ title: "Páros szám", tone: "a", lines: ["2-vel osztható"], example: "4, 10" }, { title: "Páratlan szám", tone: "b", lines: ["2-vel osztva 1 a maradék"] }] },
  decisionTree: { root: { text: "Osztható 2-vel?", branches: [{ label: "igen", node: { text: "páros" } }, { label: "nem", node: { text: "páratlan" } }] } },
  pictureCards: { cards: [{ label: "Nap", svg: EXAMPLE_SVG, caption: "A Nap világít." }, { label: "Hold", svg: EXAMPLE_SVG.replace("Nap", "Hold") }] },
} as const;
const ex = (kind: keyof typeof SOURCE_VISUAL_PARAM_EXAMPLES) => JSON.stringify(SOURCE_VISUAL_PARAM_EXAMPLES[kind]);

/**
 * The parameter shapes of the source-visual kinds (S2a/S2b renderers) for the producer prompts — sent ONLY with a drawable source
 * inventory (`visualParamsContract(true)`). Rules from the S2a reviews: no `**bold**` inside cells / items / card lines (J8, the
 * renderer draws them as raw text); split a big table (J11, phone height); a source table longer than `SOURCE_TABLE_BLOCK_ROWS`
 * goes into several blocks with the same `sourceVisualId` (the coverage gate adds the referencing blocks up).
 */
export const SOURCE_VISUAL_PARAMS_CONTRACT = [
  "A FORRÁS ÁBRÁINAK FAJTÁI (a forrás vizuális leltárának tételeihez; a blokk/ábra sourceVisualId mezője a tétel id-je):",
  `table — táblázat: ${ex("table")} 1–8 oszlop, fejléc ≤ 80, cella ≤ 120 karakter; MINDEN sor pontosan annyi cellás, ahány oszlopos a fejléc (üres cella: ""); legfeljebb ${SOURCE_TABLE_BLOCK_ROWS} sor egy blokkban — a hosszabb forrástáblát bontsd több table blokkra UGYANAZZAL a sourceVisualId-val, mindegyikben a fejléccel; headerTones oszloponként egy tónus (a|b|c|neutral).`,
  `ruleBox — szabály / figyelem / tipp doboz: ${ex("ruleBox")} tone: rule|warning|tip; 1–8 pont, pontonként ≤ 240 karakter.`,
  `compareCards — 2–3 összehasonlító kártya egymás mellett: ${ex("compareCards")} kártyánként 1–8 sor (≤ 200 karakter), cím ≤ 80, példa ≤ 160.`,
  `decisionTree — döntési fa: ${ex("decisionTree")} legfeljebb 3 szint, csomópontonként 2–4 ág, összesen legfeljebb 13 csomópont; csomópont ≤ 160, ágfelirat ≤ 60 karakter; a levélnek nincs branches mezője.`,
  `pictureCards — 2–8 képes kártya: ${ex("pictureCards")} kártyánként felirat ≤ 60, egyszerű SVG-rajz (≤ 6000 karakter, felirattal), képaláírás ≤ 120, példa ≤ 160.`,
  "A táblázat celláiban, a doboz pontjaiban és a kártyák soraiban NINCS **kiemelés** jelölés (a csillagok betűre megjelennének) — sima szöveg.",
  "Nagy tábla (sok oszlop és hosszú cellák) helyett több kisebb táblát vagy kártyát adj: a széles, hosszú cellás tábla telefonon nagyon magas és nehezen olvasható.",
].join("\n");

/**
 * TGM S6c-2b (docs/specs/2026-11-29-tgm-s6c2b-abrak-prompt.md): the strict shapes of the four variety kinds — the limits of the
 * S6c-2a renderers (`shared/variety-visual-layout.ts`). A SEPARATE table, not `VISUAL_PARAM_SCHEMAS`: that one is applied by
 * `visualParamProblems` regardless of the flag, so adding them there would change production with the variety flag off. Here they
 * guard the contract examples (a test parses each example), so the model is only ever shown a shape the renderer draws.
 */
const SENTENCE_PART = /^\[[^\]]{1,24}\] \S/u;
export const fractionParamsSchema = z.object({
  numerator: z.number().int().min(0).max(120),
  denominator: z.number().int().min(1).max(FRACTION_MAX_DENOMINATOR),
}).strict();
export const mapParamsSchema = z.object({
  spots: z.array(z.object({ label: label(40), x: z.number().min(0).max(100), y: z.number().min(0).max(100) }).strict()).min(1).max(MAP_MAX_SPOTS),
}).strict();
export const wordBuilderParamsSchema = z.object({ parts: z.array(label(24)).min(2).max(WORD_MAX_PARTS), result: label(40).optional() }).strict();
export const sentencePartsParamsSchema = z.object({
  parts: z.array(label(80).refine((s) => SENTENCE_PART.test(s), "\"[szerep] szöveg\" alak kell")).min(2).max(SENTENCE_MAX_PARTS),
}).strict();
export const VARIETY_VISUAL_PARAM_SCHEMAS = {
  fraction: fractionParamsSchema,
  map: mapParamsSchema,
  wordBuilder: wordBuilderParamsSchema,
  sentenceParts: sentencePartsParamsSchema,
} as const;

export const VARIETY_VISUAL_PARAM_EXAMPLES = {
  fraction: { numerator: 3, denominator: 4 },
  map: { spots: [{ label: "Buda", x: 40, y: 45 }, { label: "Pest", x: 60, y: 45 }, { label: "Esztergom", x: 30, y: 15 }] },
  wordBuilder: { parts: ["kéz", "-vel"], result: "kézzel" },
  sentenceParts: { parts: ["[alany] A macska", "[állítmány] alszik", "[határozó] a kályha mellett"] },
} as const;
const vex = (kind: keyof typeof VARIETY_VISUAL_PARAM_EXAMPLES) => JSON.stringify(VARIETY_VISUAL_PARAM_EXAMPLES[kind]);

/** The parameter shapes of the four variety kinds — sent ONLY when the run's lesson-variety flag is on (`visualParamsContract(_, true)`). */
export const VARIETY_VISUAL_PARAMS_CONTRACT = [
  "TOVÁBBI ÁBRAFAJTÁK (pontosan ezzel az alakkal; csak a leckében ténylegesen szereplő adattal):",
  `fraction — tört körcikkekkel és sávokkal: ${vex("fraction")} numerator (számláló) 0–120, denominator (nevező) 1–${FRACTION_MAX_DENOMINATOR} egész szám; áltört (pl. 17/4) is lehet — a program mutatja az egészeket és a maradékot.`,
  `map — vázlatos térkép számozott helyekkel és jelmagyarázattal: ${vex("map")} 1–${MAP_MAX_SPOTS} hely, felirat ≤ 40 karakter; x és y a térképdoboz százalékában (0–100, x balról, y felülről), a valódi elhelyezkedés szerint (észak felül).`,
  `wordBuilder — szóépítés szórészekből: ${vex("wordBuilder")} 2–${WORD_MAX_PARTS} szórész (≤ 24 karakter); a result az összeolvasott szó HELYES alakja (a program nem képez szót — az illeszkedést, hasonulást a result mutassa); result nélkül nincs összeolvasott szó.`,
  `sentenceParts — mondatrészek színkóddal: ${vex("sentenceParts")} 2–${SENTENCE_MAX_PARTS} elem, mindegyik "[szerep] szöveg" alakú (szerep ≤ 24, elem ≤ 80 karakter); azonos szerep azonos színt kap; a részek együtt a teljes mondatot adják.`,
].join("\n");

/**
 * The parameter contract of one run. OFF (no drawable source inventory, variety off) → exactly `VISUAL_PARAMS_CONTRACT`
 * (byte-identical prompts); S6c-2b: the variety shapes join only with the run's variety flag on.
 */
export function visualParamsContract(sourceVisuals: boolean, variety = false): string {
  return [VISUAL_PARAMS_CONTRACT, ...(variety ? [VARIETY_VISUAL_PARAMS_CONTRACT] : []), ...(sourceVisuals ? [SOURCE_VISUAL_PARAMS_CONTRACT] : [])].join("\n");
}

/**
 * Spec 2026-09-24 (élő mérés, „időszámítás” lecke): a címke-őr (grounding.blockText) animate blokknál csak
 * a captiont és a process lépéseit látta — az új fajták KIRAJZOLT szövegét (idővonal-események, fázisnevek,
 * halmaznevek, illusztráció-feliratok) nem, ezért 8 fogalomcímkét levett és egy ábra kiesett. Ez a függvény
 * pontosan azt a szöveget adja vissza, amit a rajzoló megjelenít — a rejtett metaadat továbbra sem bizonyíték.
 */
export function renderedVisualTexts(animKind: string, params: unknown): string[] {
  const p = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const str = (v: unknown) => (typeof v === "string" ? [v] : []);
  const field = (v: unknown, key: string) => (Array.isArray(v) ? v.flatMap((x) => (x && typeof x === "object" ? str((x as Record<string, unknown>)[key]) : [])) : []);
  switch (animKind) {
    case "process": return strings(p.steps);
    case "timeline": return strings(p.events);
    case "wordBuilder":
    case "sentenceParts": return strings(p.parts);
    case "map": return field(p.spots, "label");
    case "cycle": return [...str(p.center), ...field(p.phases, "label"), ...field(p.phases, "note")];
    case "barChart": return [...field(p.bars, "label"), ...str(p.unit)];
    case "venn": return [...strings(p.sets), ...str(p.universe), ...Object.values((p.regions ?? {}) as Record<string, unknown>).filter((v): v is string => typeof v === "string")];
    case "numberLine": return [...field(p.marks, "label"), ...field(p.jumps, "label")];
    case "labeledShape": return [...["width", "height", "depth", "radius"].flatMap((k) => str(p[k])), ...str(p.note)];
    case "illustration": { const check = sanitizeIllustration(p.svg); return check.ok ? check.labels : []; }
    case "scene3d": return [...field(p.objects, "label"), ...field(p.labels, "text")];
    // S2a: minden kirajzolt szöveg — felirat, fejléc, cella; cím, pont; kártyacím, sor, példa (az üres cella nem szöveg).
    case "table": return [...str(p.caption), ...strings(p.headers), ...(Array.isArray(p.rows) ? p.rows.flatMap(strings) : [])].filter((t) => t.trim());
    case "ruleBox": return [...str(p.heading), ...strings(p.items)];
    case "compareCards": return Array.isArray(p.cards) ? p.cards.flatMap((c) => (c && typeof c === "object" ? [...str((c as Record<string, unknown>).title), ...strings((c as Record<string, unknown>).lines), ...str((c as Record<string, unknown>).example)] : [])) : [];
    // S2b-1: a csomópontok szövege és az ágfeliratok (bejárási sorrendben); a kártya felirata, aláírása, példája és a rajz feliratai.
    // Review #533 (Copilot): a bejárás a korlátos olvasón megy (`readDecisionTreeParams`: mélység- és csomópontkeret) — nyers, nagyon
    // mély sérült fa sem okoz veremtúlcsordulást; az érvényes fa szövegsorrendje változatlan (gyökér, ágfelirat, csomópont).
    case "decisionTree": {
      const tree = readDecisionTreeParams(p);
      const walk = (n: DecisionTreeVisualNode): string[] => [...str(n.text), ...(n.branches ?? []).flatMap((b) => [...str(b.label), ...walk(b.node)])];
      return tree ? walk(tree.root) : [];
    }
    case "pictureCards": return Array.isArray(p.cards) ? p.cards.flatMap((c) => { const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>; const check = sanitizeIllustration(o.svg); return [...str(o.label), ...str(o.caption), ...str(o.example), ...(check.ok ? check.labels : [])]; }) : [];
    default: return [];
  }
}
