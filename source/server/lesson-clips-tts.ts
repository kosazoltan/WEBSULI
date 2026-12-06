import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Kisfilm-narráció hangszolgáltatói (spec docs/specs/2026-11-29-kisfilm-gemini-hang.md). Tulajdonosi döntés 2026-11-29: fő hang a
 * Gemini TTS `Aoede`, tartalék az OpenAI `gpt-4o-mini-tts` `nova`, az ElevenLabs csak kulccsal, a sor végén. A Piper elvetve (#686).
 */
export type ClipTtsName = "gemini" | "openai" | "elevenlabs";
export const CLIP_TTS_DEFAULT_ORDER: readonly ClipTtsName[] = ["gemini", "openai", "elevenlabs"];
/** A jóváhagyott hangminta utasítása szó szerint (D:/tmp/hangminta/gen.py) — a modell nem olvassa fel, csak a stílust adja. */
export const CLIP_TTS_INSTRUCTIONS = "Kedves, nyugodt, közepes tempójú magyar mesélő, általános iskolás gyerekeknek. Tiszta, természetes magyar kiejtés.";
export const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
export const GEMINI_TTS_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`;
export const OPENAI_TTS_MODEL = "gpt-4o-mini-tts";
export const OPENAI_TTS_URL = "https://api.openai.com/v1/audio/speech";
/** A Gemini PCM-kimenetének alap mintavétele (a `mimeType` `rate=` része felülírja). */
export const GEMINI_PCM_RATE = 24000;

/**
 * `fallback: false` (KISFILM-ELEVENLABS-KOLTSEG, `LESSON_CLIP_TTS_FALLBACK=off`): only the primary provider speaks — a failing
 * sentence fails the chapter instead of silently switching to another voice. `elevenLabsUsdPerCredit`: the measured unit price
 * (`ELEVENLABS_USD_PER_CREDIT`). Both keys exist only when set, so the default settings object is unchanged.
 */
export type ClipTtsSettings = { primary?: string; geminiVoice: string; openAiVoice: string; fallback?: false; elevenLabsUsdPerCredit?: number };
export function clipTtsSettings(env: Record<string, string | undefined> = process.env): ClipTtsSettings {
  const unit = Number(env.ELEVENLABS_USD_PER_CREDIT);
  return {
    primary: env.LESSON_CLIP_TTS_PRIMARY?.trim() || undefined,
    geminiVoice: env.LESSON_CLIP_TTS_GEMINI_VOICE?.trim() || "Aoede",
    openAiVoice: env.LESSON_CLIP_TTS_OPENAI_VOICE?.trim() || "nova",
    ...(env.LESSON_CLIP_TTS_FALLBACK?.trim().toLowerCase() === "off" ? { fallback: false as const } : {}),
    ...(Number.isFinite(unit) && unit > 0 ? { elevenLabsUsdPerCredit: unit } : {}),
  };
}

/**
 * A hangszolgáltatók sorrendje: a `primary` előre kerül (a többi sorrendje marad), `off`: nincs szerveroldali hang; csak az elérhető.
 * `fallback === false`: csak a `primary` (ha nincs ilyen / nem elérhető, üres — soha nem egy másik hang).
 */
export function clipTtsOrder(primary: string | undefined, available: Record<ClipTtsName, boolean>, fallback = true): ClipTtsName[] {
  const wanted = primary?.trim().toLowerCase();
  if (wanted === "off") return [];
  const head = CLIP_TTS_DEFAULT_ORDER.find((name) => name === wanted);
  if (!fallback && head) return available[head] ? [head] : [];
  const order = head ? [head, ...CLIP_TTS_DEFAULT_ORDER.filter((name) => name !== head)] : [...CLIP_TTS_DEFAULT_ORDER];
  return order.filter((name) => available[name]);
}

/**
 * KISFILM-ELEVENLABS-KOLTSEG (spec docs/specs/2026-12-05-kisfilm-elevenlabs-koltseg.md): ElevenLabs bills credits per character.
 * Multipliers measured from `GET /v1/models` (`model_rates.character_cost_multiplier`, 2026-12-05); an unknown model counts 1.
 */
export const ELEVENLABS_CREDITS_PER_CHAR: Readonly<Record<string, number>> = {
  eleven_v4: 1, eleven_v3: 1, eleven_multilingual_v2: 1,
  eleven_v4_turbo: 0.5, eleven_v3_conversational: 0.5, eleven_flash_v2_5: 0.5, eleven_turbo_v2_5: 0.5,
};
/** Credits of one TTS call: the response `character-cost` header when it is a number, else ceil(characters × multiplier). */
export function elevenLabsCredits(text: string, model: string, characterCost?: string | null): number {
  const header = characterCost == null || characterCost.trim() === "" ? NaN : Number(characterCost);
  if (Number.isFinite(header) && header >= 0) return header;
  return Math.ceil(text.length * (ELEVENLABS_CREDITS_PER_CHAR[model] ?? 1));
}
/** Flat monthly list prices (USD) of the self-serve plans — the marginal price of a credit is fee / credit limit. */
export const ELEVENLABS_PLAN_USD: Readonly<Record<string, number>> = { starter: 5, creator: 22, pro: 99, scale: 330, business: 1320 };
/**
 * Conservative unit price when the plan is not readable (the key has no `user_read`, measured 12-05: 401 `missing_permissions`):
 * the Creator plan's usage-based overage price, 0.30 USD / 1000 credits — every list plan's marginal price is below it.
 */
export const ELEVENLABS_DEFAULT_USD_PER_CREDIT = 0.0003;
export type ElevenLabsSubscription = { tier?: string; character_count?: number; character_limit?: number };
export function elevenLabsUsdPerCredit(sub: ElevenLabsSubscription | null, env: Record<string, string | undefined> = process.env): { usdPerCredit: number; source: "subscription" | "env" | "default"; note: string } {
  const fee = sub?.tier ? ELEVENLABS_PLAN_USD[sub.tier.trim().toLowerCase()] : undefined;
  const limit = Number(sub?.character_limit);
  if (fee !== undefined && Number.isFinite(limit) && limit > 0) return { usdPerCredit: fee / limit, source: "subscription", note: `${sub!.tier}: ${fee} USD / ${limit} kredit` };
  const unit = Number(env.ELEVENLABS_USD_PER_CREDIT);
  if (Number.isFinite(unit) && unit > 0) return { usdPerCredit: unit, source: "env", note: "ELEVENLABS_USD_PER_CREDIT" };
  return { usdPerCredit: ELEVENLABS_DEFAULT_USD_PER_CREDIT, source: "default", note: "Creator keret feletti díj (0,30 USD / 1000 kredit), felső becslés" };
}
/** ElevenLabs `quota_exceeded` body → the numbers of its message (empty object if unparseable); any other body → null. */
export function elevenLabsQuota(body: string): { limit?: number; remaining?: number; required?: number } | null {
  let json: unknown;
  try { json = JSON.parse(body); } catch { return null; }
  const detail = (json as { detail?: { status?: unknown; code?: unknown; message?: unknown } })?.detail;
  if (detail?.status !== "quota_exceeded" && detail?.code !== "quota_exceeded") return null;
  const m = /quota of (\d+)\D+?(\d+) credits remaining\D+?(\d+) credits are required/.exec(String(detail.message ?? ""));
  return m ? { limit: Number(m[1]), remaining: Number(m[2]), required: Number(m[3]) } : {};
}
/** Credit guard: stop when the plan's used credits plus this run's credits reach `ratio` (default 90%) of the limit. */
export function elevenLabsQuotaStop(sub: { character_count: number; character_limit: number }, runCredits: number, ratio = 0.9): boolean {
  return sub.character_count + runCredits >= ratio * sub.character_limit;
}

export function geminiTtsBody(text: string, voice: string): string {
  return JSON.stringify({
    contents: [{ parts: [{ text: `${CLIP_TTS_INSTRUCTIONS} Olvasd fel: ${text}` }] }],
    generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  });
}

export function openAiTtsBody(text: string, voice: string): string {
  return JSON.stringify({ model: OPENAI_TTS_MODEL, voice, input: text, instructions: CLIP_TTS_INSTRUCTIONS, response_format: "mp3" });
}

/** A Gemini HTTP 200-zal, de hang nélkül válaszolt (mérve: `finishReason: "OTHER"`, üres `parts`) — átmeneti, újrapróbálható. */
export class GeminiNoAudioError extends Error {
  constructor(readonly finishReason: string) { super(`gemini-hang: a válaszban nincs hang (finishReason: ${finishReason})`); }
}
/** Egy mondatra legfeljebb ennyi Gemini-kérés hang nélküli válasznál (spec 2026-11-29-kisfilm-gemini-ures-valasz). */
export const GEMINI_NO_AUDIO_ATTEMPTS = 3;

/**
 * KISFILM-HANG-KVOTA: the quota id of a Gemini HTTP 429 body when it is a billing matter — a free-tier (`…-FreeTier`) or daily
 * (`…PerDay…`) quota (measured 2026-12-01: `GenerateRequestsPerDayPerProjectPerModel-FreeTier`, 10/day). A paid per-minute
 * limit is transient → `null`. Only the id (safe characters) leaves this function, never the raw provider body.
 */
export function geminiBillingQuota(body: string): string | null {
  let json: unknown;
  try { json = JSON.parse(body); } catch { return null; }
  const details = (json as { error?: { details?: unknown } })?.error?.details;
  if (!Array.isArray(details)) return null;
  for (const detail of details) {
    const violations = (detail as { violations?: unknown })?.violations;
    if (!Array.isArray(violations)) continue;
    for (const violation of violations) {
      const id = String((violation as { quotaId?: unknown })?.quotaId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
      if (/FreeTier|PerDay/.test(id)) return id;
    }
  }
  return null;
}

/**
 * KISFILM-HANG-NAPI-KVOTA: the quota id of a Gemini HTTP 429 body when it is a DAILY quota (`…PerDay…`, paid Tier 1 = 100
 * requests/day or free tier). Owner decision 2026-12-02: the voice switches to OpenAI until Pacific midnight — not an alarm.
 */
export function geminiDailyQuotaId(body: string): string | null {
  const id = geminiBillingQuota(body);
  return id && /PerDay/.test(id) ? id : null;
}
/** The Gemini TTS daily quota is used up (KISFILM-HANG-NAPI-KVOTA) — never retried, the next provider speaks. */
export class GeminiDailyQuotaError extends Error {
  constructor(readonly quotaId: string) { super(`gemini-hang: HTTP 429 napi kvóta (${quotaId})`); }
}

/** A Gemini-válaszból a PCM-hang és a mintavétel; hang nélküli válasznál `GeminiNoAudioError` (a törzs nem kerül a hibába). */
export function geminiPcm(json: unknown): { pcm: Buffer; rate: number } {
  const candidate = (json as { candidates?: Array<{ finishReason?: unknown; content?: { parts?: Array<{ inlineData?: { data?: unknown; mimeType?: unknown } }> } }> })?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const inlines = parts.map((part) => part?.inlineData).filter((inline) => typeof inline?.data === "string");
  const inline = inlines[0];
  const pcm = Buffer.concat(inlines.map((item) => Buffer.from(String(item!.data), "base64")));
  if (pcm.length < 2) throw new GeminiNoAudioError(String(candidate?.finishReason ?? "nincs").replace(/[^A-Z_]/gi, "").slice(0, 24) || "ismeretlen");
  const rate = Number(/rate=(\d+)/.exec(String(inline?.mimeType ?? ""))?.[1]) || GEMINI_PCM_RATE;
  return { pcm, rate };
}

/** PCM s16le mono → mp3 44,1 kHz 128 kbit/s mono (az ElevenLabs `mp3_44100_128` megfelelője), egy szálon. */
export const PCM_MP3_ARGS = (input: string, output: string, rate: number): string[] => ["-y", "-v", "error", "-threads", "1", "-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", input, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", "-map_metadata", "-1", output];
export type TtsExec = (file: string, args: string[], options: { timeout: number; killSignal: NodeJS.Signals }, callback: (error: Error | null) => void) => { kill(signal?: NodeJS.Signals): boolean };
const realExec: TtsExec = (file, args, options, callback) => execFile(file, args, options, (error) => callback(error));
/** Saját előtag: a kisfilm-munkamappák söprése (`websuli-clip-`) nem érinti a futó átalakítást; a mappa mindig törlődik. */
export const TTS_TMP_PREFIX = "websuli-tts-";
export const PCM_MP3_TIMEOUT_MS = 30_000;

/** `signal`: a szerver leállításakor (abort) az ffmpeg azonnal SIGKILL-t kap, és az átalakítás hibával zárul (review #691). */
export async function pcmToMp3(pcm: Buffer, rate: number, opt: { ffmpeg?: string; exec?: TtsExec; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
  return ffmpegConvert(pcm, "be.pcm", (input, output) => PCM_MP3_ARGS(input, output, rate), "gemini-hang", opt);
}

/**
 * KISFILM-KODBOL K3: a kész mp3 tempója (atempo, hangmagasság változatlan) — mesélő-tempó és 75 mp-es plafon. 64 kbit/s mono: beszédhez
 * bőven elég, és a pótlás (~2000 fejezet) a 3 GB-os médiakereten belül marad (mérve: a mai tár ~950 MB).
 */
export const MP3_TEMPO_ARGS = (input: string, output: string, factor: number): string[] => ["-y", "-v", "error", "-threads", "1", "-i", input, "-filter:a", `atempo=${factor.toFixed(3)}`, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", output];
export async function mp3Tempo(mp3: Buffer, factor: number, opt: { ffmpeg?: string; exec?: TtsExec; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
  return ffmpegConvert(mp3, "be.mp3", (input, output) => MP3_TEMPO_ARGS(input, output, factor), "tempó", opt);
}

async function ffmpegConvert(bytes: Buffer, inName: string, argsFor: (input: string, output: string) => string[], label: string, opt: { ffmpeg?: string; exec?: TtsExec; timeoutMs?: number; signal?: AbortSignal }): Promise<Buffer> {
  if (opt.signal?.aborted) throw new Error(`${label}: megszakítva`);
  const dir = await mkdtemp(path.join(tmpdir(), TTS_TMP_PREFIX));
  try {
    const input = path.join(dir, inName), output = path.join(dir, "ki.mp3");
    await writeFile(input, bytes);
    await new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | undefined;
      const done = (error: Error | null) => {
        if (onAbort) opt.signal?.removeEventListener("abort", onAbort);
        if (error) reject(new Error(`${label}: az mp3-átalakítás nem sikerült (${error.message.slice(0, 120)})`)); else resolve();
      };
      const child = (opt.exec ?? realExec)(opt.ffmpeg ?? "ffmpeg", argsFor(input, output), { timeout: opt.timeoutMs ?? PCM_MP3_TIMEOUT_MS, killSignal: "SIGKILL" }, done);
      if (opt.signal) {
        onAbort = () => { child.kill("SIGKILL"); };
        opt.signal.addEventListener("abort", onAbort, { once: true });
        if (opt.signal.aborted) onAbort();
      }
    });
    const mp3 = await readFile(output);
    if (!mp3.length) throw new Error(`${label}: az mp3-átalakítás üres kimenetet adott`);
    return mp3;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
