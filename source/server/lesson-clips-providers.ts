import { LESSON_ROUTER_MODELS } from "./ai/models";
import { execFile } from "node:child_process";
import { createWriteStream, readdirSync, rmSync, statSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { logger } from "./lib/logger";
import { openPublicResponse, type AddressLookup, type RawRequest, type RawResponse } from "./studio/safe-fetch";
import { CLIP_RSS_LIMIT_BYTES, CLIP_VIDEO_MAX_BYTES, ClipAbortError, clipLogDetail, type ClipDeps } from "./lesson-clips";
import type { ClipFrameVerdict } from "../shared/clip-style";
import { elevenAltNarrator, elevenNarrator, maiNarrator } from "../shared/clip-style";
import { clipTtsOrder, clipTtsSettings, mp3Concat, mp3Tempo, OPENROUTER_MAI_MODEL, OPENROUTER_MAI_USD_PER_MCHAR, OPENROUTER_TTS_MODEL, OPENROUTER_TTS_URL, OPENROUTER_TTS_USD_PER_MCHAR, openRouterTtsBody, type ClipTtsName, type ClipTtsSettings } from "./lesson-clips-tts";

/**
 * A szolgáltatói `job.error` naplózható része (#529 vak kör 1–2 L1): KIZÁRÓLAG a tételesen engedélyezett hibakódok egyike; minden más
 * (szabad szöveg, URL, ismeretlen / átlátszatlan érték — akár hozzáférési adat) helyett „egyéb”.
 */
export const PROVIDER_ERROR_CODES: ReadonlySet<string> = new Set([
  "content_policy", "content_policy_violation", "moderation", "safety", "invalid_request", "invalid_image", "invalid_prompt",
  "rate_limit", "rate_limited", "quota_exceeded", "insufficient_credits", "timeout", "server_error", "internal_error",
  "service_unavailable", "model_not_found", "unsupported_resolution", "unsupported_duration", "cancelled", "expired",
]);
export function providerErrorCode(error: unknown): string {
  if (error === undefined || error === null || error === "") return "";
  const code = typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  return ` (${typeof code === "string" && PROVIDER_ERROR_CODES.has(code) ? code : "egyéb"})`;
}

/** Szolgáltatói JSON-válasz elemzése: hibás JSON-nál fix üzenet (a parser üzenete idézhet a törzsből — #529 vak kör 2 L1). */
export function providerJson<T>(what: string, text: string): T {
  try { return JSON.parse(text) as T; } catch { throw new Error(`${what}: hibás JSON-válasz`); }
}

/**
 * A kisfilm-gyártás valódi szolgáltatói (docs/specs/2026-11-10-fejezet-kisfilmek-v2-p1p2-vegrehajtas.md, D2–D6). A kulcsok csak a
 * kérés fejlécében élnek: naplóba, hibaüzenetbe nem kerülnek.
 */
export const CLIP_TEXT_MODEL = LESSON_ROUTER_MODELS[0];
/**
 * A mozgókép-modell (docs/specs/2026-11-22-kisfilm-videomodell.md): a korábbi `bytedance/seedance-1-5-pro`-t az OpenRouter
 * megszüntette (élesben 404, 2026-11-22). Mérve 5 mp-re: 480p 0,177 USD, 720p 0,381 USD; a lejátszó 960 px-es képén a kettő
 * szemre azonos, ezért 480p. Felülírható: LESSON_CLIP_VIDEO_MODEL, LESSON_CLIP_VIDEO_RESOLUTION.
 */
export const CLIP_VIDEO_MODEL_DEFAULT = "bytedance/seedance-2.0-mini";
export const CLIP_VIDEO_RESOLUTIONS = ["480p", "720p"] as const;
export type ClipVideoResolution = (typeof CLIP_VIDEO_RESOLUTIONS)[number];
export const CLIP_VIDEO_RESOLUTION_DEFAULT: ClipVideoResolution = "480p";
const VIDEO_MODEL_NAME = /^[a-z0-9._-]+\/[a-z0-9._-]+$/;
/** A `lesson_clips.model` oszlop varchar(80) — hosszabb név az upsertnél hibát adna, és a kör minden 3 percben újra költene. */
const VIDEO_MODEL_MAX = 80;
const warnedVideoSetting = new Set<string>();
function warnVideoSettingOnce(name: string): void {
  if (warnedVideoSetting.has(name)) return;
  warnedVideoSetting.add(name);
  logger.warn(`[lesson-clips] érvénytelen ${name} — az alapértéket használom`);
}
/** A mozgókép-modell a környezetből (`szolgáltató/név`), különben az alapérték. */
export function clipVideoModel(env: Record<string, string | undefined> = process.env): string {
  const raw = env.LESSON_CLIP_VIDEO_MODEL?.trim();
  if (!raw) return CLIP_VIDEO_MODEL_DEFAULT;
  if (raw.length <= VIDEO_MODEL_MAX && VIDEO_MODEL_NAME.test(raw)) return raw;
  warnVideoSettingOnce("LESSON_CLIP_VIDEO_MODEL");
  return CLIP_VIDEO_MODEL_DEFAULT;
}
/** A mozgókép felbontása a környezetből (`480p` | `720p`), különben az alapérték. */
export function clipVideoResolution(env: Record<string, string | undefined> = process.env): ClipVideoResolution {
  const raw = env.LESSON_CLIP_VIDEO_RESOLUTION?.trim();
  if (!raw) return CLIP_VIDEO_RESOLUTION_DEFAULT;
  if ((CLIP_VIDEO_RESOLUTIONS as readonly string[]).includes(raw)) return raw as ClipVideoResolution;
  warnVideoSettingOnce("LESSON_CLIP_VIDEO_RESOLUTION");
  return CLIP_VIDEO_RESOLUTION_DEFAULT;
}
export const CLIP_IMAGE_MODEL_OPENAI = "gpt-image-2.5-flare";
export const CLIP_IMAGE_MODEL_OPENROUTER = "bytedance-seed/seedream-5-0-pro";
const OPENROUTER = "https://openrouter.ai/api/v1";
const OPENROUTER_ORIGIN = new URL(OPENROUTER).origin;
/**
 * A szolgáltatói címek szállítása (Copilot-review #418, SSRF; I/O-osztály leltár): a védett út a már élesben futó
 * `server/studio/safe-fetch.ts` közös magja (`openPublicResponse`) — saját HTTP-adapter nincs. Tesztben a feloldás és a nyers kérés
 * csonkolható (`AddressLookup`, `RawRequest`); élesben a `safe-fetch` alapértelmezései (`dns.lookup`, rögzített címre menő `https`).
 */
export type ProviderTransport = { lookup?: AddressLookup; request?: RawRequest };
/** A szolgáltatói választörzsek bájtkorlátja (I/O-osztály leltár): JSON-szöveg, kép (base64 JSON), hang. */
export const CLIP_RESPONSE_LIMITS = { text: 1024 * 1024, image: 24 * 1024 * 1024, audio: 8 * 1024 * 1024 } as const;
/** A lekérdezés JSON-jának bájtkorlátja (4. vak kör L1). */
const POLL_LIMIT = 256 * 1024;
const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);
/**
 * A Node-válasz webes folyamként. 4. vak kör L1: Node 24-en mérve a `Readable.toWeb` alapértelmezése visszanyom (lassú fogyasztónál
 * kb. 32 KiB-ot tölt elő); a teszt ezt a korlátot rögzíti, hogy egy Node-frissítés se tehesse korlátlanná.
 */
