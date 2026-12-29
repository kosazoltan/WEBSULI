import { z } from "zod";
import { DESIGN_THEME_IDS } from "./lesson-design";
import { CLIP_FORBIDDEN_TEXT, CLIP_SELF_INTRO, clip2Schema, numbersOf } from "./lesson-clip";
import { CLIP_FAMILIES, clipVariantById, type ClipFamily } from "./clip-variants";
import { movieClipSchema } from "./lesson-movie";

/**
 * KISFILM-KODBOL K1 (docs/specs/2026-11-30-kisfilm-kodbol.md): a kódos (Three.js) kisfilm jelenet-DSL-je — a modell kimenete és
 * a lejátszó bemenete. A modell SOHA nem ír futtatható kódot: csak ezt a szigorú (ismeretlen mezőt elutasító) JSON-t, amelynek minden
 * szövege sima szöveg, minden száma véges, minden listája korlátos. A lejátszó a szövegeket vászonra rajzolja (nem HTML-ként).
 */
/**
 * A tanító ív (tulajdonosi döntés 2026-11-30, jóváhagyott v3 forgatókönyv): kérdés → fogalmak → szabály → miért → bizonyítás →
 * kidolgozott példa → egyszerűsítés / legegyszerűbb alak → gyakori hiba → összefoglaló. A lépések ebben a sorrendben követik
 * egymást (egy szerep többször is állhat, pl. két példa); a bizonyítás és az egyszerűsítés elhagyható, a többi kötelező.
 */
export const CODE_CLIP_ROLES = ["hook", "terms", "rule", "why", "proof", "example", "simplify", "mistake", "recap"] as const;
export type CodeClipRole = (typeof CODE_CLIP_ROLES)[number];
export const CODE_CLIP_REQUIRED_ROLES: readonly CodeClipRole[] = ["hook", "terms", "rule", "why", "example", "mistake", "recap"];

/** Lépésszám és hossz-plafonok családonként. A kisfilm legfeljebb 110 mp (tulajdonosi utasítás 2026-12-12 #394; a mesélő-tempó célja 73 s marad). */
export const CODE_CLIP_LIMITS = {
  steps: [7, 10] as const,
  sayMin: 12,
  say: { play: 100, studio: 130, cinema: 140 } satisfies Record<ClipFamily, number>,
  // K5 (mérve): 1000 karakter = 88 s nyers hang; 900 ≈ 79 s → ×1,08 tempóval 73 s, a ×1,18-as plafonon belül (a 75 s-os hangkapu tart).
  total: { play: 700, studio: 900, cinema: 900 } satisfies Record<ClipFamily, number>,
  // Tulajdonosi utasítás 2026-12-12 (#394, felülírja a 75 s / nyelvi 90 s bontást): minden kódos kisfilm legfeljebb 110 s.
  totalMs: 110_000,
} as const;

const SAY_HARD_MAX = 240;
// Vezérlőkarakter (sortörés és tab kivételével) nem kerülhet a szövegbe.
const hasControl = (s: string): boolean => [...s].some((c) => { const n = c.charCodeAt(0); return (n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 127; });
const text = (max: number) => z.string().trim().min(1).max(max).refine((s) => !hasControl(s), "vezérlőkarakter");
const num = z.number().finite().min(-1_000_000).max(1_000_000);
const mediaId = z.string().regex(/^[a-f0-9]{32}$/);

export const codeVisualSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("title"), text: text(70), kicker: text(40).optional() }).strict(),
  z.object({ kind: z.literal("statement"), text: text(120), highlight: text(40).optional() }).strict(),
  z.object({ kind: z.literal("formula"), parts: z.array(z.object({ t: text(28), note: text(44).optional() }).strict()).min(1).max(4) }).strict(),
  z.object({ kind: z.literal("equation"), lines: z.array(text(40)).min(1).max(5), result: text(28).optional() }).strict(),
  z.object({ kind: z.literal("steps"), items: z.array(text(70)).min(2).max(4) }).strict(),
  z.object({ kind: z.literal("compare"), left: text(44), right: text(44), verdict: text(70).optional() }).strict(),
  z.object({ kind: z.literal("mistake"), wrong: text(60), right: text(60), why: text(80).optional() }).strict(),
  z.object({ kind: z.literal("bars"), items: z.array(z.object({ label: text(20), value: num }).strict()).min(2).max(6), unit: text(12).optional() }).strict(),
  z.object({ kind: z.literal("fraction"), num: z.number().int().min(0).max(24), den: z.number().int().min(1).max(24), label: text(40).optional() }).strict(),
  z.object({ kind: z.literal("numberLine"), from: num, to: num, marks: z.array(z.object({ value: num, label: text(16).optional() }).strict()).min(1).max(6) }).strict(),
  z.object({ kind: z.literal("groups"), groups: z.array(z.object({ count: z.number().int().min(1).max(12), label: text(20) }).strict()).min(1).max(4) }).strict(),
  z.object({ kind: z.literal("timeline"), events: z.array(z.object({ when: text(16), label: text(30) }).strict()).min(2).max(5) }).strict(),
  z.object({ kind: z.literal("cycle"), items: z.array(text(24)).min(3).max(5) }).strict(),
  z.object({ kind: z.literal("recap"), bullets: z.array(text(60)).min(2).max(4) }).strict(),
]);
export type CodeVisual = z.infer<typeof codeVisualSchema>;
export const CODE_VISUAL_KINDS = codeVisualSchema.options.map((o) => o.shape.kind.value);

