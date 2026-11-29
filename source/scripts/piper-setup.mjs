#!/usr/bin/env node
// Piper TTS letöltése a build végén (spec: docs/specs/2026-11-29-kisfilm-piper-hang.md).
// Csak Linux x86_64-en ÉS Render-buildben (RENDER) vagy PIPER_SETUP=1 mellett fut; PIPER_SETUP=0 kikapcsolja.
// Idempotens: a rögzített hashekkel egyező `.piper/KESZ` jelölőnél nem tölt le újra. Hibánál a build NEM bukik (a kisfilm
// a régi hangúton megy tovább), de a hiba hangosan a build-naplóba kerül, és a félkész telepítés törlődik.
/* global process, console, fetch, AbortSignal, Buffer */
/* eslint-disable no-console -- a build-napló a kimenet (Render build-log) */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RELEASE = "2023.11.14-2";
const HF_REV = "7d1912925c997866f80a3948d2122926c87a6058";
const VOICE = "hu_HU-berta-medium";
const FILES = [
  { name: "piper_linux_x86_64.tar.gz", url: `https://github.com/rhasspy/piper/releases/download/${RELEASE}/piper_linux_x86_64.tar.gz`, sha256: "a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992" },
  { name: `${VOICE}.onnx`, url: `https://huggingface.co/rhasspy/piper-voices/resolve/${HF_REV}/hu/hu_HU/berta/medium/${VOICE}.onnx`, sha256: "dfab34c778ca19b3c8aa9a87dc1f542def96810419920f51330567093068478b" },
  { name: `${VOICE}.onnx.json`, url: `https://huggingface.co/rhasspy/piper-voices/resolve/${HF_REV}/hu/hu_HU/berta/medium/${VOICE}.onnx.json`, sha256: "82683edde9a71a9779660bfa5b06e277236d8c196dc75141d363a00c8aac8efa" },
];
const MARKER = JSON.stringify({ release: RELEASE, files: FILES.map((f) => f.sha256) });
const log = (msg) => console.log(`[piper-setup] ${msg}`);

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", process.env.PIPER_DIR?.trim() || ".piper");
const bin = path.join(dir, "piper", "piper");

/**
 * Mérve 2026-11-29 (Docker, Debian 12): a 2023.11.14-2-es C++ Piper a Berta-modell (piper 1.5.0) konfigurációján elhasal
 * („"aɪ" is not a single codepoint”, SIGABRT): az új tanító a magánhangzó-párokat (`vowel_clusters`) egy-egy azonosítóra
 * vonja össze. A magyar tanítóadatban ezek nem fordulnak elő (`phoneme_counts`), és a C++ fonémaosztó betűnként azonosít —
 * ezért a többkarakteres kulcsok és a `vowel_clusters` elhagyása a magyar kiejtést nem változtatja.
 */
function cppCompatibleConfig(bytes) {
  const config = JSON.parse(bytes.toString("utf8"));
  const map = config.phoneme_id_map ?? {};
  for (const key of Object.keys(map)) if ([...key].length !== 1) delete map[key];
  delete config.vowel_clusters;
  return Buffer.from(JSON.stringify(config, null, 2));
}

async function download(file) {
  const started = Date.now();
  const res = await fetch(file.url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${file.name}: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash !== file.sha256) throw new Error(`${file.name}: sha256 eltér (${hash})`);
  await writeFile(path.join(dir, file.name), file.name.endsWith(".json") ? cppCompatibleConfig(bytes) : bytes);
  log(`letöltve: ${file.name} (${bytes.length} bájt, ${Date.now() - started} ms, sha256 OK)`);
}

function probe() {
  const wav = path.join(dir, "proba.wav");
  const env = { ...process.env, LD_LIBRARY_PATH: [path.dirname(bin), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") };
  const started = Date.now();
  const r = spawnSync(bin, ["--model", path.join(dir, `${VOICE}.onnx`), "--espeak_data", path.join(dir, "piper", "espeak-ng-data"), "--output_file", wav], { input: "Szia! Ez a kisfilm saját hangjának próbája.\n", env, timeout: 120_000, killSignal: "SIGKILL" });
  const ms = Date.now() - started;
  if (r.status !== 0 || !existsSync(wav)) throw new Error(`próba: kilépési kód ${r.status ?? r.signal}: ${String(r.stderr ?? "").trim().slice(-300)}`);
  return { ms, wav };
}

async function main() {
  if (process.env.PIPER_SETUP === "0") return log("kihagyva (PIPER_SETUP=0)");
  if (!(process.env.PIPER_SETUP === "1" || process.env.RENDER)) return log("kihagyva (nem Render-build; PIPER_SETUP=1 kényszeríti)");
  if (process.platform !== "linux" || process.arch !== "x64") return log(`kihagyva (${process.platform}/${process.arch}: csak linux/x64)`);
  await mkdir(dir, { recursive: true });
  const markerPath = path.join(dir, "KESZ");
  const ready = existsSync(markerPath) && (await readFile(markerPath, "utf8")) === MARKER && existsSync(bin) && FILES.slice(1).every((f) => existsSync(path.join(dir, f.name)));
  if (ready) log(`már telepítve (${RELEASE}, ${VOICE})`);
  else {
    await rm(markerPath, { force: true });
    for (const file of FILES) await download(file);
    const tarball = path.join(dir, FILES[0].name);
    const tar = spawnSync("tar", ["xzf", tarball, "-C", dir], { stdio: "inherit" });
    if (tar.status !== 0) throw new Error(`tar: kilépési kód ${tar.status}`);
    await rm(tarball, { force: true });
    await writeFile(markerPath, MARKER);
  }
  const { ms, wav } = probe();
  const size = (await stat(wav)).size;
  const byteRate = (await readFile(wav)).readUInt32LE(28) || 44100;
  const audioMs = Math.round(((size - 44) / byteRate) * 1000);
  await rm(wav, { force: true });
  log(`próba: OK, szintézis ${ms} ms (modellbetöltéssel), hang ${audioMs} ms, ${(ms / Math.max(1, audioMs)).toFixed(2)}× valós idő — ${bin}`);
  const ff = spawnSync(process.env.FFMPEG_PATH?.trim() || "ffmpeg", ["-hide_banner", "-version"], { encoding: "utf8" });
  log(ff.status === 0 ? `ffmpeg: ${String(ff.stdout).split("\n")[0].slice(0, 80)}` : "FIGYELEM: nincs ffmpeg — a Piper-hang mp3-kódolása nem fog menni");
}

main().catch(async (error) => {
  console.error(`[piper-setup] HIBA (a build folytatódik, a kisfilm a régi hangúton megy): ${error?.message ?? error}`);
  // Félkész telepítés ne maradjon: a futásidő a bináris + modell jelenlétéből dönt.
  await rm(path.join(dir, "piper"), { recursive: true, force: true }).catch(() => undefined);
  await rm(path.join(dir, "KESZ"), { force: true }).catch(() => undefined);
});