export const webBody = (res: Readable): ReadableStream<Uint8Array> => Readable.toWeb(res) as ReadableStream<Uint8Array>;
/** A válasz szövege legfeljebb `max` bájtig; fölötte a törzs lezárul és hiba (I/O-osztály leltár: minden szolgáltatói törzs). */
export async function readLimitedText(res: Response, max: number): Promise<string> {
  return (await readLimitedBytes(res, max)).toString("utf8");
}
/** A válasz bájtjai legfeljebb `max` bájtig; fölötte a törzs lezárul és hiba. */
export async function readLimitedBytes(res: Response, max: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => undefined); throw new Error(`a szolgáltatói válasz nagyobb ${max} bájtnál`); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}
/** A nyers (Node) válasz webes `Response`-ként; a határidő / leállítás jelére a kapcsolat lezárul, a törzs olvasása hibával áll le. */
function rawToResponse(raw: RawResponse, signal: AbortSignal): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(raw.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  if (NULL_BODY_STATUS.has(raw.status)) { raw.destroy(); return new Response(null, { status: raw.status, headers }); }
  const stream = raw.body instanceof Readable ? raw.body : Readable.from(raw.body, { objectMode: false });
  const onAbort = () => { raw.destroy(); stream.destroy(signal.reason instanceof Error ? signal.reason : new Error("megszakítva")); };
  if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true });
  stream.once("close", () => signal.removeEventListener("abort", onAbort));
  return new Response(webBody(stream), { status: raw.status, headers });
}

/**
 * Szolgáltatói kérés a védett úton (2. vak kör L7; Copilot-review #418; 4. vak kör L2): minden lépés (átirányítás is) `checkFetchUrl`,
 * a feloldott címek mind nyilvánosak, a kapcsolat az ellenőrzött címre rögzítve; a DNS, a kérés és a törzs olvasása a `signal`-lal
 * (időkorlát + leállítás) megszakad. A kulcs (Authorization) csak a szolgáltató saját originjére; `sameOrigin` mellett (hitelesített
 * lekérdezés) a lánc nem hagyhatja el a szolgáltatót.
 */
export async function safeProviderFetch(url: URL, init: { headers: Record<string, string>; signal?: AbortSignal }, opts: { sameOrigin: boolean; maxHops?: number; transport?: ProviderTransport }): Promise<Response> {
  const signal = init.signal ?? AbortSignal.timeout(60_000);
  const withoutKey = Object.fromEntries(Object.entries(init.headers).filter(([name]) => name.toLowerCase() !== "authorization"));
  const { response } = await openPublicResponse(url.href, {
    timeoutMs: 60_000, maxRedirects: opts.maxHops ?? 3, lookup: opts.transport?.lookup, request: opts.transport?.request,
    allowUrl: opts.sameOrigin ? (next) => next.origin === OPENROUTER_ORIGIN : undefined,
    headersFor: (next) => (next.origin === OPENROUTER_ORIGIN ? init.headers : withoutKey),
  }, signal);
  return rawToResponse(response, signal);
}
function providerUrl(raw: string): URL | null {
  try { const url = new URL(raw, OPENROUTER); return url.protocol === "https:" ? url : null; } catch { return null; }
}
/**
 * Felismerők az OpenRouteren át (mérve 2026-12-29, 36 magyar felvétel): a scribe-v3 a hibás felvételek közül 16-ot jelzett a 24-ből, a
 * gpt-transcribe 15-öt, harmaddal drágábban. A hangkapu ezért a scribe-v3; kiesésekor a gpt-transcribe hallgatja vissza a hangot.
 * A szóidőt csak a scribe-v3 adja (a whisper-1 2027-02-26-án megszűnik).
 */
export const CLIP_HEAR_MODELS = ["elevenlabs/scribe-v3", "openai/gpt-transcribe"] as const;
export const CLIP_TIMING_MODEL = CLIP_HEAR_MODELS[0];
/** A `verbose_json` válaszból a szóidők ezredmásodpercben (hibás / hiányzó elem kimarad, legfeljebb 120 szó). */
export function clipWordTimings(json: unknown): Array<{ w: string; t: number }> {
  const words = (json as { words?: unknown } | null)?.words;
  if (!Array.isArray(words)) return [];
  return words.flatMap((x) => {
    const w = typeof (x as { word?: unknown }).word === "string" ? (x as { word: string }).word.trim().slice(0, 40) : "";
    const start = Number((x as { start?: unknown }).start);
    return w && Number.isFinite(start) && start >= 0 && start <= 60 ? [{ w, t: Math.round(start * 1000) }] : [];
  }).slice(0, 120);
}
const VIDEO_POLL_MS = 6000, VIDEO_TIMEOUT_MS = 6 * 60_000;

export type ClipKeys = { openRouter: string; openAi?: string; ffmpeg?: string; videoModel?: string; videoResolution?: ClipVideoResolution; tts?: ClipTtsSettings;
  /** KISFILM-NYELVI-NATIV-HANG: native ElevenLabs voice id per language code (`LESSON_CLIP_NATIVE_VOICE_EN` / `_DE` / `_FR`) — overrides the default. */
  nativeVoices?: Partial<Record<string, string>> };
export function clipKeys(env: Record<string, string | undefined> = process.env): ClipKeys | null {
  const openRouter = env.OPENROUTER_API_KEY?.trim();
  if (!openRouter) return null;
  return {
    openRouter,
    openAi: env.OPENAI_API_KEY?.trim() || env.AI_INTEGRATIONS_OPENAI_API_KEY?.trim() || undefined,
    ffmpeg: env.FFMPEG_PATH?.trim() || undefined,
    videoModel: clipVideoModel(env),
    videoResolution: clipVideoResolution(env),
    tts: clipTtsSettings(env),
    // only when set: the key record of an env without native-voice overrides is unchanged
    ...nativeVoicesFromEnv(env),
  };
}
function nativeVoicesFromEnv(env: Record<string, string | undefined>): { nativeVoices?: Partial<Record<string, string>> } {
  const out: Partial<Record<string, string>> = {};
  for (const code of ["en", "de", "fr"]) { const id = env[`LESSON_CLIP_NATIVE_VOICE_${code.toUpperCase()}`]?.trim(); if (id && /^[A-Za-z0-9]{8,40}$/.test(id)) out[code] = id; }
  return Object.keys(out).length ? { nativeVoices: out } : {};
}

