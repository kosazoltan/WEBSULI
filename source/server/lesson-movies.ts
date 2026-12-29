import { clipForeignLang, type ClipForeignLang } from "../shared/clip-lang";
import type { DesignThemeId } from "../shared/lesson-design";
import { keyIndexes, movieClipSchema, movieDraftSchema, movieProblems, type MovieClip, type MovieDraft } from "../shared/lesson-movie";
import { logger } from "./lib/logger";
import { ClipAbortError, clipLogDetail, type ClipDeps, type ClipInput, type PutMedia } from "./lesson-clips";
import { codeClipCostUsd, emptyCodeStats, inParallel, langGateCodeDraft, meteredVoices, narrateSteps, parseJsonObject, storeNarration, unmarkSays, type CodeChapterStats, type NarratedStep } from "./lesson-clips-code";
import { MOVIE_MOTION_STYLE, MOVIE_REVIEW_SYSTEM, MOVIE_SCRIPT_REVIEW_SYSTEM, MOVIE_STYLE, movieRepair, movieReview, movieScriptReview, movieSystemPrompt } from "./lesson-movies-prompt";

/**
 * F24 (docs/specs/2026-12-29-f24-videofilm.md): a vegyes videófilm gyártása. Forgatókönyv → hang → kezdőképek → tárgyi ellenőrzés és
 * javítás → mozgókép (három kulcsjelenet a drágább, a többi az olcsó modellel) → mozgásellenőrzés. A hibásan mozgó jelenet egyszer
 * újrakészül; ha úgy is hibás, a jóváhagyott kezdőkép megy lassú kameramozgással. Bukásnál a hívó az ábrás kisfilmet készíti el.
 */
export const MOVIE_REPAIR_ROUNDS = 1, MOVIE_IMAGE_FIX_ROUNDS = 2, MOVIE_PARALLEL = 3;
/** Efölött nincs több javítás és újrafelvétel: a film a meglévő képekkel készül el. A tervezett ár kb. 0,66 USD. */
export const MOVIE_SOFT_CAP_USD = 1;
/** Ennyi hibás kezdőkép maradhat a javítások után; fölötte a film nem megy ki. */
export const MOVIE_MAX_BAD_IMAGES = 0;
/** `LESSON_FILM=off`: minden kisfilm a korábbi, ábrás formában készül. */
export const moviesEnabled = (env: Record<string, string | undefined> = process.env) => env.LESSON_FILM?.trim().toLowerCase() !== "off";
export type MovieResult = { clip: MovieClip; stats: CodeChapterStats; voice: string | null } | { problems: string[]; stats: CodeChapterStats };

const issues = (error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }) => error.issues.slice(0, 10).map((i) => `${i.path.map(String).join(".") || "válasz"}: ${i.message}`);
const rethrowAbort = (error: unknown) => { if (error instanceof ClipAbortError) throw error; };

function check(raw: unknown, input: Pick<ClipInput, "source" | "heading">, lang: ClipForeignLang | null): { draft?: MovieDraft; problems: string[] } {
  const scenes = (raw as { scenes?: unknown } | null)?.scenes;
  const marks = lang && Array.isArray(scenes) ? unmarkSays({ steps: scenes }, lang) : [], parsed = movieDraftSchema.safeParse(raw);
  if (!parsed.success) return { problems: [...marks, ...issues(parsed.error)] };
  return { draft: parsed.data, problems: [...marks, ...movieProblems(parsed.data, input.source, input.heading)] };
}

export type MovieFault = { scene: number; why: string; fix: string };
/** Az ellenőr válasza; csak a kérdezett jelenetekre (1-től számozva) vonatkozó hibák maradnak. Értelmezhetetlen válasz: null. */
export function parseFaults(answer: string, asked: readonly number[]): MovieFault[] | null {
  const bad = (parseJsonObject(answer) as { bad?: unknown } | null)?.bad;
  if (!Array.isArray(bad)) return null;
  const faults = new Map<number, MovieFault>();
  for (const item of bad as Array<Record<string, unknown> | null>) {
    const scene = Number(item?.scene);
    if (asked.includes(scene) && !faults.has(scene)) faults.set(scene, { scene, why: String(item?.why ?? "").slice(0, 200), fix: String(item?.fix ?? "").slice(0, 400) });
  }
  return [...faults.values()];
}