const draftStep = z.object({
  role: z.enum(CODE_CLIP_ROLES),
  /** Az elmondott mondat (sima magyar szöveg, számjegy megengedett — a hangmodell kiolvasva kapja) — egyben a felirat. */
  say: z.string().trim().min(CODE_CLIP_LIMITS.sayMin).max(SAY_HARD_MAX).refine((s) => !hasControl(s), "vezérlőkarakter"),
  visual: codeVisualSchema,
  /** KISFILM-NYELVI-NATIV-HANG: foreign-language segments of `say` (character spans) — read by a native voice; language lessons only. */
  langSpans: z.array(z.object({ from: z.number().int().min(0).max(SAY_HARD_MAX), to: z.number().int().min(1).max(SAY_HARD_MAX), lang: z.string().regex(/^[a-z]{2}$/) }).strict()).min(1).max(16).optional(),
}).strict();

/** A forgatókönyvíró (modell) kimenete: cím + 7–10 tanító lépés ábrával. Hang, időzítés, változat nélkül (azt a szerver adja). */
export const codeClipDraftSchema = z.object({
  title: text(120),
  steps: z.array(draftStep).min(CODE_CLIP_LIMITS.steps[0]).max(CODE_CLIP_LIMITS.steps[1]),
}).strict();
export type CodeClipDraft = z.infer<typeof codeClipDraftSchema>;

export const codeClipStepSchema = draftStep.extend({
  audio: mediaId.optional(),
  /** A lépés hangjának hossza ezredmásodpercben — a felirat és az ábra ütemezéséhez. */
  ms: z.number().int().min(500).max(60_000).optional(),
  /** Mért szó-időpontok a lépés hangjában (a hangkapu átiratából, ha a szolgáltató ad szóidőt) — pontosabb a becslésnél. */
  words: z.array(z.object({ w: text(40), t: z.number().int().min(0).max(60_000) }).strict()).max(120).optional(),
}).strict();
export type CodeClipStep = z.infer<typeof codeClipStepSchema>;

export const codeClipSchema = z.object({
  v: z.literal(3),
  kind: z.literal("code"),
  band: z.enum(DESIGN_THEME_IDS),
  family: z.enum(CLIP_FAMILIES),
  variant: z.string().regex(/^[a-z0-9-]{3,40}$/),
  title: text(120),
  steps: z.array(codeClipStepSchema).min(CODE_CLIP_LIMITS.steps[0]).max(CODE_CLIP_LIMITS.steps[1]),
  /** A fejezet korábbi (videós) kisfilmje — megmarad, így a médiája sem lesz árva. */
  fallback: clip2Schema.optional(),
}).strict().superRefine((clip, ctx) => {
  const variant = clipVariantById(clip.variant);
  if (!variant) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["variant"], message: "Ismeretlen grafikai változat." });
  else if (variant.family !== clip.family) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["variant"], message: "A változat nem ennek a korosztálynak készült." });
  for (const problem of codeClipStructureProblems(clip, clip.family)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: problem });
  const ms = clip.steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
  const max = codeClipMaxMs(clip);
  if (ms > max) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: `A kisfilm legfeljebb ${max / 1000} mp lehet (most ${Math.round(ms / 1000)} mp).` });
});
export type CodeClip = z.infer<typeof codeClipSchema>;
/** A kisfilm hosszkorlátja (tulajdonosi utasítás 2026-12-12 #394: egységesen 110 s, nyelvi és nem nyelvi kisfilmre is). */
export function codeClipMaxMs(_clip: { steps: ReadonlyArray<{ langSpans?: ReadonlyArray<unknown> }> }): number {
  return CODE_CLIP_LIMITS.totalMs;
}

