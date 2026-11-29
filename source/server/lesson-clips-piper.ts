import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { logger } from "./lib/logger";

/**
 * Saját szerveren futó Piper TTS (spec: docs/specs/2026-11-29-kisfilm-piper-hang.md). Tulajdonosi döntés 2026-11-29: a kisfilm fő
 * narrátora a magyar `hu_HU-berta-medium` hang, minden sávban ugyanaz (egy narrátor); az ElevenLabs csak tartalék.
 * A binárist és a modellt a build tölti le (`scripts/piper-setup.mjs` → `.piper/`); hiányukban a Piper nem elérhető.
 */
export const PIPER_VOICE = "hu_HU-berta-medium";
/** Mérve 2026-11-29 (Docker, 1 CPU): 4,3 s hang ≈ 7,3 s (modellbetöltéssel) — a 120 s a leghosszabb jelenetnek is bőven elég. */
export const PIPER_TIMEOUT_MS = 120_000;
export const PIPER_MP3_TIMEOUT_MS = 30_000;

export type PiperInstall = { dir: string; bin: string; model: string };
export type ClipTtsName = "piper" | "elevenlabs";

/** A letöltött Piper helye (`PIPER_DIR`, különben `<cwd>/.piper`); ha a bináris vagy a modell hiányzik, `null`. */
export function piperInstall(env: Record<string, string | undefined> = process.env, cwd: string = process.cwd(), exists: (p: string) => boolean = existsSync): PiperInstall | null {
  const dir = path.resolve(cwd, env.PIPER_DIR?.trim() || ".piper");
  const bin = path.join(dir, "piper", "piper"), model = path.join(dir, `${PIPER_VOICE}.onnx`);
  return exists(bin) && exists(model) && exists(`${model}.json`) ? { dir, bin, model } : null;
}

/**
 * A hangszolgáltatók sorrendje a `LESSON_CLIP_TTS` kapcsoló szerint: alapból (üres / ismeretlen / `piper`) Piper → ElevenLabs,
 * `elevenlabs`: ElevenLabs → Piper, `off`: nincs szerveroldali hang (a kliens tartalék hangja szól). Csak az elérhető marad.
 */
export function clipTtsOrder(mode: string | undefined, available: { piper: boolean; elevenLabs: boolean }): ClipTtsName[] {
  const m = mode?.trim().toLowerCase();
  if (m === "off") return [];
  const order: ClipTtsName[] = m === "elevenlabs" ? ["elevenlabs", "piper"] : ["piper", "elevenlabs"];
  return order.filter((name) => (name === "piper" ? available.piper : available.elevenLabs));
}

export type PiperRunOptions = { input?: string; timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv };
export type PiperRun = (file: string, args: string[], options: PiperRunOptions) => Promise<void>;

/** Külső folyamat futtatása: szöveg stdin-en, időkorlátnál / megszakításnál SIGKILL; nem nulla kilépésnél hiba (stderr-vég). */
export const spawnRun: PiperRun = (file, args, options) => new Promise<void>((resolve, reject) => {
  if (options.signal?.aborted) { reject(new Error(`${path.basename(file)}: megszakítva`)); return; }
  const child = spawn(file, args, { stdio: ["pipe", "ignore", "pipe"], env: options.env ?? process.env, windowsHide: true });
  let stderr = "", settled = false;
  const finish = (error: Error | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
    if (error) reject(error); else resolve();
  };
  const kill = (why: string) => { child.kill("SIGKILL"); finish(new Error(`${path.basename(file)}: ${why}`)); };
  const onAbort = () => kill("megszakítva");
  const timer = setTimeout(() => kill(`időtúllépés (${options.timeoutMs} ms)`), options.timeoutMs);
  options.signal?.addEventListener("abort", onAbort, { once: true });
  child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-400); });
  child.on("error", (error) => finish(error));
  child.on("close", (code, sig) => finish(code === 0 ? null : new Error(`${path.basename(file)}: kilépési kód ${code ?? sig}: ${stderr.trim().slice(-200)}`)));
  child.stdin.on("error", () => undefined);
  child.stdin.end(options.input ?? "");
});

/** Egyszerre egy Piper-szintézis (1 CPU / 2 GB): a következő csak az előző (wav + mp3) lezárulta után indul. */
let piperTail: Promise<unknown> = Promise.resolve();
function piperQueue<T>(work: () => Promise<T>): Promise<T> {
  const next = piperTail.then(work, work);
  piperTail = next.catch(() => undefined);
  return next;
}

/** A wav hossza ezredmásodpercben a fejléc bájtsebességéből (0: nem megállapítható). */
function wavMs(bytes: Buffer): number {
  if (bytes.length <= 44 || bytes.toString("latin1", 0, 4) !== "RIFF") return 0;
  const byteRate = bytes.readUInt32LE(28);
  return byteRate ? Math.round(((bytes.length - 44) / byteRate) * 1000) : 0;
}

export const PIPER_MP3_ARGS = (wav: string, mp3: string): string[] => ["-y", "-v", "error", "-threads", "1", "-i", wav, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", "-map_metadata", "-1", "-id3v2_version", "0", mp3];

/**
 * Egy mondat hangja Piperrel: a szöveg EGY sorban megy a stdin-re (a Piper soronként külön fájlt írna), wav → ffmpeg → mp3
 * (44,1 kHz, 128 kbit/s — a `CLIP_AUDIO_FORMAT` minősége). A mért szintézisidő a naplóba kerül (Render-CPU mérése).
 */
export async function piperSpeech(text: string, install: PiperInstall, opt: { run?: PiperRun; ffmpeg?: string; signal?: AbortSignal } = {}): Promise<Buffer> {
  const run = opt.run ?? spawnRun;
  const line = `${text.replace(/\s+/g, " ").trim()}\n`;
  return piperQueue(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "websuli-piper-"));
    try {
      const wav = path.join(dir, "hang.wav"), mp3 = path.join(dir, "hang.mp3");
      const libDir = path.dirname(install.bin);
      const env = { ...process.env, LD_LIBRARY_PATH: [libDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") };
      const started = Date.now();
      await run(install.bin, ["--model", install.model, "--espeak_data", path.join(libDir, "espeak-ng-data"), "--output_file", wav], { input: line, timeoutMs: PIPER_TIMEOUT_MS, signal: opt.signal, env });
      const synthMs = Date.now() - started;
      const audioMs = wavMs(await readFile(wav));
      const encodeStarted = Date.now();
      await run(opt.ffmpeg ?? "ffmpeg", PIPER_MP3_ARGS(wav, mp3), { timeoutMs: PIPER_MP3_TIMEOUT_MS, signal: opt.signal });
      const bytes = await readFile(mp3);
      if (!bytes.length) throw new Error("piper: üres mp3");
      const ratio = audioMs ? (synthMs / audioMs).toFixed(2) : "?";
      logger.info(`[lesson-clips] Piper-hang (Berta): szintézis ${synthMs} ms, hang ${audioMs} ms (${ratio}× valós idő), mp3 ${Date.now() - encodeStarted} ms, ${line.length - 1} karakter`);
      return bytes;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
}