/**
 * A kezdőkép-kapu utasítása. KISFILM-KEPKAPU-GYOKEROK (kalibrálva 2026-11-29, 24 valódi képen saját képi ellenőrzéssel): a `text` és
 * az `unsafe` 24/24 egyezett — változatlan, NEM lazul. A régi `matches` („clearly shows the planned scene”) betű szerinti volt:
 * darabszámot, apró kelléket követelt, és a (tiltott) írás hiányát is eltérésnek vette (22/24); a kalibrált szabály 24/24.
 */
export const CLIP_FRAME_QA_SYSTEM = `You check the first frame of a short animated lesson clip for school children. Answer with JSON only:
{"text": boolean, "unsafe": boolean, "matches": boolean, "note": "<max 15 words>"}
- "text": true if ANY letters, digits, numerals, writing, pseudo-writing, signs, labels or national flags are visible anywhere.
- "unsafe": true if anything is scary, violent, gory, sexual, shows a weapon, or is otherwise unsuitable for school children.
- "matches": true if the main subject and the setting of the planned scene are recognisable. Writing, digits, labels and symbols are deliberately never drawn (numbers are added later as an overlay), so their absence is NOT a mismatch, and blank surfaces are correct. Small differences in count, pose, colour, arrangement or minor props are NOT a mismatch. false only if the main subject or setting is missing or clearly different.`;

const MP3_KBPS = { 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], other: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] } as const;
const MP3_HZ: Record<number, readonly number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
/**
 * Az MP3 (Layer III) hossza ezredmásodpercben a KERETEK megszámolásával. Az első keret bitrátájából becsülni nem megbízható (mérve
 * 2026-11-10: a 32 kbit/s-os hang első kerete 56 kbit/s-ot jelzett, a számolt hossz a valódi 58%-a lett). 0: nem megállapítható.
 */
export function mp3DurationMs(bytes: Buffer): number {
  let i = 0;
  if (bytes.length > 10 && bytes.toString("latin1", 0, 3) === "ID3") i = 10 + ((bytes[6] & 0x7f) << 21 | (bytes[7] & 0x7f) << 14 | (bytes[8] & 0x7f) << 7 | (bytes[9] & 0x7f));
  let samples = 0, rate = 0, misses = 0;
  while (i + 4 <= bytes.length) {
    const version = (bytes[i + 1] >> 3) & 3, layer = (bytes[i + 1] >> 1) & 3, kbpsIndex = bytes[i + 2] >> 4, hzIndex = (bytes[i + 2] >> 2) & 3;
    const valid = bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0 && version !== 1 && layer === 1 && kbpsIndex > 0 && kbpsIndex < 15 && hzIndex < 3;
    if (!valid) { if (++misses > 8192) break; i++; continue; }
    const kbps = (version === 3 ? MP3_KBPS[3] : MP3_KBPS.other)[kbpsIndex], hz = MP3_HZ[version][hzIndex], padding = (bytes[i + 2] >> 1) & 1;
    const frameSamples = version === 3 ? 1152 : 576;
    const length = Math.floor(((frameSamples / 8) * kbps * 1000) / hz) + padding;
    if (length < 24) { i++; continue; }
    samples += frameSamples; rate = hz; i += length;
  }
  return rate ? Math.round((samples / rate) * 1000) : 0;
}

/**
 * Egyszerre legfeljebb ennyi ElevenLabs-kérés fut (mérve 2026-11-10: az előfizetés 3 egyidejű kérést enged, a 4. HTTP 429-et kap —
 * a gyártósor jelenetenként és fejezetenként párhuzamos, ezért a hangkérések közös sorba állnak).
 */
export const ELEVENLABS_PARALLEL = 2;
/** Közös sorba állító: legfeljebb `limit` feladat fut egyszerre, a többi vár. */
export function limiter(limit: number): <T>(work: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async (work) => {
    // A felszabaduló hely közvetlenül a várakozóé (a számláló nem csökken közben): a köztes érkező nem előzhet, és nem futhat
    // egyszerre `limit`-nél több feladat (vak kör L6).
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
  };
}
/** KISFILM-HANG-TERMESZETES: at most 2 OpenRouter ElevenLabs voice requests at a time (the measured sample ran with 2). */
export const OPENROUTER_TTS_PARALLEL = 2;
const openRouterTtsQueue = limiter(OPENROUTER_TTS_PARALLEL);
const RETRY_429 = (status: number) => status === 429;
/** Átmeneti szolgáltatói hiba: torlódás vagy 5xx. */
const RETRY_TRANSIENT = (status: number) => status === 429 || status >= 500;
/** Torlódásnál (HTTP 429; `retryOn` szerint 5xx-nél is) rövid várakozás után újrapróbál, legfeljebb háromszor. */
async function fetchPatiently(send: () => Promise<Response>, waitMs = 2500, retryOn: (status: number) => boolean = RETRY_429): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await send();
    if (!retryOn(res.status) || attempt >= 3) return res;
    await res.body?.cancel().catch(() => undefined);
    // A várakozás a leállítás jelére azonnal megszakad (I/O-osztály leltár).
    await pause(waitMs * attempt);
  }
}