/** Kiszolgált kisfilm: v2 (videós), v3 (kódos ábra) vagy v5 (vegyes videófilm, F24). A kliens és a szerver ugyanezzel szűr. */
export const servedClipSchema = z.union([clip2Schema, codeClipSchema, movieClipSchema]);
export const isCodeClip = (clip: { v: number }): clip is CodeClip => clip.v === 3;

const VISUAL_ROLE: Partial<Record<CodeVisual["kind"], CodeClipRole>> = { title: "hook", recap: "recap", mistake: "mistake" };

/** Szerkezeti kapuk (a tanító ív): a kötelező szerepek a megadott sorrendben, nyitány címmel, összefoglaló a végén, hossz-plafonok. */
export function codeClipStructureProblems(clip: { steps: ReadonlyArray<{ role: CodeClipRole; say: string; visual: CodeVisual }> }, family: ClipFamily): string[] {
  const problems: string[] = [];
  const { steps } = clip;
  const roles = steps.map((s) => s.role);
  if (roles[0] !== "hook" || steps[0]?.visual.kind !== "title") problems.push("Az első lépés a nyitány (role: \"hook\") legyen, a kisfilm címével (visual.kind: \"title\").");
  if (roles[roles.length - 1] !== "recap" || steps[steps.length - 1]?.visual.kind !== "recap") problems.push("Az utolsó lépés az összefoglaló (role: \"recap\", visual.kind: \"recap\") legyen.");
  if (roles.filter((r) => r === "hook").length > 1 || roles.filter((r) => r === "recap").length > 1) problems.push("Nyitány és összefoglaló csak egyszer szerepelhet.");
  const missing = CODE_CLIP_REQUIRED_ROLES.filter((r) => !roles.includes(r));
  if (missing.length) problems.push(`Hiányzó tanító lépés(ek): ${missing.map((r) => `"${r}"`).join(", ")} (kérdés → fogalmak → szabály → miért → kidolgozott példa → gyakori hiba → összefoglaló).`);
  const rank = (r: CodeClipRole) => CODE_CLIP_ROLES.indexOf(r);
  const back = roles.findIndex((r, i) => i > 0 && rank(r) < rank(roles[i - 1]));
  if (back > 0) problems.push(`A lépések sorrendje: ${CODE_CLIP_ROLES.join(" → ")}; a(z) ${back + 1}. lépés ("${roles[back]}") a "${roles[back - 1]}" után nem állhat.`);
  steps.forEach((step, i) => {
    const owner = VISUAL_ROLE[step.visual.kind];
    if (owner && owner !== step.role) problems.push(`A(z) ${i + 1}. lépés "${step.visual.kind}" ábrája csak "${owner}" szerepű lépésben állhat.`);
    if (step.visual.kind === "fraction" && step.visual.num > step.visual.den) problems.push(`A(z) ${i + 1}. lépés törtábrája csak valódi tört lehet (számláló ≤ nevező).`);
    if (step.visual.kind === "numberLine") {
      const { from, to, marks } = step.visual;
      if (!(from < to)) problems.push(`A(z) ${i + 1}. lépés számegyenesén a kezdet kisebb legyen a végnél.`);
      else if (marks.some((m) => m.value < from || m.value > to)) problems.push(`A(z) ${i + 1}. lépés számegyenesének jelölései a tartományon belül álljanak.`);
    }
  });
  problems.push(...codeClipSayLengthProblems(steps, family));
  steps.forEach((step, i) => {
    const spans = (step as { langSpans?: ReadonlyArray<{ from: number; to: number }> }).langSpans ?? [];
    if (spans.some((s, j) => s.from >= s.to || s.to > step.say.length || (j > 0 && s.from < spans[j - 1].to) || !step.say.slice(s.from, s.to).trim())) problems.push(`A(z) ${i + 1}. lépés idegen nyelvű szakaszai hibásak.`);
  });
  return problems;
}