/** Egy fejezet vegyes videófilmje a forgatókönyvtől a tárolt médiáig. */
export async function makeChapterMovie(input: ClipInput, band: DesignThemeId, rawDeps: ClipDeps, putMedia: PutMedia): Promise<MovieResult> {
  const stats = emptyCodeStats(), { direct, movie } = rawDeps;
  if (!direct || !movie || !rawDeps.speech) return { problems: ["a videófilmhez rendező modell, képmodell és hang kell"], stats };
  const lang = clipForeignLang(input.subject);
  const paid = (usd: number) => { stats.chatUsd = (stats.chatUsd ?? 0) + usd; }, spent = (usd: number) => { stats.mediaUsd = (stats.mediaUsd ?? 0) + usd; };
  const ask = async (system: string, user: string, images?: readonly Buffer[]) => { stats.chats++; return direct(system, user, { images, reportCost: paid }); };
  const affordable = () => codeClipCostUsd(stats) < MOVIE_SOFT_CAP_USD;
  const voices = meteredVoices(rawDeps, stats), fail = (...problems: string[]): MovieResult => ({ problems, stats });
  try {
    // 1. Forgatókönyv, gépi kapuk, szükség szerint javítás.
    const system = movieSystemPrompt(lang), brief = `Évfolyam: ${input.classroom || "felnőtt"}\nTantárgy: ${input.subject}\nA lecke címe: ${input.title}\nA fejezet címe: ${input.heading}\n\nA fejezet szövege:\n${input.source.slice(0, 6000)}`;
    let raw = parseJsonObject(await ask(system, brief)), made = check(structuredClone(raw), input, lang);
    for (let round = 0; round < MOVIE_REPAIR_ROUNDS && made.problems.length; round++) {
      logger.info(`[lesson-movies] javító kör: ${made.problems.join(" | ").slice(0, 400)}`);
      raw = parseJsonObject(await ask(system, `${brief}\n\n${movieRepair(JSON.stringify(raw), made.problems.slice(0, 12))}`));
      made = check(structuredClone(raw), input, lang);
    }
    if (!made.draft || made.problems.length) return fail(...made.problems);
    // Szaktanári átnézés a hang és a képek előtt; a javított változat csak akkor marad, ha a gépi kapukon is átmegy.
    const remarks = parseFaults(await ask(MOVIE_SCRIPT_REVIEW_SYSTEM, movieScriptReview(made.draft, input.heading, input.source)), made.draft.scenes.map((_, i) => i + 1));
    if (!remarks) return fail("a szöveg ellenőrének válasza értelmezhetetlen");
    if (remarks.length) {
      logger.info(`[lesson-movies] szövegjavítás: ${remarks.map((f) => `${f.scene}. ${f.why}`).join(" | ").slice(0, 500)}`);
      raw = parseJsonObject(await ask(system, `${brief}\n\n${movieRepair(JSON.stringify(raw), remarks.map((f) => `${f.scene}. jelenet: ${f.why} Javaslat: ${f.fix}`))}`));
      made = check(structuredClone(raw), input, lang);
      if (!made.draft || made.problems.length) return fail(...made.problems);
    }
    const draft = made.draft, scenes = draft.scenes, keys = new Set(keyIndexes(scenes));

    // 2. Hang: olcsó, és ha nem sikerül, a drága rész el sem indul.
    let steps: NarratedStep[] = scenes.map(({ say, langSpans }) => ({ say, ...(langSpans ? { langSpans } : {}) }));
    if (lang) {
      const gated = await langGateCodeDraft({ steps }, lang, { chat: (s, u) => { stats.chats++; return rawDeps.chat(s, u, paid); } });
      if ("problems" in gated) return fail(...gated.problems);
      steps = gated.draft.steps;
    }
    const told = await narrateSteps(steps, input, lang, voices.deps, stats);
    if ("problems" in told) return fail(...told.problems);
    stats.ms = steps.reduce((sum, s) => sum + (s.ms ?? 0), 0);

    // 3. Kezdőképek: az első szereplős kép a minta a többihez.
    const pictures = new Map<number, Buffer>(), first = scenes.findIndex((s) => s.hero);
    const draw = async (i: number, fix = "", replace = false) => {
      const { image, hero } = scenes[i], reference = hero && i !== first ? pictures.get(first) : undefined;
      const cast = hero && draft.cast ? ` Recurring character: ${draft.cast}${reference ? " Same character, same face and clothes as in the reference image, but a new scene and camera angle." : ""}` : "";
      const picture = await movie.image(`${MOVIE_STYLE} ${replace && fix ? fix : image}${cast}${fix && !replace ? ` IMPORTANT: ${fix}` : ""}`, reference);
      spent(picture.usd); pictures.set(i, picture.bytes);
    };
    const all = scenes.map((_, i) => i);
    if (first >= 0) await draw(first);
    await inParallel(all.filter((i) => i !== first), MOVIE_PARALLEL, (i) => draw(i));

    // 4. Tárgyi ellenőrzés; a hibás kép a javító utasítással újra készül, és újra ellenőrizzük.
    const review = async (indexes: readonly number[], images: readonly Buffer[], moving: boolean, again = false) => parseFaults(await ask(MOVIE_REVIEW_SYSTEM, movieReview(indexes.map((i) => ({ n: i + 1, say: scenes[i].say, label: scenes[i].label })), moving, input.heading, input.source, again), images), indexes.map((i) => i + 1));
    const small = (indexes: readonly number[]) => Promise.all(indexes.map((i) => movie.small(pictures.get(i)!)));
    let faults = await review(all, await small(all), false);
    for (let round = 0; round < MOVIE_IMAGE_FIX_ROUNDS && faults?.length && affordable(); round++) {
      logger.info(`[lesson-movies] hibás kezdőkép (${round + 1}. kör): ${faults.map((f) => `${f.scene}. ${f.why}`).join(" | ").slice(0, 500)}`);
      await inParallel(faults, MOVIE_PARALLEL, (f) => draw(f.scene - 1, f.fix, round > 0));
      const again = faults.map((f) => f.scene - 1);
      faults = await review(again, await small(again), false, true);
    }
    if (!faults) return fail("a képellenőr válasza értelmezhetetlen");
    if (faults.length > MOVIE_MAX_BAD_IMAGES) return fail(...faults.map((f) => `hibás kép maradt (${f.scene}. jelenet): ${f.why}`));

    // 5. Mozgókép; egy jelenet hibája nem buktatja a filmet (a kezdőkép megy lassú kameramozgással).
    const videos = new Map<number, Buffer>();
    const shoot = async (i: number, fix = "") => {
      videos.delete(i);
      try {
        const clip = await movie.video(pictures.get(i)!, `${scenes[i].motion} ${fix ? `IMPORTANT: ${fix} ` : ""}${MOVIE_MOTION_STYLE}`, keys.has(i));
        spent(clip.usd);
        if (clip.bytes) videos.set(i, clip.bytes);
      } catch (error) { rethrowAbort(error); logger.warn(`[lesson-movies] a(z) ${i + 1}. jelenet mozgóképe nem készült el: ${clipLogDetail(error)}`); }
    };
    await inParallel(all, MOVIE_PARALLEL, (i) => shoot(i));

    // 6. Mozgásellenőrzés két-két képkockán. Ellenőrizetlen mozgókép nem megy ki.
    const inspect = async (indexes: readonly number[]): Promise<MovieFault[]> => {
      const seen: number[] = [], frames: Buffer[] = [];
      for (const i of indexes) {
        const video = videos.get(i), pair = video ? await movie.frames(video) : [];
        if (pair.length === 2) { seen.push(i); frames.push(...pair); } else videos.delete(i);
      }
      if (!seen.length) return [];
      const found = await review(seen, frames, true);
      if (!found) seen.forEach((i) => videos.delete(i));
      return found ?? [];
    };
    const wrong = await inspect(all);
    if (wrong.length) {
      logger.info(`[lesson-movies] hibás mozgás: ${wrong.map((f) => `${f.scene}. ${f.why}`).join(" | ").slice(0, 500)}`);
      const retake = affordable() ? wrong : [];
      if (!retake.length) wrong.forEach((f) => videos.delete(f.scene - 1));
      await inParallel(retake, MOVIE_PARALLEL, (f) => shoot(f.scene - 1, f.fix));
      for (const f of await inspect(retake.map((x) => x.scene - 1))) { videos.delete(f.scene - 1); logger.info(`[lesson-movies] a(z) ${f.scene}. jelenet állóképpel megy: ${f.why}`); }
    }
    if (videos.size < Math.ceil(scenes.length / 2)) return fail(`csak ${videos.size} jó mozgókép készült ${scenes.length} jelenethez`);

    // 7. Tárolás és a végleges kisfilm.
    const media: Array<{ image: string; video?: string }> = [];
    const build = () => movieClipSchema.safeParse({
      v: 5, kind: "movie", band, title: draft.title,
      steps: scenes.map(({ label, alt }, i) => { const { say, langSpans, audio, ms } = steps[i]; return { say, label, alt, langSpans, audio, ms, key: keys.has(i), ...(media[i] ?? { image: "0".repeat(32) }) }; }),
    });
    const dry = build();
    if (!dry.success) return fail(...issues(dry.error));
    for (const i of all) {
      const still = await rawDeps.still({ bytes: pictures.get(i)!, mime: "image/jpeg" }), video = videos.get(i);
      stats.bytes += still.length + (video?.length ?? 0);
      media.push({ image: await putMedia("image", "image/webp", still), ...(video ? { video: await putMedia("video", "video/mp4", video) } : {}) });
    }
    const lost = await storeNarration(steps, told.audioBytes, putMedia, stats);
    if (lost.length) return fail(...lost);
    const clip = build();
    return clip.success ? { clip: clip.data, stats, voice: voices.label(steps) } : fail(...issues(clip.error));
  } catch (error) {
    if (error instanceof ClipAbortError) { error.partialStats = stats; throw error; }
    return fail(`videófilm: ${clipLogDetail(error)}`);
  }
}
