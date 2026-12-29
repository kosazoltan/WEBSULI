import { createHash } from "node:crypto";
import { lessonSchema, type Lesson } from "../shared/lesson-schema";
import {
  animateBlockIndexes, clip2Schema, clipDraftProblems, clipDraftSchema, clipSource, CLIP_IMAGE_WEAPON, CLIP_IMAGE_WRITING, type Clip2, type ClipDraft, type LessonClipsResponse,
} from "../shared/lesson-clip";
import { CLIP_BAND_STYLE, CLIP_FALLBACK_ALT, CLIP_FALLBACK_MOTION, CLIP_FALLBACK_SCENE, CLIP_PROMPT_VERSION, clipBandFor, clipImageFix, clipImagePrompt, type ClipBandStyle, type ClipFrameVerdict } from "../shared/clip-style";
import { clipVoiceFor } from "../shared/clip-style";
import type { DesignThemeId } from "../shared/lesson-design";
import { spokenHu } from "../shared/hu-numbers";
import { hasLangMarks, langSegments, type ClipForeignLang } from "../shared/clip-lang";
import { servedClipSchema } from "../shared/clip-scene";
import { makeChapterMovie, moviesEnabled } from "./lesson-movies";
import { logger } from "./lib/logger";
import { chapterUsesCode, clipGenerationMode, codeChatReserveUsd, codeClipCostUsd, CODE_CLIP_VERSION, makeChapterCodeClip, type ClipGenMode } from "./lesson-clips-code";
import { redactCredentials } from "./lib/error-sanitize";
import type { ClipMediaKind } from "./lesson-clip-media";
import { recordChapterVoice } from "./lesson-clips-voice";

/**
 * Fejezet-kisfilmek v2 (docs/specs/2026-11-10-fejezet-kisfilmek-v2.md): a kiszolgálás szűrője és a közzététel utáni háttérgyártás.
 * Ez a fájl adatbázis és hálózat nélküli: a tár (`ClipStore`) és a szolgáltatók (`ClipDeps`) befecskendezettek — az éles megvalósítás a
 * lesson-clips-db.ts és a lesson-clips-providers.ts. A lecke `json`-ját csak olvassa.
 */
export const CLIP_FRESH_DAYS = 3;
/**
 * KISFILM-NAPI-KERET-EHEZES: the server's production window. A lesson that missed its clips inside the 3-day fresh window (e.g. the
 * daily cap was full) is still picked up for this many days — newest first, within the daily cap. The client's `pending` spinner
 * keeps the 3-day fresh window.
 */
export const CLIP_CATCHUP_DAYS = 14;
export const CLIP_MAX_ATTEMPTS = 2;
/**
 * Egyszerre ennyi fejezet készül (egy fejezet jelenetei párhuzamosak). Élesben mérve (2026-11-10): két fejezet párhuzamos
 * mozgóképeivel a 512 MB-os példány memóriája betelt, és a szerver újraindult — ezért egy.
 */
export const CLIP_PARALLEL = 1;
/**
 * Ennyi saját memória fölött a kör (és a körön belül a következő fejezet) kimarad. A példány korlátja 2 GB (2026-11-29 óta; előtte 512 MB); egy fejezet gyártása
 * ~50 MB, az átkódolás (külön folyamat, a Node RSS-ében nem látszik) mérve 75 MB — 512 + 50 + 75 ≈ 640 MB, bőven a 2 GB alatt (független review M2; tulajdonosi döntés: 512 MB).
 * KISFILM-ELAKAD (2026-11-29, mérve): egy friss példány memóriája ~1 óra alatt 190 → 320–346 MB-ra nő és ott áll (Render-metrika);
 * a korábbi 320 MB-os határ mellett ezután EGYETLEN kör sem futott, az új lecke kisfilmjei órákig „készültek”. A határnak a
 * nyugalmi plató fölött kell lennie.
 */
export const CLIP_RSS_LIMIT_BYTES = 512 * 1024 * 1024;
/**
 * Hosszú soros futás (pótló szkript) memóriaőre: a NYUGALMI memória fölötti növekmény a határ, nem az abszolút érték — a helyi
 * tsx-folyamat már induláskor ~600 MB (mérve K4, 2026-11-30), az abszolút 512 MB-os őr egyetlen fejezetet sem engedne.
 */
export function clipRssGrowthExceeded(baseRss: number, rss: number): boolean {
  return rss - baseRss > CLIP_RSS_LIMIT_BYTES;
}
/** A memóriaőr kihagyás-figyelmeztetése legfeljebb ennyi időnként (a kör 3 percenként fut; review M3). */
const RSS_WARN_EVERY_MS = 60 * 60_000;
let lastRssWarn = 0;
/** Igaz, ha a memória a határ fölött van (naplózva, óránként legfeljebb egyszer). */
function overMemory(rss: number, where: string, now = Date.now()): boolean {
  if (rss <= CLIP_RSS_LIMIT_BYTES) return false;
  if (now - lastRssWarn >= RSS_WARN_EVERY_MS) {
    lastRssWarn = now;
    logger.warn(`[lesson-clips] ${where} kimarad: a folyamat memóriája ${Math.round(rss / 1048576)} MB (határ: ${Math.round(CLIP_RSS_LIMIT_BYTES / 1048576)} MB)`);
  }
  return true;
}
/** Egy tárolt mozgókép legfeljebb ekkora lehet (átkódolás után) — fölötte a jelenet állóképes marad. */
export const CLIP_VIDEO_MAX_BYTES = 2_500_000;
/**
 * Ennél régebbi, egyetlen kisfilm-sorban sem hivatkozott média árva (megszakított / sikertelen fejezeté): a kör a zár alatt törli,
 * hogy a tárkeretet ne fogyassza (2. vak kör L6). A türelmi idő egy fejezet gyártási idejének (percek) sokszorosa.
 */
export const CLIP_ORPHAN_GRACE_MS = 24 * 3_600_000;

/** A szerver leállása miatt megszakított munka (pl. leállított átkódolás): a fejezet NEM kap hibás sort, a következő induláskor újra próbál. */
export class ClipAbortError extends Error {
  /** Partial cost from TTS calls that completed before the abort. */
  partialStats?: { speeches: number; chats: number; chatUsd?: number; ttsUsd?: number; ttsCredits?: number };
}
export type ClipMode = "off" | "idle" | "auto";
/** `LESSON_CLIPS=0`: vészfék. `LESSON_CLIPS_AUTO=on` + OpenRouter-kulcs: gyártás. Egyébként csak kiszolgál (nem költ). */
export function clipsMode(env: Record<string, string | undefined> = process.env): ClipMode {
  if (env.LESSON_CLIPS === "0") return "off";
  return env.LESSON_CLIPS_AUTO === "on" && env.OPENROUTER_API_KEY?.trim() ? "auto" : "idle";
}
/** Csak biztonságos egész (a túlcsorduló számszöveg `Infinity` lenne, és kikapcsolná a plafont — vak kör L9); hibás értéknél az alap. */
const intEnv = (raw: string | undefined, fallback: number, scale = 1) => {
  const value = raw && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return Number.isSafeInteger(value) && Number.isSafeInteger(value * scale) ? value * scale : fallback * scale;
};
export const clipDailyLimit = (env: Record<string, string | undefined> = process.env) => intEnv(env.LESSON_CLIP_DAILY_LIMIT, 2);
export const clipMediaBudgetBytes = (env: Record<string, string | undefined> = process.env) => intEnv(env.LESSON_CLIP_MEDIA_MAX_MB, 400, 1024 * 1024);

export const clipSourceHash = (source: string): string => createHash("sha256").update(source).digest("hex");

export type ClipRow = { lessonId: string; sectionIndex: number; heading: string; sourceHash: string | null; status: "ready" | "failed"; clip: unknown; attempts: number;
  /** KISFILM-KLIP-HANG-TAROLAS: the narrating voice (`shared/clip-voice.ts` format); NULL / missing = unknown or no clip. */
  voice?: string | null;
  /** Last write of the row (`updated_at`); an unfinished claim older than CLIP_CLAIM_TTL_MS is an orphan. Missing = unknown (treated as live). */
  updatedAt?: Date | null };