/** The say-length caps (per step and total). Separate so the server repair round can name them even when the schema failed. */
export function codeClipSayLengthProblems(steps: ReadonlyArray<{ say: string }>, family: ClipFamily): string[] {
  const problems: string[] = [];
  const sayMax = CODE_CLIP_LIMITS.say[family];
  steps.forEach((step, i) => { if (step.say.length > sayMax) problems.push(`A(z) ${i + 1}. lépés szövege legfeljebb ${sayMax} karakter lehet (most ${step.say.length}).`); });
  const total = steps.reduce((sum, s) => sum + s.say.length, 0);
  if (total > CODE_CLIP_LIMITS.total[family]) problems.push(`Az elmondott szöveg összesen legfeljebb ${CODE_CLIP_LIMITS.total[family]} karakter lehet (most ${total}).`);
  return problems;
}

/** Az ábra képernyőre kerülő szövegelemei a felfedés sorrendjében (egy elem = egy felfedési pillanat). */
export function visualItems(visual: CodeVisual): string[] {
  switch (visual.kind) {
    case "title": return [visual.text, ...(visual.kicker ? [visual.kicker] : [])];
    case "statement": return [visual.text];
    case "formula": return visual.parts.map((p) => p.t);
    case "equation": return [...visual.lines, ...(visual.result ? [visual.result] : [])];
    case "steps": return [...visual.items];
    case "compare": return [visual.left, visual.right, ...(visual.verdict ? [visual.verdict] : [])];
    case "mistake": return [visual.wrong, visual.right, ...(visual.why ? [visual.why] : [])];
    case "bars": return visual.items.map((b) => b.label);
    case "fraction": return [`${visual.num}/${visual.den}`];
    case "numberLine": return visual.marks.map((m) => m.label ?? String(m.value));
    case "groups": return visual.groups.map((g) => g.label);
    case "timeline": return visual.events.map((e) => e.label);
    case "cycle": return [...visual.items];
    case "recap": return [...visual.bullets];
  }
}

/** Az ábra minden szövege és száma (a tartalmi kapukhoz). */
function visualTexts(visual: CodeVisual): string[] {
  const extra: string[] = [];
  if (visual.kind === "formula") visual.parts.forEach((p) => { if (p.note) extra.push(p.note); });
  if (visual.kind === "statement" && visual.highlight) extra.push(visual.highlight);
  if (visual.kind === "bars") { visual.items.forEach((b) => extra.push(String(b.value))); if (visual.unit) extra.push(visual.unit); }
  if (visual.kind === "fraction" && visual.label) extra.push(visual.label);
  if (visual.kind === "numberLine") extra.push(String(visual.from), String(visual.to), ...visual.marks.map((m) => String(m.value)));
  if (visual.kind === "groups") extra.push(...visual.groups.map((g) => String(g.count)));
  if (visual.kind === "timeline") extra.push(...visual.events.map((e) => e.when));
  return [...visualItems(visual), ...extra];
}

export function codeClipTexts(clip: { title: string; steps: ReadonlyArray<{ say: string; visual: CodeVisual }> }): string[] {
  return [clip.title, ...clip.steps.flatMap((s) => [s.say, ...visualTexts(s.visual)])];
}

/**
 * A forgatókönyv összes kapuja: szerkezet (tanító ív, hossz) + tartalom (csak a fejezet számai — az ábrán is; nincs HTML, markdown,
 * webcím; nincs bemutatkozás; a sorszám és a relációjel a kimondott szövegben szavakkal). Üres lista: rendben.
 */
