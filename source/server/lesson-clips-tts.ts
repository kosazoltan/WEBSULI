import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Egyetlen hangútvonal, két szolgáltató (docs/specs/2026-12-29-f20-modellcsere.md): minden hang az OpenRouteren át szól. Elöl az évfolyam
 * mesélője (ElevenLabs), utána a másik mesélő (ElevenLabs), végül egy magyar anyanyelvi Microsoft-hang — így az ElevenLabs kiesésekor is
 * elkészül a kisfilm. A Gemini- és az OpenAI-hang, valamint a közvetlen ElevenLabs-út kivezetve: egy mondat egy helyen fizetendő.
 */
export type ClipTtsName = "openrouter-elevenlabs" | "openrouter-elevenlabs-alt" | "openrouter-mai";
export const CLIP_TTS_ORDER: readonly ClipTtsName[] = ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "openrouter-mai"];
/** The proven OpenRouter call (D:/tmp/kisfilm-hang/work/gen.py, measured 2026-12-02): OpenAI-shaped body, mp3 bytes back, no word timings. */
export const OPENROUTER_TTS_URL = "https://openrouter.ai/api/v1/audio/speech";
export const OPENROUTER_TTS_MODEL = "elevenlabs/eleven-v4-turbo";
/** OpenRouter list price of Eleven v4 Turbo: 0.00004 USD / character = 40 USD per 1M characters (measured = list price). */
export const OPENROUTER_TTS_USD_PER_MCHAR = 40;
/** A második szolgáltató (Microsoft MAI-Voice-2.1): magyar, angol, német és francia anyanyelvi hangokkal; mérve 2026-12-29. */
export const OPENROUTER_MAI_MODEL = "microsoft/mai-voice-2.1";
export const OPENROUTER_MAI_USD_PER_MCHAR = 22;
/** Az évfolyam mesélőjéhez illő tartalék magyar hang (Csaba → Levente, Vera → Lilla). */
export function maiNarrator(voice: { name: string }): { id: string; name: string } {
  const name = voice.name === "Vera" ? "Lilla" : "Levente";
  return { id: `hu-HU-${name}:MAI-Voice-2.1`, name };
}
export function openRouterTtsBody(text: string, voiceId: string, model: string = OPENROUTER_TTS_MODEL): string {
  return JSON.stringify({ model, input: text, voice: voiceId, response_format: "mp3" });
}

/**
 * `fallback: false` (`LESSON_CLIP_TTS_FALLBACK=off`): only the grade narrator speaks — a failing sentence fails the chapter instead of
 * switching to another narrator. `primary: "off"` (`LESSON_CLIP_TTS_PRIMARY=off`): no server-side voice. Every other value
 * of the variable (also the retired gemini / openai / elevenlabs) means the grade narrator.
 */
export type ClipTtsSettings = { primary?: "off"; fallback?: false };
export function clipTtsSettings(env: Record<string, string | undefined> = process.env): ClipTtsSettings {
  return {
    ...(env.LESSON_CLIP_TTS_PRIMARY?.trim().toLowerCase() === "off" ? { primary: "off" as const } : {}),
    ...(env.LESSON_CLIP_TTS_FALLBACK?.trim().toLowerCase() === "off" ? { fallback: false as const } : {}),
  };
}
export function clipTtsOrder(settings: ClipTtsSettings = {}): ClipTtsName[] {
  if (settings.primary === "off") return [];
  return settings.fallback === false ? [CLIP_TTS_ORDER[0]] : [...CLIP_TTS_ORDER];
}

export type TtsExec = (file: string, args: string[], options: { timeout: number; killSignal: NodeJS.Signals }, callback: (error: Error | null) => void) => { kill(signal?: NodeJS.Signals): boolean };
const realExec: TtsExec = (file, args, options, callback) => execFile(file, args, options, (error) => callback(error));
/** Saját előtag: a kisfilm-munkamappák söprése (`websuli-clip-`) nem érinti a futó átalakítást; a mappa mindig törlődik. */
export const TTS_TMP_PREFIX = "websuli-tts-";
export const MP3_CONVERT_TIMEOUT_MS = 30_000;

/**
 * KISFILM-KODBOL K3: a kész mp3 tempója (atempo, hangmagasság változatlan) — mesélő-tempó és 75 mp-es plafon. 64 kbit/s mono: beszédhez
 * bőven elég, és a pótlás (~2000 fejezet) a 3 GB-os médiakereten belül marad (mérve: a mai tár ~950 MB).
 */