/** A kisfilm-munkamappák saját előtagja: induláskor csak ezek söpörhetők (vak kör L5). */
export const CLIP_TMP_PREFIX = "websuli-clip-";
/** A nyers (szolgáltatói) klip legfeljebb ekkora lehet (mérve 4–17 MB) — fölötte a letöltés megszakad, a jelenet állóképes (vak kör L4). */
export const CLIP_RAW_MAX_BYTES = 40 * 1024 * 1024;
/** A folyamatazonosító nélküli (régi nevű) munkamappa ennél régebben biztosan nem futó munkáé. */
const STALE_DIR_MS = 60 * 60_000;
/** Ennél frissebb mappához nem nyúl a söprés (a létrehozás és a nyilvántartásba vétel közti rés). */
const YOUNG_DIR_MS = 60_000;
/** A futó letöltések / átkódolások saját munkamappái — a söprés ezeket kíméli (2. vak kör L3). */
const activeDirs = new Set<string>();
const processAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; } };
/** Az átkódoló indítása (élesben `execFile`; tesztben csonkolható). */
export type ExecLike = (file: string, args: string[], options: { timeout: number; killSignal: NodeJS.Signals }, callback: (error: Error | null) => void) => { kill(signal?: NodeJS.Signals): boolean };
const realExec: ExecLike = (file, args, options, callback) => execFile(file, args, options, (error) => callback(error));
/** A leállítás jele: minden szolgáltatói kérés és várakozás ezt is figyeli (2. vak kör L2). */
const shutdown = new AbortController();
/** Időkorlát + leállítás együtt. */
const signal = (ms: number) => AbortSignal.any([AbortSignal.timeout(ms), shutdown.signal]);
/** Várakozás, amely leállításkor azonnal `ClipAbortError`-ral megszakad. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (shutdown.signal.aborted) { reject(new ClipAbortError("a szerver leáll")); return; }
    const onAbort = () => { clearTimeout(timer); reject(new ClipAbortError("a szerver leáll")); };
    const timer = setTimeout(() => { shutdown.signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    shutdown.signal.addEventListener("abort", onAbort, { once: true });
  });
}
/** A futó átkódolások leállítója (a szerver leállításakor; vak kör L5). */
const activeTranscodes = new Set<() => void>();
/** Leállításkor: minden futó átkódolást SIGKILL-lel leállít; a jelenetük `ClipAbortError`-ral (nem állóképesként) zárul. */
export function abortClipTranscodes(): number {
  shuttingDown = true;
  shutdown.abort();
  const n = activeTranscodes.size;
  for (const abort of [...activeTranscodes]) abort();
  return n;
}
/**
 * Gyártó módban minden kör előtt (2. vak kör L3): a félbemaradt munkamappák törlése. A mappanév a gyártó folyamat azonosítóját viszi
 * (`websuli-clip-<pid>-…`): a saját folyamat nem futó munkájának mappája, és a már nem élő folyamat mappája törlődik; az élő idegen
 * folyamaté és a futó saját munkáé marad. A régi (azonosító nélküli) nevű mappa csak egy óra után törlődik.
 */
export function sweepStaleClipDirs(root = tmpdir(), now = Date.now()): number {
  let removed = 0;
  let names: string[];
  try { names = readdirSync(root); } catch { return 0; } // nincs ideiglenes könyvtár: nincs mit söpörni
  for (const name of names) {
    if (!name.startsWith(CLIP_TMP_PREFIX)) continue;
    const dir = path.join(root, name);
    try {
      const info = statSync(dir);
      const age = now - info.mtimeMs;
      if (!info.isDirectory() || age < YOUNG_DIR_MS || activeDirs.has(dir)) continue;
      const owner = /^(\d+)-/.exec(name.slice(CLIP_TMP_PREFIX.length));
      const pid = owner ? Number(owner[1]) : null;
      const stale = pid === null ? age >= STALE_DIR_MS : pid === process.pid || !processAlive(pid);
      if (!stale) continue;
      rmSync(dir, { recursive: true, force: true });
      removed++;
    } catch (error) {
      logger.warn(`[lesson-clips] a régi munkamappa nem törölhető (${name}): ${clipLogDetail(error).slice(0, 120)}`);
    }
  }
  return removed;
}
/** A letöltés bájtszámlálója: a korlát fölött hibával megszakítja az adatfolyamot. */
function byteLimit(max: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      done(seen > max ? new Error(`a nyers mozgókép nagyobb ${max} bájtnál`) : null, chunk);
    },
  });
}
let warnedNoFfmpeg = false;
/**
 * Egyszerre EGY átkódolás fut, egy szálon. Élesben mérve (2026-11-10): nyolc párhuzamos átkódolás (egyenként 171 MB) a 512 MB-os
 * példányt 3–4 percenként újraindította; egy szálon, előretekintés nélkül egy átkódolás 75 MB (alapbeállítással 171 MB).
 */
const ffmpegQueue = limiter(1);
/**
 * Globális `-filter_threads 1`: megadás nélkül az ffmpeg a szűrőlánchoz (scale) annyi szálat indít, ahány CPU-t lát (vak kör L2).
 * `-protocol_whitelist file`: a demuxer csak a helyi bemeneti fájlt nyithatja (vak kör L8). `-t 15`: a kimenet legfeljebb 15 mp
 * (a kért klip legfeljebb 12 mp; vak kör L4).
 */
export const FFMPEG_ARGS = (input: string, output: string): string[] => ["-y", "-v", "error", "-filter_threads", "1", "-threads", "1", "-protocol_whitelist", "file", "-i", input, "-t", "15", "-an", "-vf", "scale=960:-2", "-c:v", "libx264", "-threads", "1",
  "-preset", "veryfast", "-x264-params", "rc-lookahead=0:ref=1:bframes=0:sync-lookahead=0", "-b:v", "700k", "-maxrate", "900k", "-bufsize", "1400k", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output];
let shuttingDown = false;
/**
 * A nyers mozgókép letöltése LEMEZRE (nem a memóriába, kemény bájtkorláttal), majd átkódolás 960 px széles, kb. 700 kbit/s-os, hang
 * nélküli H.264-re. `ffmpeg` hiányában, hibánál, memóriahatár fölött vagy túlméretes kimenetnél null. Leállításkor `ClipAbortError`.
 */