/** A durable claim row older than this is an orphan of a crashed run: it no longer keeps the endpoint `pending`. */
export const CLIP_CLAIM_TTL_MS = 20 * 60_000;
/** A raw `execute()` path returns timestamps as text (timestamptz carries an offset) — a Date or such a string becomes a valid Date, anything else null. */
export function clipDbDate(value: unknown): Date | null {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}
export type ClipLesson = { studioVideo?: boolean; studioCode?: boolean; id: string; publishedAt: Date | null; json: unknown };
/** KISFILM-NAPI-KERET-EHEZES: who writes a clip row — only `server` rows use up the server's daily lesson cap. */
export type ClipProducer = "server" | "backfill" | "revoice";
export type PutMedia = (kind: ClipMediaKind, mime: string, bytes: Buffer) => Promise<string>;
/** Az adatréteg (élesben a `dbClipStore`, tesztben memóriabeli). */
export type ClipStore = {
  lesson(id: string): Promise<ClipLesson | null>;
  /** Publikált, legfeljebb `days` napja közzétett leckék, a legfrissebb elöl (a gyártási ablak: `CLIP_CATCHUP_DAYS`). */
  freshLessons(days: number): Promise<ClipLesson[]>;
  rows(lessonId: string): Promise<ClipRow[]>;
  upsert(row: ClipRow & { model: string; producer: ClipProducer }): Promise<void>;
  /** A mai (UTC) napon a SZERVER saját gyártását kapott leckék (`producer = server`) — a napi plafonhoz. */
  lessonsToday(): Promise<string[]>;
  putMedia: PutMedia;
  /** A tárolt média összmérete bájtban — a tárkerethez. */
  mediaBytes(): Promise<number>;
  /** Példányok közötti kizárás (advisory lock); foglalt zárnál null, a kör kimarad. */
  exclusive<T>(work: (signal?: AbortSignal) => Promise<T>): Promise<T | null>;
  /** A `graceMs`-nél régebbi, sehol nem hivatkozott média törlése (a zár alatt hívandó). */
  pruneOrphanMedia(graceMs: number): Promise<{ rows: number; bytes: number }>;
};

export type EligibleSection = { sectionIndex: number; heading: string; source: string; hash: string };
/** A kisfilmre jogosult fejezetek: van elég tanítószövegük (a Célkártya és a mese nélkül). */
export function eligibleSections(lesson: Pick<Lesson, "sections">): EligibleSection[] {
  return lesson.sections.flatMap((section, sectionIndex) => {
    const source = clipSource(lesson, sectionIndex);
    return source ? [{ sectionIndex, heading: section.heading, source, hash: clipSourceHash(source) }] : [];
  });
}

/** Csak a kész, ma is érvényes (v2 videós vagy v3 kódos) kisfilm megy ki, ha a fejezet címe és szövege a gyártás óta nem változott. */
export function servableClips(lesson: Pick<Lesson, "sections">, rows: readonly ClipRow[]): LessonClipsResponse["clips"] {
  const eligible = new Map(eligibleSections(lesson).map((e) => [e.sectionIndex, e]));
  const out: LessonClipsResponse["clips"] = [];
  for (const row of rows) {
    const section = eligible.get(row.sectionIndex);
    if (row.status !== "ready" || !section || section.heading !== row.heading || row.sourceHash !== section.hash) continue;
    const parsed = servedClipSchema.safeParse(row.clip);
    if (parsed.success) out.push({ sectionIndex: row.sectionIndex, clip: parsed.data });
  }
  return out.sort((a, b) => a.sectionIndex - b.sectionIndex);
}

export function usesCodeForLesson(lesson: ClipLesson, subject: string, mode: ClipGenMode): boolean {
  // Kódos módban a korábban mozgóképre jelölt lecke is kódból kap kisfilmet (2026-12-29).
  return mode === "code" || !lesson.studioVideo && (lesson.studioCode === true || chapterUsesCode(mode, subject));
}

const isFresh = (publishedAt: Date | null, now: Date) => !!publishedAt && now.getTime() - publishedAt.getTime() <= CLIP_FRESH_DAYS * 86_400_000;

/**
 * A gyártásra váró fejezetek: nincs azonos lenyomatú, érvényes kész soruk (videós VAGY kódos — a kész videós kisfilmet a kódos
 * gyártás soha nem írja felül), és van még próbálkozásuk. `code`: a kódos gyártás próbálkozásai a saját változatukhoz mérődnek.
 */
/**
 * KISFILM-POTLAS-MARADEK: the manual, cost-capped backfill's `--max-attempts` (default: the server's `CLIP_MAX_ATTEMPTS`). Only a
 * whole number 1–4 is accepted — a typo must not silently re-open every failed chapter.
 */
export function clipBackfillMaxAttempts(raw: string | undefined): number {
  if (raw === undefined) return CLIP_MAX_ATTEMPTS;
  const n = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || !Number.isInteger(n) || n < 1 || n > 4) throw new Error(`--max-attempts: 1–4 egész szám kell (kapott: "${raw}")`);
  return n;
}

/** The chapters still to make. `maxAttempts`: the server keeps `CLIP_MAX_ATTEMPTS`; only the manual backfill raises it. */
export function clipTodo(lesson: Pick<Lesson, "sections">, rows: readonly ClipRow[], code = false, maxAttempts = CLIP_MAX_ATTEMPTS): Array<EligibleSection & { attempts: number }> {
  const byIndex = new Map(rows.map((r) => [r.sectionIndex, r]));
  return eligibleSections(lesson).flatMap((e) => {
    const row = byIndex.get(e.sectionIndex);
    const same = !!row && row.heading === e.heading && row.sourceHash === e.hash;
    if (!row || !same) return [{ ...e, attempts: 0 }];
    if (row.status === "ready") return servedClipSchema.safeParse(row.clip).success ? [] : [{ ...e, attempts: 0 }];
    // Régebbi kezdőkép-utasítással elhasznált próbálkozások nem számítanak: az új utasítás új esélyt kap (CLIP_PROMPT_VERSION);
    // a kódos gyártásnál a CODE_CLIP_VERSION (a videós bukás nem fogyasztja a kódos esélyt).
    const failed = row.clip as { promptVersion?: unknown; codeVersion?: unknown } | null;
    if (code ? failed?.codeVersion !== CODE_CLIP_VERSION : failed?.promptVersion !== CLIP_PROMPT_VERSION || failed?.codeVersion !== undefined) return [{ ...e, attempts: 0 }];
    return row.attempts < maxAttempts ? [{ ...e, attempts: row.attempts }] : [];
  });
}

const parseLesson = (json: unknown): Lesson | null => { const p = lessonSchema.safeParse(json); return p.success ? p.data : null; };

/** A végpont válasza; null: nincs ilyen publikált lecke. `pending`: gyártás fut, a lecke friss, és van még elkészítendő fejezet. */
export async function lessonClipsResponse(store: ClipStore, lessonId: string, mode: ClipMode, now = new Date()): Promise<LessonClipsResponse | null> {
  const lesson = await store.lesson(lessonId);
  if (!lesson?.publishedAt) return null;
  const parsed = mode === "off" ? null : parseLesson(lesson.json);
  if (!parsed) return { clips: [], pending: false };
  const rows = await store.rows(lessonId);
  // A claimed attempt (durable claim row, `claimed: true`) is a chapter still being generated even if it consumed the last attempt
  // (clipTodo no longer lists it) — the client must keep polling until the final row replaces the claim.
  const claimedInFlight = eligibleSections(parsed).some((e) => rows.some((r) => r.sectionIndex === e.sectionIndex && r.status === "failed" && r.heading === e.heading && r.sourceHash === e.hash && (r.clip as { claimed?: unknown } | null)?.claimed === true && (!r.updatedAt || now.getTime() - r.updatedAt.getTime() < CLIP_CLAIM_TTL_MS)));
  return { clips: servableClips(parsed, rows), pending: mode === "auto" && isFresh(lesson.publishedAt, now) && (claimedInFlight || clipTodo(parsed, rows, usesCodeForLesson(lesson, parsed.subject, clipGenerationMode())).length > 0) };
}

