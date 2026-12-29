import path from "node:path";
import { tmpdir } from "node:os";
import { existsSync, writeFileSync } from "node:fs";
import type { Sharp, SharpOptions } from "sharp";
import { clipForeignLang, type ClipForeignLang } from "../shared/clip-lang";
import { codeClipFamily } from "../shared/clip-variants";
import { filmFrameSvg } from "../shared/film-draw";
import { alignWords, compileFilm, FILM_W, filmClipSchema, filmDraftSchema, filmProblems, type FilmClip, type FilmDraft, type FilmStep } from "../shared/film-scene";
import { spokenHu } from "../shared/hu-numbers";
import type { DesignThemeId } from "../shared/lesson-design";
import { logger } from "./lib/logger";
import { ClipAbortError, clipLogDetail, type ClipDeps, type ClipInput, type PutMedia } from "./lesson-clips";
import { emptyCodeStats, langGateCodeDraft, meteredVoices, narrateSteps, parseJsonObject, storeNarration, unmarkSays, type CodeChapterStats } from "./lesson-clips-code";
import { filmRepair, filmReview, FILM_STEP1, filmStep2, filmSystemPrompt } from "./lesson-films-prompt";

/**
 * F21 (docs/specs/2026-12-29-f21-jelenet-film.md): a jelenet-film gyártása. A rendező két lépésben dolgozik (történet és szereplők,
 * majd mozdulatok), gépi kapuk és célzott javítás után készül a hang, végül a kész film állóképeit is átnézi — így a csak képen látszó
 * hiba (levágott szám, hamis egyenlőség) is kiderül, mielőtt gyerek látná. Bukásnál a hívó a régi, ábrás kisfilmet készíti el.
 */
export const FILM_REPAIR_ROUNDS = 2;
/** `LESSON_FILM=off`: minden kisfilm a korábbi, ábrás formában készül. */
export const filmsEnabled = (env: Record<string, string | undefined> = process.env) => env.LESSON_FILM?.trim().toLowerCase() !== "off";
export type FilmResult = { clip: FilmClip; stats: CodeChapterStats; voice: string | null } | { problems: string[]; stats: CodeChapterStats };

const issues = (error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }) => error.issues.slice(0, 10).map((i) => `${i.path.map(String).join(".") || "válasz"}: ${i.message}`);
const compact = (draft: { title: string; cast: unknown; lines: unknown }) => JSON.stringify({ title: draft.title, cast: draft.cast, lines: draft.lines });

/** Idegen nyelvi leckénél a `[en]…[/en]` jelölés a `say`-ből szakaszokká; hibás jelölés: javítandó. */
function unmark(raw: unknown, lang: ClipForeignLang | null): string[] {
  const lines = (raw as { lines?: unknown } | null)?.lines;
  return lang && Array.isArray(lines) ? unmarkSays({ steps: lines }, lang) : [];
}
function check(raw: unknown, input: Pick<ClipInput, "source" | "heading">, lang: ClipForeignLang | null): { draft?: FilmDraft; problems: string[] } {
  const marks = unmark(raw, lang), parsed = filmDraftSchema.safeParse(raw);
  if (!parsed.success) return { problems: [...marks, ...issues(parsed.error)] };
  return { draft: parsed.data, problems: [...marks, ...filmProblems(parsed.data, input.source, input.heading)] };
}

type Loose = { title?: unknown; cast?: unknown; lines?: unknown };
/** A javító válasz (`n` sorszámú mondatok, megváltozott szereplők) beillesztése. `keepSay`: a hang már kész, a szöveg nem változhat. */
export function applyFilmPatch(film: Loose, patch: unknown, keepSay = false): Loose {
  const p = patch as { lines?: unknown; cast?: unknown } | null;
  const lines = Array.isArray(film.lines) ? [...(film.lines as Array<Record<string, unknown>>)] : [], cast = Array.isArray(film.cast) ? [...(film.cast as Array<Record<string, unknown>>)] : [];
  for (const item of Array.isArray(p?.lines) ? (p.lines as Array<Record<string, unknown> | null>) : []) {
    const i = Number(item?.n) - 1;
    if (!item || !Number.isInteger(i) || i < 0 || i >= lines.length || !Array.isArray(item.acts)) continue;
    lines[i] = { ...lines[i], acts: item.acts, ...(!keepSay && typeof item.say === "string" && item.say !== lines[i].say ? { say: item.say, langSpans: undefined } : {}) };
  }
  for (const actor of Array.isArray(p?.cast) ? (p.cast as Array<Record<string, unknown> | null>) : []) {
    if (!actor || typeof actor.id !== "string") continue;
    const i = cast.findIndex((c) => c.id === actor.id);
    if (i >= 0) cast[i] = actor; else cast.push(actor);
  }
  return { ...film, cast, lines };
}