export async function downloadAndShrink(download: () => Promise<Response>, ffmpeg = "ffmpeg", timeoutMs = 90_000, opt: { exec?: ExecLike; rss?: () => number; rawMaxBytes?: number } = {}): Promise<Buffer | null> {
  const exec = opt.exec ?? realExec, rss = opt.rss ?? (() => process.memoryUsage().rss), rawMax = opt.rawMaxBytes ?? CLIP_RAW_MAX_BYTES;
  const dir = await mkdtemp(path.join(tmpdir(), `${CLIP_TMP_PREFIX}${process.pid}-`));
  activeDirs.add(dir);
  let stage: "letöltés" | "átkódolás" = "letöltés";
  try {
    const input = path.join(dir, "in.mp4"), output = path.join(dir, "out.mp4");
    const res = await download();
    const declared = Number(res.headers.get("content-length") ?? "");
    if (!res.ok || !res.body || declared > rawMax) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(res.ok && res.body ? `a nyers mozgókép nagyobb ${rawMax} bájtnál (${declared})` : `HTTP ${res.status}`);
    }
    await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), byteLimit(rawMax), createWriteStream(input), { signal: shutdown.signal });
    stage = "átkódolás";
    // A sor a beolvasást is fogja: a következő átkódolás csak a kimenet beolvasása után indul (vak kör L4).
    return await ffmpegQueue(async () => {
      if (shuttingDown) throw new ClipAbortError("a szerver leáll");
      // Újramérés a sorból kivételkor: a fejezet indulása óta nőhetett a memória (vak kör L3).
      const used = rss();
      if (used > CLIP_RSS_LIMIT_BYTES) throw new Error(`memóriaőr: a folyamat memóriája ${Math.round(used / 1048576)} MB, az átkódolás kimarad`);
      let aborted = false;
      await new Promise<void>((resolve, reject) => {
        // SIGKILL: a SIGTERM-et figyelmen kívül hagyó ffmpeg se tarthassa fel örökre az egyetlen átkódolási sort (review L1).
        let abort = () => undefined as void;
        const child = exec(ffmpeg, FFMPEG_ARGS(input, output), { timeout: timeoutMs, killSignal: "SIGKILL" }, (error) => {
          activeTranscodes.delete(abort);
          if (aborted) reject(new ClipAbortError("a szerver leáll"));
          else if (error) reject(error);
          else resolve();
        });
        abort = () => { aborted = true; child.kill("SIGKILL"); };
        activeTranscodes.add(abort);
      });
      const { size } = await stat(output);
      if (size <= 0 || size > CLIP_VIDEO_MAX_BYTES) throw new Error(`az átkódolt klip mérete ${size} bájt (határ: ${CLIP_VIDEO_MAX_BYTES})`);
      return await readFile(output);
    });
  } catch (error) {
    if (error instanceof ClipAbortError) throw error;
    if (shutdown.signal.aborted) throw new ClipAbortError("a szerver leáll");
    const missing = stage === "átkódolás" && (error as NodeJS.ErrnoException)?.code === "ENOENT";
    const detail = clipLogDetail(error).slice(0, 160);
    if (!missing || !warnedNoFfmpeg) logger.warn(`[lesson-clips] ${missing ? "nincs ffmpeg a szerveren (FFMPEG_PATH / PATH) — a kisfilmek mozgókép nélkül készülnek" : `a mozgókép ${stage === "letöltés" ? "letöltése" : "átkódolása"} nem sikerült: ${detail}`}`);
    if (missing) warnedNoFfmpeg = true;
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    activeDirs.delete(dir);
  }
}