/** `key`: a mozgalmas kulcsjelenet (Mischief 2, 768p), különben a legolcsóbb szint (Mischief 1, 480p). */
export type MovieMedia = {
  image(prompt: string, reference?: Buffer): Promise<{ bytes: Buffer; usd: number }>;
  /** Átkódolt, hang nélküli mp4; null: nem tárolható. */
  video(image: Buffer, prompt: string, key: boolean): Promise<{ bytes: Buffer | null; usd: number }>;
  /** Két képkocka (eleje, vége) az ellenőrzéshez; üres, ha nem olvasható. */
  frames(video: Buffer): Promise<Buffer[]>;
  /** Kisebb jpeg a képellenőrnek (a kép mérete az ellenőrzés ára). */
  small(image: Buffer): Promise<Buffer>;
};
/** A külső szolgáltatók. A `speech` és a `video` hiányozhat (nincs kulcs): a kisfilm akkor is elkészül (tartalék hang, állókép). */
export type ClipDeps = {
  chat(system: string, user: string, reportCost?: (usd: number) => void): Promise<string>;
  /** F24: a rendező és a képi ellenőr válasza, igény szerint képekkel; hiányában videófilm nem készül. */
  direct?: (system: string, user: string, opts: { images?: readonly Buffer[]; reportCost?: (usd: number) => void }) => Promise<string>;
  image(prompt: string): Promise<{ bytes: Buffer; mime: string }>;
  /** F24: a vegyes videófilm képe, mozgóképe (két árszint) és ellenőrző képkockái, a mért díjjal. */
  movie?: MovieMedia;
  /** A kezdőkép minőségkapuja: szöveg / nem biztonságos / nem a jelenet → `ok: false`; a jelzők a célzott újrapróbához. */
  check(image: { bytes: Buffer; mime: string }, scene: string, reportCost?: (usd: number) => void): Promise<ClipFrameVerdict>;
  /** A tárolásra szánt kép (1280×720 WebP). */
  still(image: { bytes: Buffer; mime: string }): Promise<Buffer>;
  /**
   * A hang; a visszaadott bájtok `tts` mezője a hangot adó szolgáltató neve (pl. "openrouter-elevenlabs"). `only`: csak ez a szolgáltató
   * (KISFILM-HANG-EGYSEG: vegyes hangú fejezet egységesítése).
   */
  /** `usd` / `credits`: the metered fee of a provider that bills per character (ElevenLabs, KISFILM-ELEVENLABS-KOLTSEG). */
  speech?: (text: string, voice: ClipBandStyle["voice"], opts?: { only?: string }) => Promise<Buffer & { tts?: string; ttsVoice?: string; usd?: number; credits?: number }>;
  /** A hangszolgáltatók sorrendje (elöl a fő narrátor); a vegyes hangú fejezet a sorban leghátsó használt szolgáltatóra egységesül. */
  ttsOrder?: readonly string[];
  /** A kész hang visszaírása szöveggé (a hangkapuhoz); hiányában a hang ellenőrzés nélkül megy tovább. */
  hear?: (audio: Buffer) => Promise<string>;
  /** A hang hossza ezredmásodpercben (0: nem megállapítható). */
  audioMs(bytes: Buffer): number;
  /**
   * A jelenet mozgóképe MÁR ÁTKÓDOLVA, kicsiben; null: nem tárolható (nincs ffmpeg / az átkódolás nem sikerült). A nyers (4–17 MB-os)
   * klip soha nem kerül a folyamat memóriájába: a szolgáltató lemezre tölti, és onnan kódolja át.
   */
  video?: (image: { bytes: Buffer; mime: string }, prompt: string, seconds: number) => Promise<Buffer | null>;
  /** KISFILM-KODBOL K3: a kész hang szóidői (ms) — a kódos kisfilm ábrái a kimondott szóhoz igazodnak; hiányában becslés. */
  timings?: (audio: Buffer) => Promise<Array<{ w: string; t: number }>>;
  /** KISFILM-KODBOL K3: mp3 gyorsítása (hangmagasság változatlan), ha a kódos kisfilm hangja a 75 mp-es plafon fölött van. */
  tempo?: (mp3: Buffer, factor: number) => Promise<Buffer>;
  /** KISFILM-NYELVI-NATIV-HANG: a foreign segment by a NATIVE voice of `lang` (never a Hungarian narrator); `tts`: the provider. */
  foreignSpeech?: (text: string, lang: ClipForeignLang) => Promise<Buffer & { tts?: string; ttsVoice?: string; usd?: number }>;
  /** KISFILM-NYELVI-NATIV-HANG: the segment mp3s joined into one (per part: atempo factor, pause before/after in ms). */
  concat?: (parts: Array<{ bytes: Buffer; tempo?: number; padMs?: number; trim?: boolean }>) => Promise<Buffer>;
};

const OVERLAYS = `- {"kind":"title","text":"<legfeljebb 70 karakter>"} — a kisfilm címe; az ELSŐ jelenet ábrája mindig ez.
- {"kind":"formula","parts":[{"t":"<legfeljebb 28 karakter>","note":"<elhagyható, legfeljebb 44>"}],"caption":"<elhagyható, legfeljebb 110>"} — képlet, szabály vagy számolás 1–4 darabban.
- {"kind":"steps","items":[{"text":"<legfeljebb 70 karakter>"}]} — 2–4 lépés vagy felsorolás.
- {"kind":"compare","left":{"label":"<legfeljebb 44>"},"right":{"label":"<legfeljebb 44>"},"verdict":"<elhagyható, legfeljebb 70>"} — két dolog szembeállítása.
- {"kind":"graph","xLabel":"<pl. t (s)>","yLabel":"<pl. s (m)>","points":[[x,y],...]} — 2–8 pont, x szerint növekvő; csak a fejezet számadataiból.
- {"kind":"vectors","body":"<a test neve>","arrows":[{"dir":"left|right|up|down","label":"<pl. 10 N>","size":1-3}]} — erők vagy irányok egy testen, 1–4 nyíl.
- {"kind":"lessonVisual","blockIndex":<szám>} — a fejezet saját ábrája; CSAK a megadott ábrablokk-indexek egyike lehet.`;

/** A forgatókönyvíró utasítása a korosztály profiljával. */
export function clipSystemPrompt(band: DesignThemeId): string {
  const style = CLIP_BAND_STYLE[band];
  const [min, max] = style.narration.scenes;
  return `Egy magyar iskolai tanulóoldal EGY leckefejezetéhez írsz rövid, rajzfilmes magyarázó kisfilmet. A kisfilm egy HELYZETET játszik el a fejezet
lényegéről: minden jelenet egy mozgó rajzolt kép, közben egy mesélő elmond egy-két mondatot, a képre pedig egy pontos ábra úszik.
Válaszod KIZÁRÓLAG egyetlen JSON-objektum, előtte és utána semmi:
{"title":"<rövid magyar cím>","scenes":[{"say":"<magyar>","image":"<English>","motion":"<English>","alt":"<magyar>","overlay":{...}}]}

Mezők jelenetenként:
- "say": a mesélő hangosan elhangzó magyar szövege. Legfeljebb ${style.narration.sayMax} karakter; az összes "say" együtt legfeljebb ${style.narration.totalMax}.
  Képletet, jelet, mértékegység-rövidítést SZAVAKKAL írj ("méter per másodperc", "a sebesség az út és az idő hányadosa"). A mennyiség
  állhat számjeggyel ("120 méter", "9,8"), a sorszám viszont szavakkal ("második törvény"); zárójel és emoji nincs benne.
- "image": a jelenet KEZDŐKÉPÉNEK angol leírása (1–2 mondat): konkrét, lerajzolható helyzet a fejezet szövegéből. Stílust NE írj (automatikusan hozzáadódik).
  A képen soha nincs szöveg, szám, betű, felirat, képlet — és írásfelület sem (tábla, füzet, plakát, címke, számkártya, számológép); mennyiséget
  tárgyakkal mutass (kockák, almák, pénzérmék), a számok az ábrára (overlay) kerülnek. Fegyver (lándzsa, kard, íj) a képen nem lehet — történelmi jelenetben se. ${style.cast ? "A képen mindig szerepeljenek a kisfilm állandó szereplői (\"the two children\" / a megadott figura) — a leírásuk automatikusan hozzáadódik." : "Kabala, rajzfilmfigura nincs; ember legfeljebb hátulról vagy távolról."}
- "motion": angolul, 1–2 mondat: mi MOZOG a képen a jelenet alatt (a szereplők, a tárgy, a kamera). A mozgás azt mutassa meg, amiről a "say" szól.
- "alt": a kép rövid magyar leírása látássérülteknek.
- "overlay": a képre úszó pontos ábra — minden szám, képlet és szakszó ITT jelenik meg. Pontosan az alábbiak egyike (elhagyható, de az első jelenetnél kötelező):
${OVERLAYS}

A korosztály szabályai (${min === max ? min : `${min}–${max}`} jelenet):
${style.narration.rules.map((rule) => `- ${rule}`).join("\n")}

Közös szabályok:
- CSAK a kapott fejezetszöveg állításait, fogalmait és számadatait használd. Új tény, új példa, új szám nem szerepelhet — az ábrán sem.
- A jelenetek egyetlen összefüggő helyzetet alkossanak (ugyanaz a helyszín és szereplők), ne különálló diákat.
- A szereplők NE mutatkozzanak be, és a mesélő se mutassa be őket („Szia, én … vagyok”, „Ő itt …”) — a nézők már ismerik őket; kezdd rögtön a helyzettel.
- Nincs markdown, HTML, webcím.`;
}

export type ClipInput = { studioVideo?: boolean; title: string; subject: string; classroom: number; heading: string; source: string; animateIndexes: number[] };