async function directFilm(input: ClipInput, system: string, ask: (user: string, images?: readonly Buffer[]) => Promise<string>, lang: ClipForeignLang | null): Promise<{ draft: FilmDraft } | { problems: string[] }> {
  const brief = `Évfolyam: ${input.classroom || "felnőtt"}\nTantárgy: ${input.subject}\nA lecke címe: ${input.title}\nA fejezet címe: ${input.heading}\n\nA fejezet szövege:\n${input.source.slice(0, 6000)}`;
  const first = parseJsonObject(await ask(`${brief}\n\n${FILM_STEP1}`)) as Loose | null;
  if (!first || !Array.isArray(first.cast)) return { problems: ["a rendező 1. lépése nem adott szereplőket"] };
  const second = parseJsonObject(await ask(`${brief}\n\n${filmStep2(JSON.stringify(first))}`)) as Loose | null;
  if (!second || !Array.isArray(second.lines)) return { problems: ["a rendező 2. lépése nem adott mozdulatokat"] };
  let film: Loose = { title: first.title, cast: first.cast, lines: second.lines };
  let result = check(structuredClone(film), input, lang);
  for (let round = 1; round <= FILM_REPAIR_ROUNDS && result.problems.length; round++) {
    logger.info(`[lesson-films] javító kör (${round}.): ${result.problems.join(" | ").slice(0, 400)}`);
    film = applyFilmPatch(film, parseJsonObject(await ask(`${brief}\n\n${filmRepair(JSON.stringify(film), result.problems.slice(0, 14))}`)));
    result = check(structuredClone(film), input, lang);
  }
  return result.draft && !result.problems.length ? { draft: result.draft } : { problems: result.problems };
}

