import { LESSON_ROUTER_MODELS } from "./ai/models";
import { execFile } from "node:child_process";
import { createWriteStream, readdirSync, rmSync, statSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { logger } from "./lib/logger";
import { openPublicResponse, type AddressLookup, type RawRequest, type RawResponse } from "./studio/safe-fetch";
import { CLIP_RSS_LIMIT_BYTES, CLIP_VIDEO_MAX_BYTES, ClipAbortError, clipLogDetail, type ClipDeps } from "./lesson-clips";
import type { ClipFrameVerdict } from "../shared/clip-style";
import { clipAltVoice } from "../shared/clip-style";
import { OPENROUTER_TTS_URL, OPENROUTER_TTS_USD_PER_MCHAR, OPENAI_TTS_MODEL, mp3Concat, openRouterTtsBody } from "./lesson-clips-tts";
import type { ClipForeignLang } from "../shared/clip-lang";
import { GEMINI_NO_AUDIO_ATTEMPTS, GEMINI_TTS_URL, GeminiNoAudioError, OPENAI_TTS_URL, clipTtsOrder, geminiBillingQuota, clipTtsSettings, elevenLabsCredits, elevenLabsQuota, ELEVENLABS_DEFAULT_USD_PER_CREDIT, geminiPcm, geminiTtsBody, mp3Tempo, openAiTtsBody, pcmToMp3, type ClipTtsName, type ClipTtsSettings } from "./lesson-clips-tts";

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
/** A tulajdonos által jóváhagyott hangminőség. A 22 kHz / 32 kbit/s-os változatot a szemle elutasította (elmosódott kiejtés). */
export const CLIP_AUDIO_FORMAT = "mp3_44100_128";
export const CLIP_HEAR_MODEL = "scribe_v1";
export const CLIP_HEAR_MODEL_OPENAI = "gpt-4o-transcribe";
/** A szóidők modellje (a gpt-4o-transcribe nem ad szó-időbélyeget; a whisper-1 igen). */
export const CLIP_TIMING_MODEL_OPENAI = "whisper-1";
/** A whisper `verbose_json` válaszából a szóidők ezredmásodpercben (hibás / hiányzó elem kimarad, legfeljebb 120 szó). */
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

export type ClipKeys = { openRouter: string; openAi?: string; gemini?: string; elevenLabs?: string; ffmpeg?: string; videoModel?: string; videoResolution?: ClipVideoResolution; tts?: ClipTtsSettings;
  /** KISFILM-NYELVI-NATIV-HANG: native ElevenLabs voice id per language code (`LESSON_CLIP_NATIVE_VOICE_EN` / `_DE` / `_FR`) — overrides the default. */
  nativeVoices?: Partial<Record<string, string>> };
export function clipKeys(env: Record<string, string | undefined> = process.env): ClipKeys | null {
  const openRouter = env.OPENROUTER_API_KEY?.trim();
  if (!openRouter) return null;
  return {
    openRouter,
    openAi: env.OPENAI_API_KEY?.trim() || env.AI_INTEGRATIONS_OPENAI_API_KEY?.trim() || undefined,
    gemini: env.GEMINI_API_KEY?.trim() || undefined,
    elevenLabs: env.ELEVENLABS_API_KEY?.trim() || undefined,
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
const elevenLabsQueue = limiter(ELEVENLABS_PARALLEL);
/** KISFILM-HANG-TERMESZETES: at most 2 OpenRouter ElevenLabs voice requests at a time (the measured sample ran with 2). */
export const OPENROUTER_TTS_PARALLEL = 2;
const openRouterTtsQueue = limiter(OPENROUTER_TTS_PARALLEL);
/** Egyszerre legfeljebb ennyi Gemini-hangkérés (lassú: ~11 s / kérés, mérve 2026-11-29 a hangmintán). */
export const GEMINI_TTS_PARALLEL = 2;
const geminiQueue = limiter(GEMINI_TTS_PARALLEL);
const RETRY_429 = (status: number) => status === 429;
/** Átmeneti szolgáltatói hiba: torlódás vagy 5xx — a Gemini-előzetes modell gyakran 500/503-at ad terhelésnél. */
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
  const orChat = async (system: string, content: unknown, maxTokens: number, reportCost?: (usd: number) => void): Promise<string> => {
    const res = await fetch(`${OPENROUTER}/chat/completions`, { method: "POST", headers: orHeaders, signal: signal(90_000), body: JSON.stringify({ models: LESSON_ROUTER_MODELS, reasoning: { effort: "medium" }, max_tokens: maxTokens, ...(reportCost ? { usage: { include: true } } : {}), messages: [{ role: "system", content: system }, { role: "user", content }] }) });
    const text = await bodyText("forgatókönyv", res);
    const reply = providerJson<{ usage?: { cost?: unknown }; choices?: Array<{ finish_reason?: string; message?: { content?: string } }> }>("forgatókönyv", text);
    // A hibás vagy üres forgatókönyv is lehet fizetős. A nulla érvényes díj.
    const cost = reply?.usage?.cost;
    if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) reportCost?.(cost);
    const choice = reply?.choices?.[0];
    if (choice?.finish_reason === "length") logger.warn("[lesson-clips] a modellválasz csonkolódott (finish_reason=length)");
    return typeof choice?.message?.content === "string" ? choice.message.content : "";
  };
  const deps: ClipDeps = {
    // Spec 9e: a 2500-as keret a 9. osztályos forgatókönyvet kétszer csonkolta (finish_reason=length) — a kisfilm emiatt nem készült el.
    // A forgatókönyv és a képkapu ugyanazt az effortot kapja, külön kimeneti kerettel.
    chat: (system, user, reportCost?: (usd: number) => void) => orChat(system, user, CLIP_CHAT_MAX_TOKENS, reportCost),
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
      const submit = await fetch(`${OPENROUTER}/videos`, { method: "POST", headers: orHeaders, signal: signal(120_000), body: JSON.stringify({ model: keys.videoModel ?? CLIP_VIDEO_MODEL_DEFAULT, prompt, duration: seconds, resolution: keys.videoResolution ?? CLIP_VIDEO_RESOLUTION_DEFAULT, aspect_ratio: "16:9", generate_audio: false, frame_images: [{ type: "image_url", image_url: { url: dataUrl(image) }, frame_type: "first_frame" }] }) });
      const submitted = await bodyText("mozgókép", submit);
      let job = providerJson<{ status?: string; polling_url?: string; unsigned_urls?: string[]; error?: unknown }>("mozgókép", submitted);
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
      return downloadAndShrink(() => safeProviderFetch(url, { headers: { Authorization: orHeaders.Authorization }, signal: signal(180_000) }, { sameOrigin: false, transport }), keys.ffmpeg);
    },
  };
  // Hangszolgáltatók sorrendje (spec 2026-11-29-kisfilm-gemini-hang): Gemini Aoede → OpenAI nova → ElevenLabs (csak kulccsal);
  // `LESSON_CLIP_TTS_PRIMARY` előre vesz / kikapcsol. Minden sáv ugyanazt a hangot kapja (tulajdonosi döntés: egy narrátor).
  const tts = keys.tts ?? clipTtsSettings({});
  // KISFILM-ELEVENLABS-KOLTSEG: `LESSON_CLIP_TTS_FALLBACK=off` → only the primary provider (no silent fallback voice).
  const ttsOrder = clipTtsOrder(tts.primary, { gemini: !!keys.gemini, openai: !!keys.openAi, elevenlabs: !!keys.elevenLabs, "openrouter-elevenlabs": true, "openrouter-elevenlabs-alt": true }, tts.fallback !== false);
  const retryWaitMs = ttsOpt.retryWaitMs ?? 2500;
  const toMp3 = ttsOpt.toMp3 ?? ((pcm: Buffer, rate: number) => pcmToMp3(pcm, rate, { ffmpeg: keys.ffmpeg, signal: shutdown.signal }));
  /** Egy hangkérés teljes kerete az újrapróbákkal együtt (review #691: próbánként új 60 s-os időkorlát percekig tarthatta a jelenetet). */
  const TTS_BUDGET_MS = 90_000;
  const speakers: Partial<Record<ClipTtsName, { voice: (fallback: string) => string; speak: NonNullable<ClipDeps["speech"]> }>> = {};
  if (keys.gemini) {
    const key = keys.gemini;
    const geminiOnce = async (text: string, budget: AbortSignal) => {
      const json = await geminiQueue(async () => {
        // `redirect: "error"`: átirányításnál a kulcsfejléc nem mehet idegen címre (review #691).
        const res = await fetchPatiently(() => fetch(GEMINI_TTS_URL, { method: "POST", redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(60_000)]), headers: { "x-goog-api-key": key, "Content-Type": "application/json" }, body: geminiTtsBody(text, tts.geminiVoice) }), retryWaitMs, RETRY_TRANSIENT);
        // KISFILM-HANG-KVOTA: a free-tier / daily quota 429 is a billing matter (like 402), not congestion — named in the error.
        if (res.status === 429) {
          const quota = geminiBillingQuota(await readLimitedText(res, CLIP_RESPONSE_LIMITS.text).catch(() => ""));
          throw new Error(quota ? `gemini-hang: HTTP 429 kvóta (${quota})` : "gemini-hang: HTTP 429");
        }
        // 60 s PCM (24 kHz, 16 bit) base64-ben ~3,9 MB — a szöveges korlát ennek többszöröse.
        return providerJson<unknown>("gemini-hang", await bodyText("gemini-hang", res, 4 * CLIP_RESPONSE_LIMITS.audio));
      });
      return geminiPcm(json);
    };
    speakers.gemini = { voice: () => tts.geminiVoice, speak: async (text) => {
      // Hang nélküli 200-as válasz (finishReason OTHER) átmeneti: ugyanaz a mondat újra, mielőtt a tartalékhang (nova) jönne — így
      // egy kisfilmen belül ritkábban keveredik a két hang (mérve: 11 kérésből 3 üres).
      // Egy közös 90 s-os keret a mondat minden kérésére (HTTP- és üres-válasz-újrapróba együtt — review #695).
      const budget = signal(TTS_BUDGET_MS);
      for (let attempt = 1; ; attempt++) {
        try {
          const { pcm, rate } = await geminiOnce(text, budget);
          return await toMp3(pcm, rate);
        } catch (error) {
          if (!(error instanceof GeminiNoAudioError) || attempt >= GEMINI_NO_AUDIO_ATTEMPTS) throw error;
          logger.warn(`[lesson-clips] a gemini-hang üres választ adott (finishReason: ${error.finishReason}), újrapróba ${attempt + 1}/${GEMINI_NO_AUDIO_ATTEMPTS}`);
        }
      }
    } };
  }
  if (keys.openAi) {
    const key = keys.openAi;
    speakers.openai = { voice: () => tts.openAiVoice, speak: async (text) => {
      const budget = signal(TTS_BUDGET_MS);
      const res = await fetchPatiently(() => fetch(OPENAI_TTS_URL, { method: "POST", redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(60_000)]), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: openAiTtsBody(text, tts.openAiVoice) }), retryWaitMs, RETRY_TRANSIENT);
      if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail("openai-hang", res.status); }
      return readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
    } };
  }
  // KISFILM-HANG-TERMESZETES: ElevenLabs Eleven v4 Turbo via OpenRouter (the OpenRouter key, no daily cap) — the grade voice and,
  // as a separate chain step (so KISFILM-HANG-EGYSEG sees a Csaba + Vera film as mixed), the other narrator. Price by characters.
  const openRouterSpeak = (pick: (voice: Parameters<NonNullable<ClipDeps["speech"]>>[1]) => { id: string }, label: string): NonNullable<ClipDeps["speech"]> => async (text, voice) => {
    const budget = signal(TTS_BUDGET_MS);
    const res = await openRouterTtsQueue(() => fetchPatiently(() => fetch(OPENROUTER_TTS_URL, { method: "POST", redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(60_000)]), headers: orHeaders, body: openRouterTtsBody(text, pick(voice).id) }), retryWaitMs, RETRY_TRANSIENT));
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail(label, res.status); }
    const bytes = await readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
    return Object.assign(bytes, { usd: (text.length * OPENROUTER_TTS_USD_PER_MCHAR) / 1_000_000 });
  };
  speakers["openrouter-elevenlabs"] = { voice: (name) => name, speak: openRouterSpeak((voice) => voice, "openrouter-elevenlabs-hang") };
  speakers["openrouter-elevenlabs-alt"] = { voice: (name) => (name === "Vera" ? "Csaba" : "Vera"), speak: openRouterSpeak((voice) => clipAltVoice(voice), "openrouter-elevenlabs-alt-hang") };
  if (keys.elevenLabs) {
    const key = keys.elevenLabs;
    speakers.elevenlabs = { voice: (fallback) => fallback, speak: async (text, voice) => {
      const res = await elevenLabsQueue(() => fetchPatiently(() => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice.id}?output_format=${CLIP_AUDIO_FORMAT}`, { method: "POST", signal: signal(60_000), headers: { "xi-api-key": key, "Content-Type": "application/json" }, body: JSON.stringify({ text, model_id: voice.model, language_code: "hu" }) })));
      if (!res.ok) {
        // KISFILM-ELEVENLABS-KOLTSEG: an exhausted credit quota (measured 12-05: HTTP 401 `quota_exceeded`) is a billing matter like
        // a Gemini 402 — named so the chain's billing check (and `billingAbort`) stops instead of using the fallback voice.
        const quota = res.status === 401 || res.status === 402 || res.status === 429 ? elevenLabsQuota(await readLimitedText(res, CLIP_RESPONSE_LIMITS.text).catch(() => "")) : null;
        if (quota) throw new Error(`elevenlabs-hang: HTTP 429 kvóta (quota_exceeded)${quota.remaining !== undefined ? ` — ${quota.remaining}/${quota.limit} kredit maradt, ${quota.required} kellett` : ""}`);
        await res.body?.cancel().catch(() => undefined);
        throw fail("hang", res.status);
      }
      // KISFILM-ELEVENLABS-KOLTSEG: the fee of this call (credits × unit price) rides on the buffer; the chapter cost sums it.
      const credits = elevenLabsCredits(text, voice.model, res.headers.get("character-cost"));
      const bytes = await readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
      return Object.assign(bytes, { credits, usd: credits * (tts.elevenLabsUsdPerCredit ?? ELEVENLABS_DEFAULT_USD_PER_CREDIT) });
    } };
    // Hangkapu tartaléka: az ElevenLabs saját felismerője — csak ha az ElevenLabs a sor eleje (más hangra nem ő ítél: a kvótahiánya
    // nem terhelheti a jelenetet). Mérve 2026-11-10: a saját hangját a független felismerőnél elnézőbben hallja (egy érthetetlen
    // mondatot hibátlannak írt vissza), ezért csak akkor ez a kapu, ha nincs OpenAI-kulcs.
    if (ttsOrder[0] === "elevenlabs") deps.hear = async (audio) => {
      const body = () => {
        const form = new FormData();
        form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), "hang.mp3");
        form.append("model_id", CLIP_HEAR_MODEL);
        form.append("language_code", "hu");
        return form;
      };
      const res = await elevenLabsQueue(() => fetchPatiently(() => fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", signal: signal(60_000), headers: { "xi-api-key": key }, body: body() })));
      const text = await bodyText("hangkapu", res);
      return String(providerJson<{ text?: unknown }>("hangkapu", text).text ?? "");
    };
  }
  const chain = ttsOrder.flatMap((name) => { const speaker = speakers[name]; return speaker ? [{ name, ...speaker }] : []; });
  deps.ttsOrder = chain.map((step) => step.name);
  // KISFILM-HANG-402 (measured: 504× Gemini HTTP 402 after a billing move, every chapter silently on the fallback voice):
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
        // Jelenetenként naplózva, melyik szolgáltató adta a hangot (élő ellenőrzés: Render-napló `hang: gemini/Aoede`).
        logger.info(`[lesson-clips] hang: ${step.name}/${step.voice(voice.name)} (${mp3DurationMs(bytes)} ms hang, ${Date.now() - started} ms kérés, ${text.length} karakter)`);
        // KISFILM-KLIP-HANG-TAROLAS: the voice name too (e.g. gemini/Aoede, elevenlabs/Vera) — it is stored with the clip.
        return Object.assign(bytes, { tts: step.name, ttsVoice: step.voice(voice.name) });
      } catch (error) {
        if (error instanceof ClipAbortError || shutdown.signal.aborted) throw error;
        last = error;
        // KISFILM-HANG-KVOTA: a free-tier / daily quota 429 (`HTTP 429 kvóta (<id>)`) is handled exactly like 402.
        const billing = /: (HTTP 402\b|HTTP 429 kvóta \([A-Za-z0-9_-]*\))/.exec(clipLogDetail(error))?.[1];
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
  // KISFILM-NYELVI-NATIV-HANG: the NATIVE chain for a foreign segment of a language lesson — OpenRouter ElevenLabs native voice →
  // OpenAI with the language's voice and native-speaker instructions → direct ElevenLabs (key) native voice. Never a Hungarian
  // narrator (Csaba / Vera / Aoede / the Hungarian-instructed nova): with no native voice the step fails.
  const nativeId = (lang: ClipForeignLang) => keys.nativeVoices?.[lang.code] ?? lang.nativeVoice?.id;
  const nativeChain: Array<{ name: string; label: (lang: ClipForeignLang) => string; ok: (lang: ClipForeignLang) => boolean; speak: (text: string, lang: ClipForeignLang) => Promise<Buffer & { usd?: number }> }> = [
    { name: "openrouter-elevenlabs-native", label: (lang) => `${keys.nativeVoices?.[lang.code] ?? lang.nativeVoice?.name}`, ok: (lang) => !!nativeId(lang), speak: async (text, lang) => {
      const budget = signal(TTS_BUDGET_MS);
      const res = await openRouterTtsQueue(() => fetchPatiently(() => fetch(OPENROUTER_TTS_URL, { method: "POST", redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(60_000)]), headers: orHeaders, body: openRouterTtsBody(text, nativeId(lang)!) }), retryWaitMs, RETRY_TRANSIENT));
      if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail("natív-hang", res.status); }
      const bytes = await readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
      return Object.assign(bytes, { usd: (text.length * OPENROUTER_TTS_USD_PER_MCHAR) / 1_000_000 });
    } },
    { name: "openai-native", label: (lang) => lang.openAiVoice, ok: () => !!keys.openAi, speak: async (text, lang) => {
      const budget = signal(TTS_BUDGET_MS);
      const body = JSON.stringify({ model: OPENAI_TTS_MODEL, voice: lang.openAiVoice, input: text, instructions: lang.openAiInstructions, response_format: "mp3" });
      const res = await fetchPatiently(() => fetch(OPENAI_TTS_URL, { method: "POST", redirect: "error", signal: AbortSignal.any([budget, AbortSignal.timeout(60_000)]), headers: { Authorization: `Bearer ${keys.openAi}`, "Content-Type": "application/json" }, body }), retryWaitMs, RETRY_TRANSIENT);
      if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail("openai-natív-hang", res.status); }
      return readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
    } },
    { name: "elevenlabs-native", label: (lang) => `${nativeId(lang)}`, ok: (lang) => !!keys.elevenLabs && !!nativeId(lang), speak: async (text, lang) => {
      const res = await elevenLabsQueue(() => fetchPatiently(() => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${nativeId(lang)}?output_format=${CLIP_AUDIO_FORMAT}`, { method: "POST", signal: signal(60_000), headers: { "xi-api-key": keys.elevenLabs!, "Content-Type": "application/json" }, body: JSON.stringify({ text, model_id: "eleven_multilingual_v2", language_code: lang.code }) }), retryWaitMs, RETRY_TRANSIENT));
      if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw fail("elevenlabs-natív-hang", res.status); }
      // Same metering as the Hungarian ElevenLabs branch: credits (header or per-character) × configured unit price.
      const credits = elevenLabsCredits(text, "eleven_multilingual_v2", res.headers.get("character-cost"));
      const bytes = await readLimitedBytes(res, CLIP_RESPONSE_LIMITS.audio);
      return Object.assign(bytes, { credits, usd: credits * (tts.elevenLabsUsdPerCredit ?? ELEVENLABS_DEFAULT_USD_PER_CREDIT) });
    } },
  ];
  deps.foreignSpeech = async (text, lang) => {
    let last: unknown = new Error(`natív hang (${lang.locale}): nincs natív hangszolgáltató — idegen szöveget magyar hang nem olvashat`);
    const steps = nativeChain.filter((step) => step.ok(lang));
    for (const [i, step] of steps.entries()) {
      const started = Date.now();
      try {
        const bytes = await step.speak(text, lang);
        if (!mp3DurationMs(bytes)) throw new Error(`${step.name}: üres vagy nem mp3 válasz`);
        logger.info(`[lesson-clips] natív hang: ${step.name}/${step.label(lang)} ${lang.locale} (${mp3DurationMs(bytes)} ms hang, ${Date.now() - started} ms kérés, ${text.length} karakter)`);
        // KISFILM-NYELVI-UJRAHANG: the native voice name too — stored as `|<lang>=<provider>/<voice>` (KISFILM-KLIP-HANG-TAROLAS).
        return Object.assign(bytes, { tts: step.name, ttsVoice: step.label(lang) });
      } catch (error) {
        if (error instanceof ClipAbortError || shutdown.signal.aborted) throw error;
        last = error;
        logger.warn(`[lesson-clips] a(z) ${step.name} natív hang (${lang.locale}) nem készült el${i < steps.length - 1 ? ", a következő natív hang jön" : ""}: ${clipLogDetail(error).slice(0, 160)}`);
      }
    }
    throw last;
  };
  deps.concat = (parts) => mp3Concat(parts, { ffmpeg: keys.ffmpeg, signal: shutdown.signal });
  if (keys.openAi) {
    const key = keys.openAi;
    // Hangkapu: FÜGGETLEN beszédfelismerő (a jóváhagyott hangokat hibátlanul, a rosszakat rosszul írja vissza — spec 9e).
    deps.hear = async (audio) => {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), "hang.mp3");
      form.append("model", CLIP_HEAR_MODEL_OPENAI);
      form.append("language", "hu");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", signal: signal(60_000), headers: { Authorization: `Bearer ${key}` }, body: form });
      const text = await bodyText("hangkapu", res);
      return String(providerJson<{ text?: unknown }>("hangkapu", text).text ?? "");
    };
    // KISFILM-KODBOL K3: szóidők a kódos kisfilm ábráinak időzítéséhez (whisper-1, szó-granularitás; ~0,0005 USD / lépés).
    deps.timings = async (audio) => {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), "hang.mp3");
      form.append("model", CLIP_TIMING_MODEL_OPENAI);
      form.append("language", "hu");
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "word");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", signal: signal(60_000), headers: { Authorization: `Bearer ${key}` }, body: form });
      return clipWordTimings(providerJson<unknown>("szóidő", await bodyText("szóidő", res)));
    };
  }
  // Leállításkor (vagy utána) minden szolgáltatói hiba megszakításként jelez — így a fejezet nem kap hibás sort, és nem kerül be
  // hiányos (pl. tartalék hangos) kisfilmként (2. vak kör L2).
  const guarded = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    if (shutdown.signal.aborted) throw new ClipAbortError("a szerver leáll");
    try { return await fn(...args); } catch (error) { if (shutdown.signal.aborted && !(error instanceof ClipAbortError)) throw new ClipAbortError("a szerver leáll"); throw error; }
  };
  deps.chat = guarded(deps.chat); deps.image = guarded(deps.image); deps.check = guarded(deps.check); deps.still = guarded(deps.still);
  if (deps.video) deps.video = guarded(deps.video);
  if (deps.speech) deps.speech = guarded(deps.speech);
  if (deps.hear) deps.hear = guarded(deps.hear);
  // KISFILM-KODBOL K3: tempó-igazítás (ffmpeg atempo) a 75 mp-es kódos kisfilmhez.
  deps.tempo = guarded((mp3: Buffer, factor: number) => mp3Tempo(mp3, factor, { ffmpeg: keys.ffmpeg, signal: shutdown.signal }));
  if (deps.timings) deps.timings = guarded(deps.timings);
  if (deps.foreignSpeech) deps.foreignSpeech = guarded(deps.foreignSpeech);
  if (deps.concat) deps.concat = guarded(deps.concat);
  return deps;
}
