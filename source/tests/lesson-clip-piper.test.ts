import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { CLIP_BAND_STYLE } from "../shared/clip-style";
import { clipProviders } from "../server/lesson-clips-providers";
import { clipTtsOrder, piperInstall, piperSpeech, spawnRun, type PiperInstall, type PiperRun } from "../server/lesson-clips-piper";

// Spec: docs/specs/2026-11-29-kisfilm-piper-hang.md — a kisfilm fő narrátora a saját szerveren futó Piper (Berta).
// Hálózat és valódi Piper nincs: a futtató (PiperRun) és a fetch csonkolt.

const INSTALL: PiperInstall = { dir: "/opt/piper-teszt", bin: "/opt/piper-teszt/piper/piper", model: "/opt/piper-teszt/hu_HU-berta-medium.onnx" };

function wav(ms: number): Buffer {
  const rate = 22050, byteRate = rate * 2, data = Math.round((byteRate * ms) / 1000);
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0, "latin1"); b.writeUInt32LE(36 + data, 4); b.write("WAVEfmt ", 8, "latin1");
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(byteRate, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36, "latin1"); b.writeUInt32LE(data, 40);
  return b;
}

/** Csonkolt futtató: a Piper-hívás wav-ot, az ffmpeg-hívás mp3-at ír a megadott kimenetre. */
function fakeRun(log: Array<{ file: string; args: string[]; input?: string }>, opt: { failPiper?: boolean; delayMs?: number; live?: { now: number; max: number } } = {}): PiperRun {
  return async (file, args, o) => {
    log.push({ file, args, input: o.input });
    if (opt.live) { opt.live.now++; opt.live.max = Math.max(opt.live.max, opt.live.now); }
    try {
      if (opt.delayMs) await new Promise((r) => setTimeout(r, opt.delayMs));
      if (file === INSTALL.bin) {
        if (opt.failPiper) throw new Error("piper: kilépési kód 1");
        await writeFile(args[args.indexOf("--output_file") + 1], wav(1500));
      } else {
        await writeFile(args[args.length - 1], Buffer.from("MP3-ADAT"));
      }
    } finally { if (opt.live) opt.live.now--; }
  };
}

test("piperInstall: hiányzó bináris vagy modell → null (Windows-fejlesztés, tesztek); PIPER_DIR felülírja a helyet", () => {
  assert.equal(piperInstall({}, "/app", () => false), null);
  assert.equal(piperInstall({}, "/app", (p) => !p.endsWith(".onnx")), null, "modell nélkül nem elérhető");
  const found = piperInstall({}, "/app", () => true);
  assert.ok(found);
  assert.equal(path.resolve(found.dir), path.resolve("/app/.piper"));
  assert.equal(path.basename(found.model), "hu_HU-berta-medium.onnx");
  assert.equal(path.resolve(piperInstall({ PIPER_DIR: "/x/p" }, "/app", () => true)!.dir), path.resolve("/x/p"));
});