/** A szerveren nincs biztos betűkészlet: a kép saját, csomagolt betűt kap (különben a felirat helyén üres négyzet állna). */
let rasterizer: Promise<((input: Buffer, options?: SharpOptions) => Sharp) | null> | undefined;
async function loadRasterizer() {
  const dir = path.join(process.cwd(), "server", "assets");
  if (!existsSync(path.join(dir, "film-inter-extrabold.otf"))) { logger.warn("[lesson-films] hiányzik a képellenőrzés betűje, a képi átnézés kimarad"); return null; }
  if (!process.env.FONTCONFIG_FILE) {
    const conf = path.join(tmpdir(), "websuli-film-fonts.conf");
    writeFileSync(conf, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${dir}</dir><cachedir>${path.join(tmpdir(), "websuli-film-fonts")}</cachedir></fontconfig>`);
    process.env.FONTCONFIG_FILE = conf;
  }
  return (await import("sharp")).default;
}
const SHEET_COLS = 4, CELL_W = 480, CELL_H = 270;
/** Mondatonként két állókép egy lapon (közép, vég). */
export async function filmContactSheet(film: { cast: FilmDraft["cast"]; steps: FilmStep[] }): Promise<{ image: Buffer; labels: string[] } | null> {
  const sharp = await (rasterizer ??= loadRasterizer());
  if (!sharp) return null;
  const compiled = compileFilm(film), shots = compiled.starts.flatMap((start, i) => [[i, 0.5], [i, 0.97]].map(([n, share]) => ({ n, share, t: start + compiled.lengths[i] * share })));
  const cells: Buffer[] = [];
  // Egyenként: egy kép néhány tíz MB-ot foglalhat, a gyártás nem terhelheti meg a kiszolgálót.
  for (const shot of shots) cells.push(await sharp(Buffer.from(filmFrameSvg(compiled, shot.t)), { density: 72 * (CELL_W / FILM_W) }).resize(CELL_W, CELL_H, { fit: "fill" }).png().toBuffer());
  const rows = Math.ceil(cells.length / SHEET_COLS), gap = 6;
  const image = await sharp({ create: { width: SHEET_COLS * (CELL_W + gap), height: rows * (CELL_H + gap), channels: 3, background: "#000000" } } as never as Buffer)
    .composite(cells.map((input, i) => ({ input, left: (i % SHEET_COLS) * (CELL_W + gap), top: Math.floor(i / SHEET_COLS) * (CELL_H + gap) }))).jpeg({ quality: 82 }).toBuffer();
  return { image, labels: shots.map((s, i) => `${i + 1}. kép: ${s.n + 1}. mondat ${s.share < 0.9 ? "közepe" : "vége"} — „${film.steps[s.n].say}”`) };
}

/** Egy fejezet jelenet-filmje a rendezéstől a tárolt hangig. */
export async function makeChapterFilm(input: ClipInput, band: DesignThemeId, rawDeps: ClipDeps, putMedia: PutMedia): Promise<FilmResult> {
  const stats = emptyCodeStats(), direct = rawDeps.direct;
  if (!direct || !rawDeps.speech) return { problems: ["a jelenet-filmhez rendező modell és hang kell"], stats };
  const family = codeClipFamily(input.classroom), lang = clipForeignLang(input.subject), system = filmSystemPrompt(family, lang);
  const paid = (usd: number) => { stats.chatUsd = (stats.chatUsd ?? 0) + usd; };
  const ask = async (user: string, images?: readonly Buffer[]) => { stats.chats++; return direct(system, user, { images, reportCost: paid }); };
  const voices = meteredVoices(rawDeps, stats), deps = voices.deps;
  try {
    const made = await directFilm(input, system, ask, lang);
    if ("problems" in made) return { problems: made.problems, stats };
    let steps: Array<FilmStep & { tts?: string }> = made.draft.lines.map((l) => ({ ...l }));
    if (lang) {
      const chat: ClipDeps["chat"] = (s, u) => { stats.chats++; return rawDeps.chat(s, u, paid); };
      const gated = await langGateCodeDraft({ steps }, lang, { chat });
      if ("problems" in gated) return { problems: gated.problems, stats };
      steps = gated.draft.steps;
    }
    const told = await narrateSteps(steps, input, lang, deps, stats);
    if ("problems" in told) return { problems: told.problems, stats };
    for (const step of steps) if (step.words?.length && step.ms) step.words = alignWords(step.say, step.words, step.ms, spokenHu); else step.words = undefined;
    stats.ms = steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);
    let cast = made.draft.cast;
    const review = await reviewFilm({ title: made.draft.title, cast, steps }, input, ask);
    if (review) { cast = review.cast; steps.forEach((s, i) => { s.acts = review.lines[i].acts; }); }
    const build = () => filmClipSchema.safeParse({ v: 4, kind: "film", band, family, title: made.draft.title, cast, steps: steps.map(({ tts: _tts, ...s }) => s) });
    const valid = build();
    if (!valid.success) return { problems: issues(valid.error), stats };
    const lost = await storeNarration(steps, told.audioBytes, putMedia, stats);
    if (lost.length) return { problems: lost, stats };
    const clip = build();
    return clip.success ? { clip: clip.data, stats, voice: voices.label(steps) } : { problems: issues(clip.error), stats };
  } catch (error) {
    if (error instanceof ClipAbortError) { error.partialStats = stats; throw error; }
    return { problems: [`rendezés: ${clipLogDetail(error)}`], stats };
  }
}

/** Képi átnézés a valódi időzítéssel. A javítás csak akkor marad, ha a gépi kapukon is átmegy; hiba esetén az eredeti film megy tovább. */
async function reviewFilm(film: { title: string; cast: FilmDraft["cast"]; steps: FilmStep[] }, input: ClipInput, ask: (user: string, images?: readonly Buffer[]) => Promise<string>): Promise<FilmDraft | null> {
  try {
    const sheet = await filmContactSheet(film);
    if (!sheet) return null;
    const lines = film.steps.map(({ say, acts, langSpans }) => ({ say, acts, ...(langSpans ? { langSpans } : {}) })), base = { title: film.title, cast: film.cast, lines };
    const patch = parseJsonObject(await ask(filmReview(compact(base), sheet.labels), [sheet.image])) as { lines?: unknown[]; cast?: unknown[] } | null;
    const touched = (patch?.lines?.length ?? 0) + (patch?.cast?.length ?? 0);
    if (!touched) { logger.info("[lesson-films] képi átnézés: nincs javítanivaló"); return null; }
    const next = check(applyFilmPatch(base, patch, true), input, null);
    logger.info(`[lesson-films] képi átnézés: ${patch?.lines?.length ?? 0} mondat, ${patch?.cast?.length ?? 0} szereplő ${next.problems.length ? `javítása elvetve: ${next.problems.join(" | ").slice(0, 300)}` : "javítva"}`);
    return next.draft && !next.problems.length ? next.draft : null;
  } catch (error) {
    if (error instanceof ClipAbortError) throw error;
    logger.warn(`[lesson-films] a képi átnézés nem futott le, a film enélkül megy tovább: ${clipLogDetail(error)}`);
    return null;
  }
}