/** Az első `{…}` blokk JSON-ként (a modell néha szöveget is ír köré); hibás válasz: null. */
function parseJsonObject(text: string): unknown {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

export function checkDraftAnswer(answer: string, band: DesignThemeId, input: ClipInput): { draft: ClipDraft } | { problems: string[] } {
  const parsed = clipDraftSchema.safeParse(parseJsonObject(answer));
  if (!parsed.success) return { problems: parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "válasz"}: ${i.message}`) };
  const problems = clipDraftProblems(parsed.data, band, input.source, input.heading, input.animateIndexes);
  return problems.length ? { problems } : { draft: parsed.data };
}

/**
 * A forgatókönyv legfeljebb ennyi szövegmodell-hívásból áll (1 + 2 javító kör). KISFILM-KEPKAPU-GYOKEROK: egy javító kör után 8
 * fejezet bukott a hossz miatt (a modell rosszul számol), ezért a javító üzenet a jelenetenkénti hosszt is megadja.
 */
export const CLIP_DRAFT_ROUNDS = 3;

/** A javító üzenet hosszadatai: jelenetenként a `say` hossza, az összeg és a szükséges rövidítés (ha kell). */
function sayLengthHint(answer: string, band: DesignThemeId): string {
  const parsed = clipDraftSchema.safeParse(parseJsonObject(answer));
  if (!parsed.success) return "";
  const { sayMax, totalMax } = CLIP_BAND_STYLE[band].narration;
  const lengths = parsed.data.scenes.map((s) => s.say.length);
  const total = lengths.reduce((a, b) => a + b, 0);
  const cut = total > totalMax ? ` Rövidíts összesen legalább ${total - totalMax + 20} karakterrel (a korlát ${totalMax}, jelenetenként ${sayMax}).` : "";
  return `\nA "say" szövegek hossza most: ${lengths.map((n, i) => `${i + 1}. jelenet: ${n} karakter`).join(", ")}; összesen ${total}.${cut}`;
}

/** A forgatókönyv: egy hívás, bukásnál legfeljebb két javító hívás a hibalistával (és a hosszadatokkal). */
export async function writeDraft(input: ClipInput, band: DesignThemeId, deps: Pick<ClipDeps, "chat">): Promise<{ draft: ClipDraft } | { problems: string[] }> {
  const system = clipSystemPrompt(band) + (input.studioVideo ? `
A kisfilm egyetlen megfigyelhető változást tanítson. Indíts a fejezet egy konkrét kérdésével vagy meglepő helyzetével.
A mozgás mutassa meg a megoldás lépéseit, majd a következményt. Egy kameraközelítés önmagában nem magyarázat.
Válts a teljes helyzet és a lényeges részlet között. A fejezethez illően válassz például kísérletet, összehasonlítást vagy rövid történetet.
A képletet, mennyiséget vagy pontos ábrát a megfelelő pillanatban az overlay mutassa, a mesélő értelmezze a látottakat.
Záráskor a gyerek a látottak alapján maga is ki tudja mondani, mi történt és miért.` : "");
  const brief = `Évfolyam: ${input.classroom || "felnőtt"}\nTantárgy: ${input.subject}\nA lecke címe: ${input.title}\nA fejezet címe: ${input.heading}\nA fejezet ábrablokkjainak indexei (lessonVisual): ${input.animateIndexes.length ? input.animateIndexes.join(", ") : "nincs ábra — a lessonVisual nem használható"}\n\nA fejezet szövege:\n${input.source.slice(0, 6000)}`;
  let answer = await deps.chat(system, brief);
  let result = checkDraftAnswer(answer, band, input);
  for (let round = 2; round <= CLIP_DRAFT_ROUNDS && "problems" in result; round++) {
    const repair = `${brief}\n\nAz előző válaszod:\n${answer.slice(0, 5000)}\n\nEz nem felelt meg, javítsd ki, és add vissza a TELJES JSON-t:\n- ${result.problems.join("\n- ")}${sayLengthHint(answer, band)}`;
    answer = await deps.chat(system, repair);
    result = checkDraftAnswer(answer, band, input);
  }
  return result;
}

export type ChapterStats = {
  images: number; imageRetries: number; imageCalls: number; imageRewrites: number; imageFallbacks: number; audio: number; audioRetries: number; audioImperfect: number;
  videos: number; videoFailures: number; videoSeconds: number; bytes: number; chats: number; checks: number; speeches: number;
  /** KISFILM-HANG-TERMESZETES: the voice cost of the completed speech calls (characters × price, or the unit price per call). */
  ttsUsd?: number;
  languageUsd?: number;
};

/**
 * Egységárak a fejezetenkénti költségnaplóhoz (USD). Mozgókép: Seedance 2.0 Mini 480p, mérve 0,035 USD/mp (2026-11-22-kisfilm-
 * videomodell.md). A szöveg és képkapu tényleges díját a szolgáltató közli. Ha ez hiányzik, az Astra árával becsülünk
 * (a képkapunál 4000 bemeneti, 900 kimeneti token). A kép és a hang becslése változatlan.
 */
export const CLIP_UNIT_USD = { chat: codeChatReserveUsd(), check: (4_000 * 10 + 900 * 40) / 1e6, image: 0.05, speech: 0.002, videoSecond: 0.035 } as const;
/** Egy fejezet becsült szolgáltatói költsége a hívásszámokból. */
export function clipChapterCostUsd(stats: Pick<ChapterStats, "chats" | "checks" | "speeches" | "videoSeconds" | "imageCalls" | "ttsUsd" | "languageUsd">): number {
  const u = CLIP_UNIT_USD;
  const usd = (stats.languageUsd ?? stats.chats * u.chat + stats.checks * u.check) + stats.imageCalls * u.image + (stats.ttsUsd ?? stats.speeches * u.speech) + stats.videoSeconds * u.videoSecond;
  return Math.round(usd * 1000) / 1000;
}

/**
 * Egy jelenet kezdőképe legfeljebb ennyi képgenerálással készül (költségplafon): eredeti → a bukás okára célzott kiegészítés →
 * a szövegmodell által átírt helyzet → írható felület nélküli tartalék. KISFILM-KEPKAPU-GYOKEROK (mérve 2026-11-29, 100 bukás): a
 * régi út ugyanazt az utasítást küldte újra, és a második bukás az egész fejezetet buktatta.
 */
export const CLIP_IMAGE_ATTEMPTS = 4;

const REWRITE_SYSTEM = `You rewrite ONE first-frame description for a short animated school lesson clip. The picture generator failed a quality check (reason below).
Write a NEW concrete, drawable moment that still shows the idea of the narration, using only characters and simple physical objects.
Forbidden in the picture: any writing surface (paper, page, book, notebook, board, card, sign, label, screen, map, flag, scroll, tablet, printed packaging), letters, digits, symbols, weapons of any kind, anything scary.
Answer with JSON only: {"image": "<the new picture in English, 1-2 sentences>", "motion": "<English, 1 sentence: what moves in THIS new picture>", "alt": "<short Hungarian description of THIS new picture for blind users, max 150 characters>"}`;

/** Az átírt jelenet: új kép, a hozzá illő mozgás és képleírás (a régi `motion` / `alt` a lecserélt tárgyakról szólna — PR #702 review). */
export type SceneRewrite = { image: string; motion: string; alt: string };

/** A jelenet képleírásának átírása a kapu megjegyzésével; használhatatlan (írásfelületes, fegyveres, hiányos, túl hosszú) válasznál null. */
export async function rewriteSceneBrief(scene: { image: string; say: string }, note: string, deps: Pick<ClipDeps, "chat">): Promise<SceneRewrite | null> {
  let answer: string;
  try { answer = await deps.chat(REWRITE_SYSTEM, `Narration (Hungarian): ${scene.say}\nOriginal description: ${scene.image}\nWhy it failed: ${note}`); }
  catch (error) { if (error instanceof ClipAbortError) throw error; logger.warn(`[lesson-clips] a képleírás átírása nem sikerült: ${describe(error)}`); return null; }
  const parsed = parseJsonObject(answer) as Record<string, unknown> | null;
  const field = (key: string) => (typeof parsed?.[key] === "string" ? (parsed[key] as string).replace(/\s+/g, " ").trim() : "");
  const image = field("image"), motion = field("motion"), alt = field("alt");
  if (image.length < 20 || image.length > 400 || CLIP_IMAGE_WRITING.test(image) || CLIP_IMAGE_WEAPON.test(image)) return null;
  if (motion.length < 10 || motion.length > 300 || CLIP_IMAGE_WEAPON.test(motion) || alt.length < 5 || alt.length > 160) return null;
  return { image, motion, alt };
}

/** A létra hívásszámai; a hívó adja át, így a kimerült (dobó) létra hívásai is bekerülnek a költségnaplóba (PR #702 review). */
export type FrameTally = { attempts: number; checks: number; chats: number };
export type FirstFrame = { image: { bytes: Buffer; mime: string }; brief: string; motion: string | null; alt: string | null; attempts: number; rewritten: boolean; fallback: boolean; checks: number; chats: number };

/**
 * Egy jelenet kezdőképe a létrán (legfeljebb `CLIP_IMAGE_ATTEMPTS` kép). A képhívás hibája (pl. a szolgáltató tartalomszűrője,
 * HTTP 400) és az üres kapuválasz egy-egy próbálkozás; a leállítás (`ClipAbortError`) és a testvérjelenet hibája (`alive`) azonnal
 * megszakít. A tartalék foknál a kapu `matches` jelzője nem számít, csak a szöveg és a biztonság. Lecserélt helyzetnél (átírás,
 * tartalék) a `motion` / `alt` az új képhez tartozik; null: az eredeti jelenet mezői maradnak.
 */
export async function sceneFirstFrame(scene: { image: string; say: string }, band: DesignThemeId, deps: Pick<ClipDeps, "chat" | "image" | "check">, alive: () => void = () => undefined, tally: FrameTally = { attempts: 0, checks: 0, chats: 0 }): Promise<FirstFrame> {
  const notes: string[] = [];
  let last: ClipFrameVerdict = { ok: false, note: "" };
  let rewritten = false;
  const tryOnce = async (brief: string, fix: string, fallback: boolean): Promise<{ bytes: Buffer; mime: string } | null> => {
    alive();
    tally.attempts++;
    let image: { bytes: Buffer; mime: string };
    try { image = await deps.image(clipImagePrompt(brief, band, fix)); }
    catch (error) {
      if (error instanceof ClipAbortError) throw error;
      alive();
      last = { ok: false, note: `kép: ${describe(error)}` };
      notes.push(last.note);
      return null;
    }
    alive();
    tally.checks++;
    const verdict = await deps.check(image, brief);
    alive();
    if (verdict.ok || (fallback && verdict.text === false && verdict.unsafe === false)) return image;
    last = verdict;
    notes.push(verdict.note);
    return null;
  };
  const done = (image: { bytes: Buffer; mime: string }, brief: string, fallback: boolean, motion: string | null = null, alt: string | null = null): FirstFrame =>
    ({ image, brief, motion, alt, attempts: tally.attempts, rewritten, fallback, checks: tally.checks, chats: tally.chats });
  let image = await tryOnce(scene.image, "", false);
  if (image) return done(image, scene.image, false);
  image = await tryOnce(scene.image, clipImageFix(last), false);
  if (image) return done(image, scene.image, false);
  alive();
  tally.chats++;
  const rewrite = await rewriteSceneBrief(scene, last.note, deps);
  if (rewrite) {
    rewritten = true;
    image = await tryOnce(rewrite.image, clipImageFix(last), false);
    if (image) return done(image, rewrite.image, false, rewrite.motion, rewrite.alt);
  }
  image = await tryOnce(CLIP_FALLBACK_SCENE, clipImageFix(last), true);
  if (image) return done(image, CLIP_FALLBACK_SCENE, true, CLIP_FALLBACK_MOTION, CLIP_FALLBACK_ALT);
  throw new Error(`a kezdőkép ${tally.attempts} próbálkozás után is megbukott a minőségkapun (${notes.map((n) => n.slice(0, 60)).join(" / ")})`);
}

/**
 * Naplóbiztos hibaleírás a kisfilm-út MINDEN naplóhatárára (#529 vak kör 1 L1, hibaosztály): egy URL-ből csak a host marad (az útvonal
 * és a lekérdezés hozzáférési adatot hordozhat — aláírt letöltési cím), a hitelesítő címkék (token, secret, authorization, …) és a sor
 * további része kitakarva; legfeljebb 200 karakter.
 */
export function clipLogDetail(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const noUrls = raw.replace(/\bhttps?:\/\/[^\s"'<>()]+/gi, (url) => {
    try { return `[cím: ${new URL(url).host}]`; } catch { return "[cím]"; }
  });
  return redactCredentials(noUrls).slice(0, 200);
}

const describe = clipLogDetail;

/** Egy mondat hangja legfeljebb ennyiszer készül el, amíg a visszaírt szöveg betűre nem egyezik. */
export const CLIP_SPEECH_ATTEMPTS = 3;
const letters = (text: string) => spokenHu(text).normalize("NFC").toLocaleLowerCase("hu").replace(/[^\p{L}]/gu, "")
  // A felismerő „4-gyel” alakja kiírva „négygyel”, a szövegben „néggyel”: ugyanaz a hang.
  .replace(/gygy/g, "ggy");
/**
 * A hangkapu mértéke: az elmondandó és a visszahallott szöveg szerkesztési távolsága, csak a betűkön (írásjel, szóköz, kis- és nagybetű
 * nem számít; az ékezet IGEN — mérve 2026-11-10: a hangmodell „síkság” helyett „síkség”-et mondott). A számjegyek mindkét oldalon
 * szavakká íródnak (a felismerő a kimondott számot számjeggyel adja vissza). 0: betűre egyezik.
 */
export function speechDistance(expected: string, heard: string): number {
  const a = letters(expected), b = letters(heard);
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * KISFILM-NYELVI-NATIV-HANG: with marked foreign segments the Hungarian recognizer hears the native words in its own way — the
 * foreign segment is a wildcard slot AT ITS POSITION (it may absorb up to 2x its letters + 3 of the transcript for free); every
 * other transcript letter, also an extra Hungarian word ("nem"), counts as an edit.
 */
export function heardDistance(say: string, heard: string): number {
  if (!hasLangMarks(say)) return speechDistance(say, heard);
  const b = letters(heard);
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (const seg of langSegments(say)) {
    const next: number[] = [];
    if (seg.lang) {
      const cap = letters(seg.text).length * 2 + 3;
      for (let j = 0; j <= b.length; j++) {
        let best = Infinity;
        for (let m = 0; m <= j; m++) best = Math.min(best, row[j - m] + Math.max(0, m - cap));
        next[j] = best;
      }
    } else {
      const a = letters(seg.text);
      let cur = row;
      for (let i = 1; i <= a.length; i++) {
        const n = [cur[0] + 1];
        for (let j = 1; j <= b.length; j++) n[j] = Math.min(cur[j] + 1, n[j - 1] + 1, cur[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        cur = n;
      }
      for (let j = 0; j <= b.length; j++) next[j] = cur[j];
    }
    row = next;
  }
  return row[b.length];
}

/** Egy mondat hangja a hangkapuval: a betűre egyező változat, különben a próbálkozások közül a legpontosabb. */
/** `alive`: minden hang- és hangkapuhívás ELŐTT; testvérjelenet hibájakor dob, így nem indul újabb fizetős hívás (Copilot-review #418). */
export async function speakChecked(say: string, voice: ClipBandStyle["voice"], deps: Pick<ClipDeps, "speech" | "hear">, alive: () => void = () => undefined): Promise<{ bytes: Buffer; attempts: number; distance: number | null; usd: number }> {
  let best: { bytes: Buffer; distance: number | null } | null = null;
  // KISFILM-HANG-TERMESZETES: every completed attempt is paid — by characters when the provider reports it, else the unit price.
  let usd = 0;
  for (let attempt = 1; attempt <= CLIP_SPEECH_ATTEMPTS; attempt++) {
    // A hangmodell a kimondott alakot kapja („százhúsz méter”, „há-cé-el”), a felirat az írottat mutatja.
    alive();
    const bytes = await deps.speech!(spokenHu(say), voice);
    usd += typeof bytes.usd === "number" ? bytes.usd : CLIP_UNIT_USD.speech;
    if (!deps.hear) return { bytes, attempts: attempt, distance: null, usd };
    alive();
    let distance: number | null;
    try { distance = heardDistance(say, await deps.hear(bytes)); } catch (error) { logger.warn(`[lesson-clips] a hangkapu nem érhető el, a hang ellenőrzés nélkül megy tovább: ${describe(error)}`); return { bytes, attempts: attempt, distance: null, usd }; }
    if (!best || best.distance === null || distance < best.distance) best = { bytes, distance };
    if (distance === 0) return { bytes, attempts: attempt, distance: 0, usd };
  }
  return { ...best!, attempts: CLIP_SPEECH_ATTEMPTS, usd };
}

/**
 * Egy fejezet kisfilmje: forgatókönyv → jelenetenként párhuzamosan kezdőkép (+ minőségkapu, egy újrapróba) → hang → mozgókép
 * (+ átkódolás). A mozgókép vagy a hang hibája nem buktatja a kisfilmet (állókép / tartalék hang); kezdőkép nélkül a kisfilm sikertelen.
 */
export async function makeChapterClip(input: ClipInput, band: DesignThemeId, deps: ClipDeps, putMedia: PutMedia): Promise<{ clip: Clip2; stats: ChapterStats; voice: string | null } | { problems: string[] }> {
  // KISFILM-KLIP-HANG-TAROLAS: remembers provider → voice name, the finished scenes give the stored voice label.
  const voices = recordChapterVoice(deps);
  // A párhuzamos jelenetek minden próbájának saját díja van, az elutasított képeké is.
  let languageUsd = 0;
  async function metered<T>(estimate: number, call: (report: (usd: number) => void) => Promise<T>): Promise<T> {
    let cost = estimate;
    try { return await call(usd => { cost = usd; }); }
    finally { languageUsd += cost; }
  }
  deps = { ...voices.deps,
    chat: (system, user) => metered(codeChatReserveUsd(system, user), report => voices.deps.chat(system, user, report)),
    check: (image, scene) => metered(CLIP_UNIT_USD.check, report => voices.deps.check(image, scene, report)),
  };
  let draftCalls = 0;
  const written = await writeDraft(input, band, { chat: (system, user) => { draftCalls++; return deps.chat(system, user); } });
  if ("problems" in written) return { problems: [...written.problems, `(${draftCalls} szöveghívás)`] };
  // KISFILM-HANG-TERMESZETES: the narrator comes from the subject (humanities: Lilla, sciences: Bence), not from the band.
  const voice = clipVoiceFor(input.subject, input.classroom);
  const stats: ChapterStats = { images: 0, imageRetries: 0, imageCalls: 0, imageRewrites: 0, imageFallbacks: 0, audio: 0, audioRetries: 0, audioImperfect: 0, videos: 0, videoFailures: 0, videoSeconds: 0, bytes: 0, chats: draftCalls, checks: 0, speeches: 0 };
  const put: PutMedia = async (kind, mime, bytes) => { stats.bytes += bytes.length; return putMedia(kind, mime, bytes); };
  // Egy jelenet hibájakor a testvérjelenetek a következő lépésük előtt leállnak (nem költenek, nem írnak médiát), és a fejezet csak
  // mindegyik lezárulása után tér vissza — így a következő fejezet nem indulhat a régi jelenetek mellett (vak kör L1).
  let failure: { error: unknown } | null = null;
  const alive = () => { if (failure) throw failure.error; };
  try {
    const settled = await Promise.allSettled(written.draft.scenes.map(async (scene) => { try {
      const tally: FrameTally = { attempts: 0, checks: 0, chats: 0 };
      let frame: FirstFrame;
      // A kimerült létra hívásai is a költségnaplóba kerülnek (a `sceneFirstFrame` ilyenkor dob).
      try { frame = await sceneFirstFrame(scene, band, deps, alive, tally); }
      finally { stats.imageCalls += tally.attempts; stats.chats += tally.chats; stats.checks += tally.checks; }
      const image = frame.image;
      const motion = frame.motion ?? scene.motion;
      stats.imageRetries += frame.attempts - 1;
      if (frame.rewritten && !frame.fallback) stats.imageRewrites++;
      if (frame.fallback) { stats.imageFallbacks++; logger.warn(`[lesson-clips] a kezdőkép a tartalék kompozícióval készült (${frame.attempts} próbálkozás): „${scene.image.slice(0, 80)}”`); }
      stats.images++;
      const still = await deps.still(image);
      alive();
      const imageId = await put("image", "image/webp", still);
      let audio: string | undefined, ms: number | undefined, tts: string | undefined;
      alive();
      if (deps.speech) {
        try {
          const spoken = await speakChecked(scene.say, voice, deps, alive);
          tts = (spoken.bytes as Buffer & { tts?: string }).tts;
          // Tulajdonosi döntés 2026-11-30: a mesélő ~5%-kal gyorsabban (csak az új kisfilmek; a meglévők változatlanok).
          const bytes = await narrationTempo(spoken.bytes, deps);
          stats.audioRetries += spoken.attempts - 1;
          stats.speeches += spoken.attempts;
          stats.ttsUsd = (stats.ttsUsd ?? 0) + spoken.usd;
          if (spoken.distance) { stats.audioImperfect++; logger.warn(`[lesson-clips] a hang ${spoken.attempts} próbálkozás után sem egyezik betűre (eltérés: ${spoken.distance} betű): „${scene.say.slice(0, 60)}”`); }
          const length = deps.audioMs(bytes);
          alive();
          audio = await put("audio", "audio/mpeg", bytes);
          if (length >= 500) ms = Math.min(60_000, length);
          stats.audio++;
        } catch (error) {
          if (failure) throw failure.error;
          logger.warn(`[lesson-clips] a hang nem készült el, a tartalék hang szól: ${describe(error)}`);
        }
      }
      let video: string | undefined;
      alive();
      if (deps.video) {
        try {
          const seconds = Math.min(12, Math.max(4, Math.ceil((ms ?? scene.say.length * 65) / 1000)));
          stats.videoSeconds += seconds;
          const small = await deps.video(image, `${motion} Keep exactly the art style, colours and characters of the first frame. Smooth, lively cartoon animation. No text, no captions.`, seconds);
          alive();
          if (small && small.length <= CLIP_VIDEO_MAX_BYTES) { video = await put("video", "video/mp4", small); stats.videos++; }
          else { stats.videoFailures++; logger.warn(`[lesson-clips] a mozgókép nem tárolható (${small ? `${small.length} bájt` : "nincs ffmpeg / az átkódolás nem sikerült"}) — a jelenet állóképes`); }
        } catch (error) {
          // A leállítás (ClipAbortError) és a testvérjelenet hibája megszakítja a jelenetet; a többi mozgóképhiba csak állóképet jelent.
          if (error instanceof ClipAbortError || failure) throw failure?.error ?? error;
          stats.videoFailures++;
          logger.warn(`[lesson-clips] a mozgókép nem készült el, a jelenet állóképes: ${describe(error)}`);
        }
      }
      return { imageId, alt: frame.alt ?? scene.alt, say: scene.say, audio, ms, tts, video, overlay: scene.overlay };
    } catch (error) { failure ??= { error }; throw error; } }));
    if (failure) throw (failure as { error: unknown }).error;
    const scenes = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    await unifyVoice(scenes, voice, deps, put, stats);
    const clip = clip2Schema.safeParse({
      v: 2, band, title: written.draft.title,
      shots: scenes.map((s) => ({ image: s.imageId, alt: s.alt })),
      scenes: scenes.map((s, i) => ({ say: s.say, ...(s.audio ? { audio: s.audio } : {}), ...(s.ms ? { ms: s.ms } : {}), ...(s.video ? { video: s.video } : {}), shot: i, camera: s.video ? "still" as const : (["in", "left", "out", "right"] as const)[i % 4], ...(s.overlay ? { overlay: s.overlay } : {}) })),
    });
    if (!clip.success) return { problems: clip.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`) };
    stats.languageUsd = Number(languageUsd.toFixed(9));
    return { clip: clip.data, stats, voice: voices.label(scenes) };
  } catch (error) {
    if (error instanceof ClipAbortError) throw error;
    // A bukott fejezet költsége is a naplóba kerül (a már lezárult jelenetek és a forgatókönyv hívásai alapján).
    stats.languageUsd = Number(languageUsd.toFixed(9));
    return { problems: [describe(error), `eddig ≈${clipChapterCostUsd(stats)} USD (${stats.chats} szöveghívás, ${stats.checks} képkapu)`] };
  }
}

