import { z } from "zod";
import { CLIP_FORBIDDEN_TEXT, numbersOf } from "./lesson-clip";
import { DESIGN_THEME_IDS } from "./lesson-design";

/**
 * F24 (docs/specs/2026-12-29-f24-videofilm.md): a vegyes videófilm közös szerződése. Jelenetenként egy elmondott mondat, egy mozgókép
 * (hiányában a kezdőkép lassú kameramozgással) és egy pontos, a lejátszó által kiírt felirat. A képen soha nincs szöveg.
 */
export const MOVIE_LIMITS = { scenes: [7, 10], keyScenes: 3, sayMin: 15, sayMax: 85, label: 44, totalMs: 90_000 } as const;

const plain = (max: number) => z.string().trim().min(1).max(max);
const mediaId = z.string().regex(/^[a-f0-9]{32}$/);
const span = z.object({ from: z.number().int().min(0).max(400), to: z.number().int().min(1).max(400), lang: z.string().regex(/^[a-z]{2}$/) }).strict();

const scene = z.object({
  say: z.string().trim().min(MOVIE_LIMITS.sayMin).max(MOVIE_LIMITS.sayMax),
  /** A képre kiírt pontos magyar felirat (szám, név, szakszó). */
  label: plain(MOVIE_LIMITS.label).nullish(),
  /** A kép rövid magyar leírása látássérülteknek. */
  alt: plain(170),
  langSpans: z.array(span).min(1).max(16).optional(),
});
export const movieDraftSchema = z.object({
  title: plain(90),
  /** A visszatérő szereplők állandó angol leírása, vagy üres. */
  cast: z.string().trim().max(500).default(""),
  scenes: z.array(scene.extend({
    image: z.string().trim().min(30).max(900), motion: z.string().trim().min(20).max(600),
    /** A visszatérő szereplő látszik-e a képen: ilyenkor az első ilyen kép a minta a többihez. */
    hero: z.boolean().default(false), key: z.boolean().default(false),
  })).min(MOVIE_LIMITS.scenes[0]).max(MOVIE_LIMITS.scenes[1]),
});
export type MovieDraft = z.infer<typeof movieDraftSchema>;

export const movieStepSchema = scene.extend({
  audio: mediaId.optional(), ms: z.number().int().min(500).max(60_000).optional(),
  image: mediaId, video: mediaId.optional(), key: z.boolean(),
});
export type MovieStep = z.infer<typeof movieStepSchema>;
export const movieClipSchema = z.object({
  v: z.literal(5), kind: z.literal("movie"), band: z.enum(DESIGN_THEME_IDS), title: plain(90),
  steps: z.array(movieStepSchema).min(MOVIE_LIMITS.scenes[0]).max(MOVIE_LIMITS.scenes[1]),
}).strict().superRefine((clip, ctx) => {
  const ms = clip.steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
  if (ms > MOVIE_LIMITS.totalMs) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["steps"], message: `A kisfilm legfeljebb ${MOVIE_LIMITS.totalMs / 1000} mp lehet (most ${Math.round(ms / 1000)} mp).` });
});
export type MovieClip = z.infer<typeof movieClipSchema>;
export const isMovieClip = (clip: { v: number }): clip is MovieClip => clip.v === 5;

/** Pontosan `keyScenes` kulcsjelenet: a modell jelöléseiből az elsők, hiánynál a legkorábbi jelöletlenek. Az ár így nem a modellen múlik. */
export function keyIndexes(scenes: ReadonlyArray<{ key?: boolean }>): number[] {
  const marked = scenes.flatMap((s, i) => (s.key ? [i] : [])), rest = scenes.flatMap((s, i) => (s.key ? [] : [i]));
  return [...marked, ...rest].slice(0, MOVIE_LIMITS.keyScenes).sort((a, b) => a - b);
}

/** Tartalmi kapuk: csak a fejezet számai, nincs jelölőnyelv vagy webcím, és nincs kétszer ugyanaz a mondat. */
export function movieProblems(draft: MovieDraft, source: string, heading: string): string[] {
  const problems: string[] = [], known = new Set(numbersOf(`${heading}\n${source}`.replace(/(\d)[ \u00a0\u202f](?=\d{3}\b)/g, "$1")));
  const texts = [draft.title, ...draft.scenes.flatMap((s) => [s.say, s.label ?? ""])];
  const unknown = [...new Set(texts.flatMap((t) => numbersOf(t.replace(/(\d)[ \u00a0\u202f](?=\d{3}\b)/g, "$1"))))].filter((n) => !known.has(n) && !(n.endsWith("000") && known.has(n.slice(0, -3))));
  if (unknown.length) problems.push(`Ezek a számok nem szerepelnek a fejezet szövegében: ${unknown.join(", ")}. Csak a fejezet számadatait használd.`);
  for (const [pattern, name] of CLIP_FORBIDDEN_TEXT) if (texts.some((t) => pattern.test(t))) problems.push(`A szövegekben nem lehet ${name}.`);
  draft.scenes.forEach((s, i) => { if (/\d/.test(s.say)) problems.push(`A(z) ${i + 1}. jelenet "say" szövegében a számot betűvel írd ki.`); });
  if (new Set(draft.scenes.map((s) => s.say.toLocaleLowerCase("hu"))).size < draft.scenes.length) problems.push("Két jelenet mondata azonos.");
  return problems;
}

/** Hang nélkül ennyi ideig áll egy jelenet (a felirat elolvasható). */
export const silentMovieMs = (say: string): number => Math.max(3000, say.length * 65);
/** A mozgókép tempója, hogy a mondat végéig kitartson; ennél lassabbnál az utolsó kocka áll. */
export const movieRate = (videoSeconds: number, lineMs: number): number => Math.min(1, Math.max(0.72, (videoSeconds * 1000) / (lineMs + 250)));