test("clipTtsOrder: alapból Piper az első, LESSON_CLIP_TTS=elevenlabs megfordítja, off kikapcsol, csak az elérhető marad", () => {
  const both = { piper: true, elevenLabs: true };
  assert.deepEqual(clipTtsOrder(undefined, both), ["piper", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder("piper", both), ["piper", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder(" ElevenLabs ", both), ["elevenlabs", "piper"]);
  assert.deepEqual(clipTtsOrder("off", both), []);
  assert.deepEqual(clipTtsOrder("valami", both), ["piper", "elevenlabs"], "ismeretlen érték = alap");
  assert.deepEqual(clipTtsOrder(undefined, { piper: false, elevenLabs: true }), ["elevenlabs"]);
  assert.deepEqual(clipTtsOrder("elevenlabs", { piper: true, elevenLabs: false }), ["piper"]);
  assert.deepEqual(clipTtsOrder(undefined, { piper: false, elevenLabs: false }), []);
});

test("piperSpeech: stdin-szöveg egy sorban, wav → ffmpeg mp3 (44,1 kHz, 128k), az ideiglenes mappa törlődik", async () => {
  const log: Array<{ file: string; args: string[]; input?: string }> = [];
  const mp3 = await piperSpeech("Első mondat.\nMásodik   mondat.", INSTALL, { run: fakeRun(log), ffmpeg: "ffmpeg-teszt" });
  assert.equal(mp3.toString(), "MP3-ADAT");
  assert.equal(log.length, 2);
  assert.equal(log[0].file, INSTALL.bin);
  assert.equal(log[0].input, "Első mondat. Második mondat.\n", "a Piper soronként külön hangot írna — egy sor megy");
  assert.equal(log[0].args[log[0].args.indexOf("--model") + 1], INSTALL.model);
  assert.equal(log[1].file, "ffmpeg-teszt");
  for (const flag of ["libmp3lame", "128k", "44100"]) assert.ok(log[1].args.includes(flag), `ffmpeg: ${flag}`);
  const wavPath = log[0].args[log[0].args.indexOf("--output_file") + 1];
  assert.equal(existsSync(path.dirname(wavPath)), false, "az ideiglenes mappa törölve");
});

test("piperSpeech: egyszerre EGY Piper-folyamat fut (1 CPU / 2 GB), hibánál is törlődik a mappa", async () => {
  const log: Array<{ file: string; args: string[]; input?: string }> = [];
  const live = { now: 0, max: 0 };
  await Promise.all([1, 2, 3].map((i) => piperSpeech(`Mondat ${i}.`, INSTALL, { run: fakeRun(log, { delayMs: 15, live }) })));
  assert.equal(live.max, 1);
  const failLog: typeof log = [];
  await assert.rejects(piperSpeech("Hibás.", INSTALL, { run: fakeRun(failLog, { failPiper: true }) }), /piper/);
  const wavPath = failLog[0].args[failLog[0].args.indexOf("--output_file") + 1];
  assert.equal(existsSync(path.dirname(wavPath)), false);
});

test("spawnRun: időkorlátnál és megszakításnál megöli a folyamatot (SIGKILL), nem vár a végére", async () => {
  const hang = ["-e", "setTimeout(() => {}, 20000)"];
  let started = Date.now();
  await assert.rejects(spawnRun(process.execPath, hang, { timeoutMs: 300 }), /időtúllépés/);
  assert.ok(Date.now() - started < 5000);
  const ac = new AbortController();
  started = Date.now();
  const p = spawnRun(process.execPath, hang, { timeoutMs: 20000, signal: ac.signal });
  setTimeout(() => ac.abort(), 100);
  await assert.rejects(p, /megszakítva/);
  assert.ok(Date.now() - started < 5000);
  await spawnRun(process.execPath, ["-e", "process.stdin.resume(); process.stdin.on('end', () => process.exit(0))"], { timeoutMs: 10000, input: "szöveg\n" });
  await assert.rejects(spawnRun(process.execPath, ["-e", "process.exit(3)"], { timeoutMs: 10000 }), /kilépési kód 3/);
});

test("clipProviders: elérhető Piper mellett a Piper szól, az ElevenLabs nem hívódik, és az ElevenLabs-hangkapu nincs bekötve", async () => {
  const realFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (async () => { fetches++; return new Response(Buffer.from("ELEVEN"), { status: 200 }); }) as typeof fetch;
  try {
    const log: Array<{ file: string; args: string[]; input?: string }> = [];
    const deps = clipProviders({ openRouter: "k", elevenLabs: "e" }, {}, { install: INSTALL, run: fakeRun(log) });
    const audio = await deps.speech!("Szia!", CLIP_BAND_STYLE.adventure.voice);
    assert.equal(audio.toString(), "MP3-ADAT");
    assert.equal(fetches, 0);
    assert.equal(deps.hear, undefined, "Piper-hangra nem az ElevenLabs-felismerő ítél (kvóta / elnéző saját felismerő)");
    // Egy narrátor: minden sáv hangja ugyanaz a Piper-hívás (Berta).
    await deps.speech!("Szia!", CLIP_BAND_STYLE.explorer.voice);
    const piperCalls = log.filter((c) => c.file === INSTALL.bin);
    const model = (args: string[]) => args[args.indexOf("--model") + 1];
    assert.equal(piperCalls.length, 2);
    assert.equal(model(piperCalls[0].args), model(piperCalls[1].args));
  } finally { globalThis.fetch = realFetch; }
});

test("clipProviders: Piper-hiba után ElevenLabs (ha van kulcs); kulcs nélkül a hiba a hívóé (kliens tartalék hang)", async () => {
  const realFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (async () => { fetches++; return new Response(Buffer.from("ELEVEN"), { status: 200 }); }) as typeof fetch;
  try {
    const withKey = clipProviders({ openRouter: "k", elevenLabs: "e" }, {}, { install: INSTALL, run: fakeRun([], { failPiper: true }) });
    assert.equal((await withKey.speech!("Szia!", CLIP_BAND_STYLE.adventure.voice)).toString(), "ELEVEN");
    assert.equal(fetches, 1);
    const noKey = clipProviders({ openRouter: "k" }, {}, { install: INSTALL, run: fakeRun([], { failPiper: true }) });
    await assert.rejects(noKey.speech!("Szia!", CLIP_BAND_STYLE.adventure.voice), /piper/);
  } finally { globalThis.fetch = realFetch; }
});

test("clipProviders: LESSON_CLIP_TTS=off → nincs szerveroldali hang; elevenlabs → az ElevenLabs az első és a hangkapuja is él", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(Buffer.from("ELEVEN"), { status: 200 })) as typeof fetch;
  try {
    const log: Array<{ file: string; args: string[]; input?: string }> = [];
    assert.equal(clipProviders({ openRouter: "k", elevenLabs: "e" }, {}, { install: INSTALL, run: fakeRun(log), mode: "off" }).speech, undefined);
    const eleven = clipProviders({ openRouter: "k", elevenLabs: "e" }, {}, { install: INSTALL, run: fakeRun(log), mode: "elevenlabs" });
    assert.equal((await eleven.speech!("Szia!", CLIP_BAND_STYLE.adventure.voice)).toString(), "ELEVEN");
    assert.equal(log.length, 0);
    assert.ok(eleven.hear, "ElevenLabs-első sorrendnél a régi hangkapu marad");
    // Piper nélkül (Windows-fejlesztés): a régi út változatlan.
    const old = clipProviders({ openRouter: "k", elevenLabs: "e" }, {}, { install: null });
    assert.ok(old.speech && old.hear);
    assert.equal(clipProviders({ openRouter: "k" }, {}, { install: null }).speech, undefined);
  } finally { globalThis.fetch = realFetch; }
});