/**
 * Tulajdonosi döntés 2026-11-30: a női mesélőhang (Aoede) ~5%-kal gyorsabban szól — a kész mp3 ffmpeg `atempo`-val (hangmagasság
 * változatlan) gyorsul; az időzítés (hossz, szóidő) a gyorsított hangból / 1/1,05-tel skálázva jön. Csak új kisfilmekre.
 */
export const CLIP_NARRATION_TEMPO = 1.05;
/** A hang a mesélő-tempóval; tempó-szolgáltató nélkül vagy hibánál az eredeti hang (figyelmeztetéssel). A `tts` jelölő megmarad. */
export async function narrationTempo(bytes: Buffer, deps: Pick<ClipDeps, "tempo">, factor = CLIP_NARRATION_TEMPO): Promise<Buffer> {
  if (!deps.tempo || factor === 1) return bytes;
  try {
    return Object.assign(await deps.tempo(bytes, factor), { tts: (bytes as Buffer & { tts?: string }).tts });
  } catch (error) {
    if (error instanceof ClipAbortError) throw error;
    logger.warn(`[lesson-clips] a mesélő-tempó nem alkalmazható, az eredeti hang marad: ${clipLogDetail(error)}`);
    return bytes;
  }
}

/**
 * KISFILM-HANG-EGYSEG (tulajdonosi döntés): egy kisfilmben EGY narrátorhang szól. Ha egy jelenet hangja az évfolyam mesélője
 * hibája miatt a tartalék mesélőtől jött, a fejezet MINDEN jelenete újra elkészül azon a tartalékhangon (a sorrendben
 * leghátsó használt szolgáltatón). Ha az egységesítés egy jelenetnél nem sikerül, a régi hang marad (figyelmeztetéssel).
 */