export function codeClipProblems(draft: CodeClipDraft, family: ClipFamily, source: string, heading: string): string[] {
  const problems = codeClipStructureProblems(draft, family);
  const known = new Set(numbersOf(`${heading}\n${source}`));
  // A fejezet törtjeinek tizedes értéke (3/4 → 0.75) is ismert: a számegyenes ezt jelöli.
  for (const m of `${heading}\n${source}`.matchAll(/(\d+)\s*\/\s*(\d+)/g)) if (Number(m[2]) > 0) known.add(String(Number(m[1]) / Number(m[2])));
  const texts = codeClipTexts(draft);
  const unknown = [...new Set(texts.flatMap(numbersOf))].filter((n) => !known.has(n) && !(n === "0" || n === "1"));
  if (unknown.length) problems.push(`Ezek a számok nem szerepelnek a fejezet szövegében: ${unknown.join(", ")}. Csak a fejezet számadatait használd.`);
  for (const [pattern, name] of CLIP_FORBIDDEN_TEXT) if (texts.some((t) => pattern.test(t))) problems.push(`A szövegekben nem lehet ${name}.`);
  draft.steps.forEach((step, i) => {
    if (CLIP_SELF_INTRO.test(step.say)) problems.push(`A(z) ${i + 1}. lépés: senki ne mutatkozzon be, és a mesélő se mutasson be senkit — kezdd rögtön a tartalommal.`);
    if (/\d\.\s*\p{Ll}/u.test(step.say)) problems.push(`A(z) ${i + 1}. lépés "say" szövegében a sorszámot szavakkal írd (pl. "második lépés").`);
    if (/[<>=]/.test(step.say)) problems.push(`A(z) ${i + 1}. lépés "say" szövegében a jelet szavakkal mondd ("kisebb, mint", "egyenlő") — a jel az ábrára kerül.`);
  });
  return problems;
}

const norm = (s: string) => s.normalize("NFC").toLocaleLowerCase("hu");
const WORD = /[\p{L}\p{N}]+/gu;

/**
 * Az ábra elemeinek megjelenési ideje (ezredmásodperc a lépés elejétől): minden elem akkor jelenik meg, amikor a narráció kimondja
 * az elem első jelentős (≥ 3 karakteres vagy számot tartalmazó) szavát. Ha van mért szóidő (`words`), az dönt (120 ms-mal előbb);
 * különben a karakterpozíció arányában, kicsit előbb (a szem megelőzi a fület). Ha a szó nem hangzik el, egyenletes eloszlás. A sor nem csökkenő, és minden érték a lépésen belül van.
 */
export function revealSchedule(step: { say: string; visual: CodeVisual; words?: ReadonlyArray<{ w: string; t: number }> }, ms: number): number[] {
  const items = visualItems(step.visual);
  const heard = step.words?.length ? step.words.flatMap((x) => (norm(x.w).match(WORD) ?? []).map((w) => ({ w, t: x.t }))) : null;
  const say = norm(step.say);
  const sayTokens = [...say.matchAll(WORD)].map((m) => ({ w: m[0], at: m.index ?? 0 }));
  const span = Math.max(500, ms);
  const lead = 250, end = span * 0.9;
  const even = (i: number) => Math.round(lead + ((end - lead) * i) / Math.max(1, items.length));
  // Review #723: szám csak TELJES tokenként egyezik („3” ≠ „35”); szövegnél a szótő elég („negyedet” ~ „negyed”), legalább 3 betűvel.
  const same = (a: string, b: string) => (/\d/.test(a) || /\d/.test(b) ? a === b : Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));
  // A keresés az előző elem találata UTÁN folytatódik (ismétlődő szónál a későbbi kimondás számít), különben elölről.
  const find = <T extends { w: string }>(list: readonly T[], words: readonly string[], from: number): number => {
    for (const start of [from, 0]) for (const w of words) { const k = list.findIndex((x, j) => j >= start && same(x.w, w)); if (k >= 0) return k; }
    return -1;
  };
  let last = 0, heardFrom = 0, sayFrom = 0;
  return items.map((item, i) => {
    const words = (norm(item).match(WORD) ?? []).filter((w) => w.length >= 3 || /\d/.test(w));
    let at = -1, measured = -1;
    if (heard) { const k = find(heard, words, heardFrom); if (k >= 0) { measured = heard[k].t; heardFrom = k + 1; } }
    if (measured < 0) { const k = find(sayTokens, words, sayFrom); if (k >= 0) { at = sayTokens[k].at; sayFrom = k + 1; } }
    const raw = measured >= 0 ? Math.max(0, measured - 120) : at >= 0 ? Math.max(0, (at / Math.max(1, say.length)) * span - lead) : even(i);
    const t = Math.round(Math.min(end, Math.max(last, i === 0 ? Math.min(raw, lead) : raw)));
    last = t;
    return t;
  });
}

/** Hang nélkül ennyi ideig áll egy lépés (a felirat elolvasható). */
export function silentStepMs(say: string): number {
  return Math.max(2500, say.length * 65);
}