export const MP3_TEMPO_ARGS = (input: string, output: string, factor: number): string[] => ["-y", "-v", "error", "-threads", "1", "-i", input, "-filter:a", `atempo=${factor.toFixed(3)}`, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", output];
export async function mp3Tempo(mp3: Buffer, factor: number, opt: { ffmpeg?: string; exec?: TtsExec; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
  return ffmpegConvert(mp3, "be.mp3", (input, output) => MP3_TEMPO_ARGS(input, output, factor), "tempó", opt);
}

/**
 * KISFILM-NYELVI-NATIV-HANG: the segment mp3s of one step joined into one mono 44.1 kHz mp3 (like the tempo output). A native
 * foreign part is slowed (`tempo`, atempo) and padded with `padMs` silence before and after ("tagolva").
 */
/** `trim`: cut the part's own leading/trailing TTS silence (KISFILM-NYELVI-SZEGMENS-OSSZEVONAS: 75 of 96 fragments of one clip were
 *  ≤ 9 characters yet 0.7–1.0 s long — mostly silence). */
export type Mp3Part = { tempo?: number; padMs?: number; trim?: boolean };
const TRIM_EDGE = "silenceremove=start_periods=1:start_silence=0.04:start_threshold=-45dB";
export const MP3_CONCAT_ARGS = (inputs: readonly string[], output: string, parts: readonly Mp3Part[]): string[] => {
  const chains = parts.map((p, i) => {
    const f = ["aresample=44100", "aformat=sample_fmts=fltp:channel_layouts=mono"];
    if (p.trim) f.push(TRIM_EDGE, "areverse", TRIM_EDGE, "areverse");
    if (p.tempo && p.tempo !== 1) f.push(`atempo=${p.tempo.toFixed(3)}`);
    if (p.padMs) f.push(`adelay=${Math.round(p.padMs)}`, `apad=pad_dur=${(p.padMs / 1000).toFixed(3)}`);
    return `[${i}:a]${f.join(",")}[a${i}]`;
  });
  const filter = `${chains.join(";")};${parts.map((_, i) => `[a${i}]`).join("")}concat=n=${parts.length}:v=0:a=1[out]`;
  return ["-y", "-v", "error", "-threads", "1", ...inputs.flatMap((input) => ["-i", input]), "-filter_complex", filter, "-map", "[out]", "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", output];
};
export async function mp3Concat(parts: ReadonlyArray<Mp3Part & { bytes: Buffer }>, opt: { ffmpeg?: string; exec?: TtsExec; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
  if (!parts.length) throw new Error("hang-összefűzés: nincs rész");
  if (opt.signal?.aborted) throw new Error("hang-összefűzés: megszakítva");
  const dir = await mkdtemp(path.join(tmpdir(), TTS_TMP_PREFIX));
  try {
    const inputs = parts.map((_, i) => path.join(dir, `r${i}.mp3`));
    await Promise.all(parts.map((p, i) => writeFile(inputs[i], p.bytes)));
    const output = path.join(dir, "ki.mp3");
    await new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | undefined;
      const done = (error: Error | null) => {
        if (onAbort) opt.signal?.removeEventListener("abort", onAbort);
        if (error) reject(new Error(`hang-összefűzés: az mp3-átalakítás nem sikerült (${error.message.slice(0, 120)})`)); else resolve();
      };
      const child = (opt.exec ?? realExec)(opt.ffmpeg ?? "ffmpeg", MP3_CONCAT_ARGS(inputs, output, parts), { timeout: opt.timeoutMs ?? MP3_CONVERT_TIMEOUT_MS, killSignal: "SIGKILL" }, done);
      if (opt.signal) {
        onAbort = () => { child.kill("SIGKILL"); };
        opt.signal.addEventListener("abort", onAbort, { once: true });
        if (opt.signal.aborted) onAbort();
      }
    });
    const mp3 = await readFile(output);
    if (!mp3.length) throw new Error("hang-összefűzés: üres kimenet");
    return mp3;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** `signal`: a szerver leállításakor (abort) az ffmpeg azonnal SIGKILL-t kap, és az átalakítás hibával zárul (review #691). */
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
      const child = (opt.exec ?? realExec)(opt.ffmpeg ?? "ffmpeg", argsFor(input, output), { timeout: opt.timeoutMs ?? MP3_CONVERT_TIMEOUT_MS, killSignal: "SIGKILL" }, done);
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