export async function unifyVoice(
  scenes: Array<{ say: string; audio?: string; ms?: number; tts?: string }>, voice: ClipBandStyle["voice"], deps: Pick<ClipDeps, "speech" | "hear" | "audioMs" | "ttsOrder" | "tempo">,
  put: PutMedia, stats: Pick<ChapterStats, "speeches" | "audioRetries" | "ttsUsd">, opts: { tempo?: boolean; text?: (scene: { say: string }) => string } = {},
): Promise<string | null> {
  const order = deps.ttsOrder ?? [];
  // KISFILM-NYELVI-NATIV-HANG: a step spoken only by the native chain carries a native provider tag (not in the narrator chain): it is
  // no narrator — neither a unification target nor re-spoken (its native audio stays).
  const narrator = (tag: string | undefined): tag is string => !!tag && (!order.length || order.includes(tag));
  const used = scenes.flatMap((s) => (narrator(s.tts) ? [s.tts] : []));
  const kinds = [...new Set(used)];
  if (kinds.length < 2 || !deps.speech) return null;
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : -1);
  // Ismert sorrendnél a leghátsó (a tartalék); ismeretlennél a legkevesebb jelenetben használt (a tartalék tipikusan kisebbség).
  const target = order.length ? [...kinds].sort((a, b) => rank(b) - rank(a))[0] : [...kinds].sort((a, b) => used.filter((u) => u === a).length - used.filter((u) => u === b).length)[0];
  logger.warn(`[lesson-clips] vegyes hang a fejezetben (${kinds.join(", ")}) — az egész kisfilm ${target} hangon készül`);
  const speech = deps.speech;
  for (const scene of scenes) {
    if (!narrator(scene.tts) || scene.tts === target) continue;
    try {
      // KISFILM-NYELVI-NATIV-HANG: `text` gives the marked narration (the foreign segments stay with the native voice).
      const spoken = await speakChecked(opts.text ? opts.text(scene) : scene.say, voice, { speech: (text, v) => speech(text, v, { only: target }), hear: deps.hear });
      stats.speeches += spoken.attempts;
      stats.audioRetries += spoken.attempts - 1;
      stats.ttsUsd = (stats.ttsUsd ?? 0) + spoken.usd;
      // A videós kisfilm egységesített hangja is a gyorsított tempót kapja; a kódos út a tempót maga alkalmazza (`tempo: false`).
      const bytes = opts.tempo === false ? spoken.bytes : await narrationTempo(spoken.bytes, deps);
      const length = deps.audioMs(bytes);
      scene.audio = await put("audio", "audio/mpeg", bytes);
      scene.ms = length >= 500 ? Math.min(60_000, length) : undefined;
      scene.tts = target;
    } catch (error) {
      if (error instanceof ClipAbortError) throw error;
      logger.warn(`[lesson-clips] a hang egységesítése nem sikerült, a jelenet a régi hangon marad: ${describe(error)}`);
    }
  }
  return target;
}