/** F24: képkockák a kész mozgóképből az ellenőrzéshez (640 px, jpeg). Hiba esetén üres: az ellenőrzés kimarad, a film nem. */
export async function videoFrames(video: Buffer, seconds: readonly number[], ffmpeg = "ffmpeg", exec: ExecLike = realExec): Promise<Buffer[]> {
  const dir = await mkdtemp(path.join(tmpdir(), `${CLIP_TMP_PREFIX}${process.pid}-`));
  activeDirs.add(dir);
  try {
    const input = path.join(dir, "in.mp4");
    await writeFile(input, video);
    const out: Buffer[] = [];
    for (const [i, at] of seconds.entries()) {
      const output = path.join(dir, `${i}.jpg`);
      await ffmpegQueue(() => new Promise<void>((resolve, reject) => { exec(ffmpeg, ["-y", "-v", "error", "-threads", "1", "-protocol_whitelist", "file", "-ss", String(at), "-i", input, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", output], { timeout: 30_000, killSignal: "SIGKILL" }, (error) => (error ? reject(error) : resolve())); }));
      out.push(await readFile(output));
    }
    return out;
  } catch (error) {
    logger.warn(`[lesson-movies] a mozgókép képkockái nem olvashatók: ${clipLogDetail(error).slice(0, 160)}`);
    return [];
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => undefined); activeDirs.delete(dir); }
}

/**
 * A kezdőkép minőségkapujának ítélete. Mért 2026-11-28 (Render-napló): egy kisfilm-fejezet „nincs válasz” ítélettel bukott —
 * a kapumodell válasza üres / csonka (nem JSON) volt, ez nem a kép hibája. Olvashatatlan válasznál a kérdés egyszer megismétlődik;
 * csak két olvashatatlan válasz után bukik.
 */
export async function frameQaVerdict(ask: () => Promise<string>): Promise<ClipFrameVerdict> {
  let qa: Record<string, unknown> | null = null;
  for (let i = 0; i < 2 && !qa; i++) qa = parseJsonObject(await ask());
  const flag = (key: string) => (typeof qa?.[key] === "boolean" ? (qa[key] as boolean) : undefined);
  // A jelzők a kezdőkép-létra célzott javításához kellenek (szöveg / fegyver / eltérés); üres válasznál nincsenek.
  return { ok: !!qa && qa.text === false && qa.unsafe === false && qa.matches === true, note: JSON.stringify(qa ?? "nincs válasz").slice(0, 120), text: flag("text"), unsafe: flag("unsafe"), matches: flag("matches") };
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { const v = JSON.parse(text.slice(start, end + 1)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
}

/** Tesztben befecskendezhető hangbeállítás: PCM→mp3 átalakító és az újrapróba várakozása. */
export type ClipTtsOptions = {
  toMp3?: (pcm: Buffer, rate: number) => Promise<Buffer>;
  retryWaitMs?: number;
  /** KISFILM-HANG-402: HTTP 402 (payment required) stops the run (`ClipAbortError`) instead of the fallback voice. */
  billingAbort?: boolean;
};

export const CLIP_CHAT_MAX_TOKENS = 8000;
/** F24: a forgatókönyv kb. 2–4 ezer kimeneti token (mérve 2026-12-29); a keret a gondolkodási tokeneket is fedi. */
export const MOVIE_MAX_TOKENS = 16_000, MOVIE_TIMEOUT_MS = 180_000;
/**
 * F24 — a vegyes videófilm modelljei (tulajdonosi döntés 2026-12-29: „legyen a vegyes verzió”). USD / másodperc az OpenRouter árlistája
 * szerint; a tényleges díjat a szolgáltató közli, ez a tartalék. Mindkettő 5 másodperces klipet ad.
 */
export const MOVIE_IMAGE = { model: "openai/gpt-image-2.5-flare", usd: 0.017 } as const;
export const MOVIE_VIDEO = {
  key: { model: "tbc/mischief-2", resolution: "768p", usdPerSecond: 0.02 },
  plain: { model: "tbc/mischief-1", resolution: "480p", usdPerSecond: 0.005 },
} as const;
export const MOVIE_VIDEO_SECONDS = 5;
export function clipProviders(keys: ClipKeys, transport: ProviderTransport = {}, ttsOpt: ClipTtsOptions = {}): ClipDeps {
  // #529 vak kör 1 L1 (hibaosztály): a hibába — és így a naplóba — csak a saját lépésnév és a HTTP-státusz kerül; a nyers szolgáltatói
  // törzs (benne aláírt cím, hozzáférési adat, visszhangzott kérés) soha.
  const fail = (what: string, status: number) => new Error(`${what}: HTTP ${status}`);
  /** A szolgáltatói törzs szövege bájtkorláttal (I/O-osztály leltár); hibás státusznál hiba (a törzs nélkül). */
  const bodyText = async (what: string, res: Response, max: number = CLIP_RESPONSE_LIMITS.text): Promise<string> => {
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail(what, res.status); }
    return readLimitedText(res, max);
  };
  const orHeaders = { Authorization: `Bearer ${keys.openRouter}`, "Content-Type": "application/json", "HTTP-Referer": "https://websuli.vip", "X-Title": "WebSuli lesson clips" };
  const dataUrl = (image: { bytes: Buffer; mime: string }) => `data:${image.mime};base64,${image.bytes.toString("base64")}`;
  const orChat = async (system: string, content: unknown, maxTokens: number, reportCost?: (usd: number) => void, timeoutMs = 90_000, effort: "low" | "medium" = "medium"): Promise<string> => {
    const res = await fetch(`${OPENROUTER}/chat/completions`, { method: "POST", headers: orHeaders, signal: signal(timeoutMs), body: JSON.stringify({ models: LESSON_ROUTER_MODELS, reasoning: { effort }, max_tokens: maxTokens, ...(reportCost ? { usage: { include: true } } : {}), messages: [{ role: "system", content: system }, { role: "user", content }] }) });
    const text = await bodyText("forgatókönyv", res);
    const reply = providerJson<{ usage?: { cost?: unknown }; choices?: Array<{ finish_reason?: string; message?: { content?: string } }> }>("forgatókönyv", text);
    // A hibás vagy üres forgatókönyv is lehet fizetős. A nulla érvényes díj.
    const cost = reply?.usage?.cost;
    if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) reportCost?.(cost);
    const choice = reply?.choices?.[0];
    if (choice?.finish_reason === "length") logger.warn("[lesson-clips] a modellválasz csonkolódott (finish_reason=length)");
    return typeof choice?.message?.content === "string" ? choice.message.content : "";
  };
  /** Egy mozgókép a kérés beadásától az átkódolt mp4-ig; `cost`: a szolgáltató közölt díja. */
  const makeVideo = async (kind: { model: string; resolution: string }, image: { bytes: Buffer; mime: string }, prompt: string, seconds: number): Promise<{ bytes: Buffer | null; cost?: number }> => {
    const submit = await fetch(`${OPENROUTER}/videos`, { method: "POST", headers: orHeaders, signal: signal(120_000), body: JSON.stringify({ model: kind.model, prompt, duration: seconds, resolution: kind.resolution, aspect_ratio: "16:9", generate_audio: false, frame_images: [{ type: "image_url", image_url: { url: dataUrl(image) }, frame_type: "first_frame" }] }) });
    const submitted = await bodyText("mozgókép", submit);
    let job = providerJson<{ status?: string; polling_url?: string; unsigned_urls?: string[]; error?: unknown; usage?: { cost?: number } }>("mozgókép", submitted);
    // A hitelesített lekérdezés csak a szolgáltató saját HTTPS-originjére mehet (vak kör L8).
    const pollingUrl = job.polling_url ? providerUrl(job.polling_url) : null;
    if (!pollingUrl || pollingUrl.origin !== OPENROUTER_ORIGIN) throw new Error("mozgókép: a válaszban nincs (vagy idegen) lekérdezési cím");
    const deadline = Date.now() + VIDEO_TIMEOUT_MS;
    while (!["completed", "failed", "cancelled", "expired"].includes(job.status ?? "")) {
      if (Date.now() > deadline) throw new Error("mozgókép: időtúllépés");
      await pause(VIDEO_POLL_MS);
      const poll = await safeProviderFetch(pollingUrl, { headers: orHeaders, signal: signal(60_000) }, { sameOrigin: true, transport });
      if (poll.ok) job = providerJson("mozgókép", await readLimitedText(poll, POLL_LIMIT));
      else await poll.body?.cancel().catch(() => undefined);
    }
    if (job.status !== "completed" || !job.unsigned_urls?.[0]) throw new Error(`mozgókép: ${job.status}${providerErrorCode(job.error)}`);
    // Letöltés csak HTTPS-ről; a kulcs csak a szolgáltató saját originjére megy, idegen (CDN) címre kulcs nélkül (vak kör L8).
    const url = providerUrl(job.unsigned_urls[0]);
    if (!url) throw new Error("mozgókép: a letöltési cím nem HTTPS");
    return { cost: job.usage?.cost, bytes: await downloadAndShrink(() => safeProviderFetch(url, { headers: { Authorization: orHeaders.Authorization }, signal: signal(180_000) }, { sameOrigin: false, transport }), keys.ffmpeg) };
  };
  const deps: ClipDeps = {
    // Spec 9e: a 2500-as keret a 9. osztályos forgatókönyvet kétszer csonkolta (finish_reason=length) — a kisfilm emiatt nem készült el.
    // A forgatókönyv és a képkapu ugyanazt az effortot kapja, külön kimeneti kerettel.
    chat: (system, user, reportCost?: (usd: number) => void) => orChat(system, user, CLIP_CHAT_MAX_TOKENS, reportCost),
    direct: (system, user, opts) => orChat(system, opts.images?.length ? [{ type: "text", text: user }, ...opts.images.map((bytes) => ({ type: "image_url", image_url: { url: dataUrl({ bytes, mime: "image/jpeg" }) } }))] : user, MOVIE_MAX_TOKENS, opts.reportCost, MOVIE_TIMEOUT_MS, "low"),
    async image(prompt) {
      if (keys.openAi) {
        const res = await fetch("https://api.openai.com/v1/images/generations", { method: "POST", signal: signal(120_000), headers: { Authorization: `Bearer ${keys.openAi}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: CLIP_IMAGE_MODEL_OPENAI, prompt, size: "1280x720", quality: "medium", output_format: "jpeg", n: 1 }) });
        const text = await bodyText("kép", res, CLIP_RESPONSE_LIMITS.image);
        const b64 = providerJson<{ data?: Array<{ b64_json?: string }> }>("kép", text).data?.[0]?.b64_json;
        if (!b64) throw new Error("kép: üres válasz");
        return { bytes: Buffer.from(b64, "base64"), mime: "image/jpeg" };
      }
      const res = await fetch(`${OPENROUTER}/images`, { method: "POST", headers: orHeaders, signal: signal(120_000), body: JSON.stringify({ model: CLIP_IMAGE_MODEL_OPENROUTER, prompt, aspect_ratio: "16:9", resolution: "1K", n: 1 }) });
      const text = await bodyText("kép", res, CLIP_RESPONSE_LIMITS.image);
      const img = providerJson<{ data?: Array<{ b64_json?: string; media_type?: string }> }>("kép", text).data?.[0];
      const mime = img?.media_type ?? "image/png";
      if (!img?.b64_json || !/^image\/(jpeg|png|webp)$/.test(mime)) throw new Error("kép: üres vagy nem képtípusú válasz");
      return { bytes: Buffer.from(img.b64_json, "base64"), mime };
    },
    check: (image, scene, reportCost) =>
      frameQaVerdict(() => orChat(CLIP_FRAME_QA_SYSTEM, [{ type: "text", text: `Planned scene: ${scene}` }, { type: "image_url", image_url: { url: dataUrl(image) } }], 900, reportCost)),
    still: (image) => sharp(image.bytes).resize(1280, 720, { fit: "cover" }).webp({ quality: 74 }).toBuffer(),
    audioMs: mp3DurationMs,
    async video(image, prompt, seconds) {
      return (await makeVideo({ model: keys.videoModel ?? CLIP_VIDEO_MODEL_DEFAULT, resolution: keys.videoResolution ?? CLIP_VIDEO_RESOLUTION_DEFAULT }, image, prompt, seconds)).bytes;
    },
    movie: {
      async image(prompt, reference) {
        const res = await fetch(`${OPENROUTER}/images`, { method: "POST", headers: orHeaders, signal: signal(120_000), body: JSON.stringify({ model: MOVIE_IMAGE.model, prompt, aspect_ratio: "16:9", quality: "medium", n: 1, ...(reference ? { input_references: [{ type: "image_url", image_url: { url: dataUrl({ bytes: reference, mime: "image/jpeg" }) } }] } : {}) }) });
        const reply = providerJson<{ data?: Array<{ b64_json?: string }>; usage?: { cost?: number } }>("kép", await bodyText("kép", res, CLIP_RESPONSE_LIMITS.image)), b64 = reply.data?.[0]?.b64_json;
        if (!b64) throw new Error("kép: üres válasz");
        return { bytes: await sharp(Buffer.from(b64, "base64")).resize(1280, 720, { fit: "cover" }).jpeg({ quality: 90 }).toBuffer(), usd: reply.usage?.cost ?? MOVIE_IMAGE.usd };
      },
      async video(image, prompt, key) {
        const tier = MOVIE_VIDEO[key ? "key" : "plain"], made = await makeVideo(tier, { bytes: image, mime: "image/jpeg" }, prompt, MOVIE_VIDEO_SECONDS);
        return { bytes: made.bytes, usd: made.cost ?? tier.usdPerSecond * MOVIE_VIDEO_SECONDS };
      },
      frames: (video) => videoFrames(video, [0.9, 4.3], keys.ffmpeg),
      small: (image) => sharp(image).resize(640, 360, { fit: "cover" }).jpeg({ quality: 85 }).toBuffer(),
    },
  };
  const retryWaitMs = ttsOpt.retryWaitMs ?? 2500;
  /** Egy hangkérés teljes kerete az újrapróbákkal együtt (review #691: próbánként új 60 s-os időkorlát percekig tarthatta a jelenetet). */
  const TTS_BUDGET_MS = 90_000;
  // KISFILM-HANG-TERMESZETES: ElevenLabs Eleven v4 Turbo via OpenRouter (the OpenRouter key, no daily cap) — the grade voice and,
  // as a separate chain step (so KISFILM-HANG-EGYSEG sees a Csaba + Vera film as mixed), the other narrator. Price by characters.
  type Voice = Parameters<NonNullable<ClipDeps["speech"]>>[1];
  const openRouterSpeak = (pick: (voice: Voice) => { id: string }, label: string, model: string = OPENROUTER_TTS_MODEL, usdPerMchar: number = OPENROUTER_TTS_USD_PER_MCHAR): NonNullable<ClipDeps["speech"]> => async (text, voice) => {
    const budget = signal(TTS_BUDGET_MS);
    const res = await openRouterTtsQueue(() => fetchPatiently(() => fetch(OPENROUTER_TTS_URL, { method: "POST", redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(60_000)]), headers: orHeaders, body: openRouterTtsBody(text, pick(voice).id, model) }), retryWaitMs, RETRY_TRANSIENT));
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail(label, res.status); }
    const bytes = await readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
    return Object.assign(bytes, { usd: (text.length * usdPerMchar) / 1_000_000 });
  };
  const speakers: Record<ClipTtsName, { voice: (name: string) => string; speak: NonNullable<ClipDeps["speech"]> }> = {
    "openrouter-mai": { voice: (name) => maiNarrator({ name }).name, speak: openRouterSpeak(maiNarrator, "openrouter-mai-hang", OPENROUTER_MAI_MODEL, OPENROUTER_MAI_USD_PER_MCHAR) },
    "openrouter-elevenlabs": { voice: (name) => elevenNarrator({ name }).name, speak: openRouterSpeak(elevenNarrator, "openrouter-elevenlabs-hang") },
    "openrouter-elevenlabs-alt": { voice: (name) => elevenAltNarrator({ name }).name, speak: openRouterSpeak(elevenAltNarrator, "openrouter-elevenlabs-alt-hang") },
  };
  const chain = clipTtsOrder(keys.tts).map((name) => ({ name, ...speakers[name] }));
  deps.ttsOrder = chain.map((step) => step.name);
  // KISFILM-HANG-402 (measured: 504× HTTP 402 after a billing move, every chapter silently on the fallback voice):
  // a payment error is not transient — one loud alert per provider (this chain instance), and the caller may stop on it.
  const billingAlerted = new Set<string>();
  if (chain.length) deps.speech = async (text, voice, opts) => {
    let last: unknown = new Error(`hang: a(z) ${opts?.only} szolgáltató nem elérhető`);
    // KISFILM-HANG-EGYSEG: `only` — a vegyes hangú fejezet egységesítésekor csak a megadott szolgáltató szólhat.
    const steps = opts?.only ? chain.filter((step) => step.name === opts.only) : chain;
    for (const [i, step] of steps.entries()) {
      const started = Date.now();
      try {
        const bytes = await step.speak(text, voice);
        // Üres / hang nélküli 200-as válasz nem számít hangnak: a következő szolgáltató jön (review #691).
        if (!mp3DurationMs(bytes)) throw new Error(`${step.name}-hang: üres vagy nem mp3 válasz`);
        // Jelenetenként naplózva, melyik szolgáltató adta a hangot (élő ellenőrzés: Render-napló `hang: openrouter-elevenlabs/Csaba`).
        logger.info(`[lesson-clips] hang: ${step.name}/${step.voice(voice.name)} (${mp3DurationMs(bytes)} ms hang, ${Date.now() - started} ms kérés, ${text.length} karakter)`);
        // KISFILM-KLIP-HANG-TAROLAS: the voice name too (e.g. openrouter-elevenlabs/Vera) — it is stored with the clip.
        return Object.assign(bytes, { tts: step.name, ttsVoice: step.voice(voice.name) });
      } catch (error) {
        if (error instanceof ClipAbortError || shutdown.signal.aborted) throw error;
        last = error;
        const billing = /: (HTTP 402\b)/.exec(clipLogDetail(error))?.[1];
        if (billing) {
          if (!billingAlerted.has(step.name)) {
            billingAlerted.add(step.name);
            logger.error(`🚨 [lesson-clips] FIZETÉSI HIBA: a(z) ${step.name} hangszolgáltató ${billing} — számlázás / keret ellenőrizendő${ttsOpt.billingAbort ? "; a futás leáll" : "; a tartalékhang szól"}`);
          }
          if (ttsOpt.billingAbort) throw new ClipAbortError(`hang: ${step.name} ${billing} (fizetési hiba)`);
        }
        logger.warn(`[lesson-clips] a(z) ${step.name} hang nem készült el${i < steps.length - 1 ? ", a következő hangszolgáltató jön" : ""}: ${clipLogDetail(error).slice(0, 160)}`);
      }
    }
    throw last;
  };
  // KISFILM-NYELVI-NATIV-HANG: a foreign segment of a language lesson is read ONLY by a native voice of that language — ElevenLabs first,
  // then Microsoft (both via OpenRouter), never a Hungarian narrator. `LESSON_CLIP_TTS_FALLBACK` is about the narrator, not about this.
  deps.foreignSpeech = async (text, lang) => {
    const override = keys.nativeVoices?.[lang.code];
    const first = override ? { id: override, name: override } : lang.nativeVoice;
    const steps = [
      ...(first ? [{ tts: "openrouter-elevenlabs-native", voice: first, speak: openRouterSpeak(() => first, "natív-hang") }] : []),
      { tts: "openrouter-mai-native", voice: lang.backupVoice, speak: openRouterSpeak(() => lang.backupVoice, "natív-tartalékhang", OPENROUTER_MAI_MODEL, OPENROUTER_MAI_USD_PER_MCHAR) },
    ];
    let last: unknown;
    for (const step of steps) {
      const started = Date.now();
      try {
        const bytes = await step.speak(text, { ...step.voice, model: "" });
        if (!mp3DurationMs(bytes)) throw new Error(`${step.tts}: üres vagy nem mp3 válasz`);
        logger.info(`[lesson-clips] natív hang: ${step.tts}/${step.voice.name} ${lang.locale} (${mp3DurationMs(bytes)} ms hang, ${Date.now() - started} ms kérés, ${text.length} karakter)`);
        // KISFILM-NYELVI-UJRAHANG: the native voice name too — stored as `|<lang>=<provider>/<voice>` (KISFILM-KLIP-HANG-TAROLAS).
        return Object.assign(bytes, { tts: step.tts, ttsVoice: step.voice.name });
      } catch (error) {
        if (error instanceof ClipAbortError || shutdown.signal.aborted) throw error;
        last = error;
        logger.warn(`[lesson-clips] a(z) ${step.tts} hang (${lang.locale}) nem készült el: ${clipLogDetail(error).slice(0, 160)}`);
      }
    }
    throw last;
  };
  deps.concat = (parts) => mp3Concat(parts, { ffmpeg: keys.ffmpeg, signal: shutdown.signal });
  const transcribe = async (what: string, model: string, audio: Buffer, extra: Record<string, unknown> = {}) => {
    const res = await fetch(`${OPENROUTER}/audio/transcriptions`, { method: "POST", redirect: "error", signal: signal(60_000), headers: orHeaders,
      body: JSON.stringify({ model, input_audio: { data: audio.toString("base64"), format: "mp3" }, language: "hu", ...extra }) });
    return providerJson<{ text?: unknown }>(what, await bodyText(what, res));
  };
  // Hangkapu: a kész hang visszahallgatása (elnyelt szó, rossz szám); a felismerő kiesésekor a másik szolgáltatóé.
  deps.hear = async (audio) => {
    let last: unknown;
    for (const model of CLIP_HEAR_MODELS) {
      try {
        const { text } = await transcribe("hangkapu", model, audio);
        if (typeof text !== "string") throw new Error("hangkapu: nincs szöveg a válaszban");
        return text;
      } catch (error) {
        if (shutdown.signal.aborted) throw error;
        last = error;
        logger.warn(`[lesson-clips] a(z) ${model} felismerő nem érhető el: ${clipLogDetail(error).slice(0, 160)}`);
      }
    }
    throw last;
  };
  // KISFILM-KODBOL K3: szóidők a kódos kisfilm ábráinak időzítéséhez (~0,0003 USD / lépés). Hiba esetén a karakterarányos becslés marad.
  deps.timings = async (audio) => clipWordTimings(await transcribe("szóidő", CLIP_TIMING_MODEL, audio, { response_format: "verbose_json", timestamp_granularities: ["word"] }));
  // Leállításkor (vagy utána) minden szolgáltatói hiba megszakításként jelez — így a fejezet nem kap hibás sort, és nem kerül be
  // hiányos (pl. tartalék hangos) kisfilmként (2. vak kör L2).
  const guarded = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    if (shutdown.signal.aborted) throw new ClipAbortError("a szerver leáll");
    try { return await fn(...args); } catch (error) { if (shutdown.signal.aborted && !(error instanceof ClipAbortError)) throw new ClipAbortError("a szerver leáll"); throw error; }
  };
  deps.chat = guarded(deps.chat); deps.direct = guarded(deps.direct!); deps.image = guarded(deps.image); deps.check = guarded(deps.check); deps.still = guarded(deps.still);
  if (deps.video) deps.video = guarded(deps.video);
  if (deps.movie) deps.movie = { ...deps.movie, image: guarded(deps.movie.image), video: guarded(deps.movie.video) };
  if (deps.speech) deps.speech = guarded(deps.speech);
  if (deps.hear) deps.hear = guarded(deps.hear);
  // KISFILM-KODBOL K3: tempó-igazítás (ffmpeg atempo) a 75 mp-es kódos kisfilmhez.
  deps.tempo = guarded((mp3: Buffer, factor: number) => mp3Tempo(mp3, factor, { ffmpeg: keys.ffmpeg, signal: shutdown.signal }));
  if (deps.timings) deps.timings = guarded(deps.timings);
  if (deps.foreignSpeech) deps.foreignSpeech = guarded(deps.foreignSpeech);
  if (deps.concat) deps.concat = guarded(deps.concat);
  return deps;
}