async function inBatches<T>(items: readonly T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
}

export type ClipRoundReport = { made: number; failed: number; lessons: number; videos: number; stoppedByBudget: boolean; stoppedByMemory: boolean };
/** A háttérfolyamat egy köre, zár alatt: a friss leckék hiányzó kisfilmjei a napi plafonig és a tárkeretig. */
export async function runClipRound(store: ClipStore, deps: ClipDeps, mode: ClipMode, opts: { dailyLimit: number; mediaBudgetBytes: number; model: string; rss?: () => number; shouldStop?: () => boolean; genMode?: ClipGenMode; textModel?: string; film?: boolean }): Promise<ClipRoundReport | null> {
  if (mode !== "auto") return null;
  // Memóriaőr: ha a folyamat már sokat foglal, a kör kimarad — a gyártás soha nem dönthetik be a szervert.
  const rss = () => opts.rss?.() ?? 0;
  if (overMemory(rss(), "a kör")) return null;
  return store.exclusive(async (signal) => {
    const report: ClipRoundReport = { made: 0, failed: 0, lessons: 0, videos: 0, stoppedByBudget: false, stoppedByMemory: false };
    let stopped = false;
    const pruned = await store.pruneOrphanMedia(CLIP_ORPHAN_GRACE_MS);
    if (pruned.rows) logger.info(`[lesson-clips] ${pruned.rows} árva média törölve (${Math.round(pruned.bytes / 1024)} kB)`);
    const today = new Set(await store.lessonsToday());
    for (const lesson of await store.freshLessons(CLIP_CATCHUP_DAYS)) {
      const parsed = parseLesson(lesson.json);
      if (!parsed) continue;
      const code = usesCodeForLesson(lesson, parsed.subject, opts.genMode ?? "video");
      const rows = await store.rows(lesson.id), todo = clipTodo(parsed, rows, code), film = !!opts.film && code && lessonGetsFilms(rows);
      if (!todo.length) continue;
      if (!today.has(lesson.id)) {
        if (today.size >= opts.dailyLimit) continue;
        today.add(lesson.id);
      }
      report.lessons++;
      const band = clipBandFor(parsed.classroom);
      await inBatches(todo, CLIP_PARALLEL, async (section) => {
        // Tárkeret: a tábla ne nőhessen korlát nélkül (mérve: egy fejezet néhány MB).
        if (report.stoppedByBudget || (await store.mediaBytes()) >= opts.mediaBudgetBytes) { report.stoppedByBudget = true; return; }
        // Memóriaőr fejezetenként is: egy kör sok fejezetet visz végig (review M2).
        if (report.stoppedByMemory || overMemory(rss(), "a következő fejezet")) { report.stoppedByMemory = true; return; }
        // Leállításkor új fejezet nem indul (vak kör L5).
        if (stopped || signal?.aborted || opts.shouldStop?.()) { stopped = true; return; }
        const base = { lessonId: lesson.id, sectionIndex: section.sectionIndex, heading: section.heading, sourceHash: section.hash, attempts: section.attempts + 1, model: opts.model, producer: "server" as const };
        if (code) {
          // KISFILM-KODBOL K3: kódos kisfilm (JSON + hang, kép és mozgókép nélkül).
          const done = await makeAndStoreCodeClip(store, deps, { lessonId: lesson.id, lesson: parsed, section, attempts: section.attempts + 1, band, textModel: opts.textModel, producer: "server", film });
          if (done.status === "abort") { stopped = true; return; }
          if (done.status === "ready") report.made++; else report.failed++;
          return;
        }
        let result: Awaited<ReturnType<typeof makeChapterClip>>;
        try {
          result = await makeChapterClip({ studioVideo: lesson.studioVideo, title: parsed.title, subject: parsed.subject, classroom: parsed.classroom, heading: section.heading, source: section.source, animateIndexes: animateBlockIndexes(parsed, section.sectionIndex) }, band, deps, store.putMedia);
        } catch (error) {
          if (!(error instanceof ClipAbortError)) throw error;
          // A leállítás miatt megszakított fejezet nem kap hibás sort (nem ég el próbálkozás): a következő induláskor újra próbál.
          stopped = true;
          logger.warn(`[lesson-clips] leállítás miatt megszakadt (${lesson.id} / ${section.sectionIndex + 1}. fejezet) — a következő induláskor újra próbál`);
          return;
        }
        if ("clip" in result) {
          await store.upsert({ ...base, status: "ready", clip: result.clip, voice: result.voice });
          report.made++; report.videos += result.stats.videos;
          logger.info(`[lesson-clips] kész: ${lesson.id} / ${section.sectionIndex + 1}. fejezet — ${result.stats.images} kép (${result.stats.imageRetries} újrapróba, ${result.stats.imageRewrites} átírt, ${result.stats.imageFallbacks} tartalék), ${result.stats.audio} hang (${result.stats.audioRetries} újrapróba, ${result.stats.audioImperfect} pontatlan), ${result.stats.videos} mozgókép (${result.stats.videoFailures} nélkül), ${Math.round(result.stats.bytes / 1024)} kB — hívások: ${result.stats.chats} szöveg, ${result.stats.checks} képkapu, ${result.stats.speeches} hang, ${result.stats.videoSeconds} mp mozgókép; becsült költség ≈${clipChapterCostUsd(result.stats)} USD`);
          return;
        }
        // Leállítás közben a hiba többnyire az elvágott kérésé: a fejezet nem kap hibás sort (nem ég el próbálkozás; 2. vak kör L2).
        if (signal?.aborted || opts.shouldStop?.()) { stopped = true; return; }
        await store.upsert({ ...base, status: "failed", clip: { promptVersion: CLIP_PROMPT_VERSION } });
        report.failed++;
        logger.warn(`[lesson-clips] nem készült el (${lesson.id} / ${section.sectionIndex + 1}. fejezet, ${base.attempts}. kör): ${result.problems.join(" | ").slice(0, 300)}`);
      });
      if (report.stoppedByBudget) { logger.warn("[lesson-clips] a tárkeret betelt (LESSON_CLIP_MEDIA_MAX_MB) — a gyártás megáll"); break; }
      if (report.stoppedByMemory || stopped) break;
    }
    return report;
  });
}

/** `credits`: ElevenLabs credits of the chapter (KISFILM-ELEVENLABS-KOLTSEG; the fee is already inside `usd`). */
export type CodeClipOutcome = { status: "ready" | "failed" | "abort"; usd: number; credits?: number; variant?: string; steps?: number; ms?: number; problems?: string[];
  /** KISFILM-KLIP-HANG-TAROLAS: the stored narrating voice of a ready chapter (also lands in the backfill ledger). */
  voice?: string | null };
/** Tulajdonosi döntés 2026-12-29: csak az új tananyag kap videófilmet (F24); amelyik leckének már van régi kisfilmje, az a régi formában marad. */
export const lessonGetsFilms = (rows: readonly Pick<ClipRow, "status" | "clip">[]): boolean => {
  const ready = rows.filter((r) => r.status === "ready");
  return !ready.length || ready.some((r) => (r.clip as { v?: unknown } | null)?.v === 5);
};
/**
 * KISFILM-KODBOL K3: egy fejezet kódos kisfilmje és a sora (kész / sikertelen). A pótló szkript (scripts/kisfilm-kod-potlas.mts) is
 * ezt hívja — egy út, egy költségnapló. "abort": leállítás miatt megszakadt (nincs sor, nem ég el próbálkozás).
 */
export async function makeAndStoreCodeClip(store: Pick<ClipStore, "upsert" | "putMedia">, deps: ClipDeps, job: { lessonId: string; lesson: Lesson; section: EligibleSection; attempts: number; band: DesignThemeId; textModel?: string; producer: ClipProducer; film?: boolean }): Promise<CodeClipOutcome> {
  const { lesson, section } = job;
  const base = { lessonId: job.lessonId, sectionIndex: section.sectionIndex, heading: section.heading, sourceHash: section.hash, attempts: job.attempts, model: `code:${job.textModel ?? "text"}`, producer: job.producer };
  // Durable attempt claim BEFORE the paid calls: a crash after the provider bill cannot re-bill the same numbered attempt on restart.
  await store.upsert({ ...base, status: "failed", clip: { promptVersion: CLIP_PROMPT_VERSION, codeVersion: CODE_CLIP_VERSION, costUsd: 0, claimed: true } });
  let result: Awaited<ReturnType<typeof makeChapterCodeClip>>;
  let filmUsd = 0;
  try {
    // F24: az első próbálkozás vegyes videófilm; ha nem sikerül, ugyanebben a körben az ábrás kisfilm készül — a fejezet nem marad film nélkül.
    if (job.film && job.attempts <= 1) {
      const film = await makeChapterMovie({ title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: section.heading, source: section.source, animateIndexes: [] }, job.band, deps, store.putMedia);
      filmUsd = codeClipCostUsd(film.stats);
      const place = `${job.lessonId} / ${section.sectionIndex + 1}. fejezet`;
      if ("clip" in film) {
        await store.upsert({ ...base, model: `movie:${job.textModel ?? "text"}`, status: "ready", clip: film.clip, voice: film.voice });
        logger.info(`[lesson-movies] kész: ${place} — ${film.clip.steps.length} jelenet (${film.clip.steps.filter((x) => x.video).length} mozgókép), ${Math.round(film.stats.ms / 100) / 10} mp, ${film.stats.chats} modellhívás, ${Math.round(film.stats.bytes / 1024)} kB; költség ≈${filmUsd} USD (szöveg ${(film.stats.chatUsd ?? 0).toFixed(3)}, kép és mozgókép ${(film.stats.mediaUsd ?? 0).toFixed(3)})`);
        return { status: "ready", usd: filmUsd, variant: "movie", steps: film.clip.steps.length, ms: film.stats.ms, voice: film.voice };
      }
      logger.warn(`[lesson-movies] nem készült el, ábrás kisfilm következik (${place}, ≈${filmUsd} USD): ${film.problems.join(" | ").slice(0, 400)}`);
    }
    const theme = (lesson as { experience?: { theme?: string } }).experience?.theme;
    result = await makeChapterCodeClip({ title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: section.heading, source: section.source, animateIndexes: [], lessonId: job.lessonId, sectionIndex: section.sectionIndex, theme }, job.band, deps, store.putMedia);
  } catch (error) {
    if (error instanceof ClipAbortError) {
      // K5d review T2: carry partial cost (TTS calls already made) so the spend log is accurate
      const partialUsd = filmUsd + (error.partialStats ? codeClipCostUsd({ ...{ chats: 0, speeches: 0, hears: 0, timings: 0, audioRetries: 0, audioImperfect: 0, ms: 0, bytes: 0 }, ...error.partialStats }) : 0);
      logger.warn(`[lesson-clips] leállítás miatt megszakadt (${job.lessonId} / ${section.sectionIndex + 1}. fejezet, kódos, ≈${partialUsd} USD részköltség)`);
      // The abort burns no attempt: give the claimed one back.
      await store.upsert({ ...base, attempts: Math.max(0, job.attempts - 1), status: "failed", clip: { promptVersion: CLIP_PROMPT_VERSION, codeVersion: CODE_CLIP_VERSION, costUsd: partialUsd } });
      return { status: "abort", usd: partialUsd, ...(error.partialStats?.ttsCredits ? { credits: error.partialStats.ttsCredits } : {}), problems: [error.message] };
    }
    throw error;
  }
  const usd = Math.round((filmUsd + codeClipCostUsd(result.stats)) * 10000) / 10000;
  const credits = result.stats.ttsCredits ? { credits: result.stats.ttsCredits } : {};
  if ("clip" in result) {
    await store.upsert({ ...base, status: "ready", clip: result.clip, voice: result.voice });
    logger.info(`[lesson-clips] kódos kész: ${job.lessonId} / ${section.sectionIndex + 1}. fejezet — változat ${result.clip.variant}, ${result.clip.steps.length} lépés, ${Math.round(result.stats.ms / 100) / 10} mp hang (${result.stats.audioRetries} újrapróba, ${result.stats.audioImperfect} pontatlan), ${Math.round(result.stats.bytes / 1024)} kB — hívások: ${result.stats.chats} szöveg, ${result.stats.speeches} hang, ${result.stats.hears} hangkapu, ${result.stats.timings} szóidő; becsült költség ≈${usd} USD`);
    return { status: "ready", usd, ...credits, variant: result.clip.variant, steps: result.clip.steps.length, ms: result.stats.ms, voice: result.voice };
  }
  await store.upsert({ ...base, status: "failed", clip: { promptVersion: CLIP_PROMPT_VERSION, codeVersion: CODE_CLIP_VERSION, costUsd: usd } });
  logger.warn(`[lesson-clips] kódos nem készült el (${job.lessonId} / ${section.sectionIndex + 1}. fejezet, ${job.attempts}. kör, ≈${usd} USD): ${result.problems.join(" | ").slice(0, 300)}`);
  return { status: "failed", usd, ...credits, problems: result.problems.slice(0, 8) };
}

const START_DELAY_MS = 90_000, INTERVAL_MS = 3 * 60_000;
let started = false;
let stopping = false;
let timers: Array<ReturnType<typeof setTimeout>> = [];
let current: Promise<void> | null = null;
/**
 * Leállítás (a szerver rendezett leállása hívja; vak kör L5): új kör és új fejezet nem indul, az időzítők leállnak, a futó kört
 * legfeljebb `waitMs`-ig kivárja. A futó átkódolások leállítása a szolgáltatói rétegé (`abortClipTranscodes`).
 */
export async function stopLessonClipWorker(waitMs = 30_000): Promise<void> {
  stopping = true;
  for (const timer of timers) clearTimeout(timer);
  timers = [];
  if (!current) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([current, new Promise<void>((resolve) => { timer = setTimeout(resolve, waitMs); })]);
  clearTimeout(timer);
}
/** Indítás (csak élesben hívja a szerver). Gyártás csak `auto` módban; különben nem indul időzítő. */
export function startLessonClipWorker(store: ClipStore, makeDeps: () => { deps: ClipDeps; model: string; textModel?: string; maintenance?: () => void; rss?: () => number }, env: Record<string, string | undefined> = process.env): ClipMode {
  const mode = clipsMode(env);
  if (mode !== "auto" || started) return mode;
  started = true;
  const { deps, model, textModel, maintenance, rss } = makeDeps();
  // FLAKE-KISFILM-RSS: a memóriamérés befecskendezhető (teszt); élesben a folyamat valódi RSS-e.
  const opts = { dailyLimit: clipDailyLimit(env), mediaBudgetBytes: clipMediaBudgetBytes(env), model, rss: rss ?? (() => process.memoryUsage().rss), shouldStop: () => stopping, genMode: clipGenerationMode(env), textModel, film: moviesEnabled(env) };
  let running = false;
  const run = async () => {
    if (running || stopping) return;
    running = true;
    let finish: () => void = () => undefined;
    current = new Promise<void>((resolve) => { finish = resolve; });
    try {
      // Karbantartás (munkamappa-söprés) csak gyártó módban, minden kör előtt (2. vak kör L3).
      try { maintenance?.(); } catch (error) { logger.warn("[lesson-clips] a karbantartás nem sikerült:", describe(error)); }
      const r = await runClipRound(store, deps, mode, opts);
      if (r && (r.made || r.failed || r.stoppedByBudget || r.stoppedByMemory)) logger.info(`[lesson-clips] kör: ${r.made} kisfilm kész (${r.videos} mozgókép), ${r.failed} sikertelen, ${r.lessons} lecke${r.stoppedByMemory ? " — memóriaőr miatt megállt" : ""}`);
    } catch (error) {
      logger.warn("[lesson-clips] a kör nem sikerült:", describe(error));
    } finally {
      running = false;
      current = null;
      finish();
    }
  };
  const first = setTimeout(() => void run(), START_DELAY_MS), every = setInterval(() => void run(), INTERVAL_MS);
  first.unref?.(); every.unref?.();
  timers = [first, every];
  return "auto";
}
