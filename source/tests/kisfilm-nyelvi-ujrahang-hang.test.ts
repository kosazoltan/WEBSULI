import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CLIP_FOREIGN_LANGS } from "../shared/clip-lang";
import { clipVoiceSatisfies, formatClipVoice, OWNER_CHOSEN_VOICES, parseClipVoice } from "../shared/clip-voice";
import { CLIP_VOICE_CSABA } from "../shared/clip-style";
import type { ClipDeps } from "../server/lesson-clips";
import { recordChapterVoice, revoiceTodo } from "../server/lesson-clips-voice";
import { revoiceVideoClipNative } from "../server/lesson-clips-lang";
import * as lib from "../scripts/kisfilm-nyelvi-lib";

// KISFILM-NYELVI-UJRAHANG hang-oszlop (docs/specs/2026-12-09-kisfilm-nyelvi-ujrahang-hang-oszlop.md): after #866 the language
// re-voice must store a voice + producer, and the narrator re-voicer must never touch a clip with native foreign segments.

const EN = CLIP_FOREIGN_LANGS.angol!;
const FR = CLIP_FOREIGN_LANGS.francia!;
const NATIVE_EN = "openrouter-elevenlabs/Csaba|en=openrouter-elevenlabs-native/Jessica";

function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

test("narrator re-voicer: a row with native segments (voice label or langSpans flag) is never re-voiced", () => {
  const rows = [
    { lessonId: "a", sectionIndex: 0, voice: NATIVE_EN },
    { lessonId: "a", sectionIndex: 1, voice: "gemini/Aoede+openai/nova|en=openai-native/coral" },
    { lessonId: "b", sectionIndex: 0, voice: null, native: true },
    { lessonId: "b", sectionIndex: 1, voice: null },
    { lessonId: "c", sectionIndex: 0, voice: "openai/nova" },
  ];
  const r = revoiceTodo(rows, ["gemini/Aoede", ...OWNER_CHOSEN_VOICES]);
  assert.deepEqual(r.todo, [{ id: "b", idx: 1 }, { id: "c", idx: 0 }]);
  assert.equal(r.skipped, 3);
  const src = readFileSync(new URL("../scripts/kisfilm-ujrahang.mts", import.meta.url), "utf8");
  assert.match(src, /langSpans/, "the Aoede batch reads the native-segment flag of a code clip");
  assert.match(src, /native: /, "…and passes it to revoiceTodo");
});

test("owner-chosen voices: the OpenRouter route of the same ElevenLabs narrators is kept too", () => {
  for (const v of ["openrouter-elevenlabs/Csaba", "openrouter-elevenlabs/Vera"]) {
    assert.ok(OWNER_CHOSEN_VOICES.some((t) => clipVoiceSatisfies(v, t)), v);
  }
});

test("voice label: a native voice name with a diacritic (Anaïs) is a valid label", () => {
  const text = formatClipVoice({ narrator: ["openrouter-elevenlabs/Vera"], native: { fr: "openrouter-elevenlabs-native/Anaïs" } });
  assert.equal(text, "openrouter-elevenlabs/Vera|fr=openrouter-elevenlabs-native/Anaïs");
  assert.deepEqual(parseClipVoice(text), { narrator: ["openrouter-elevenlabs/Vera"], native: { fr: "openrouter-elevenlabs-native/Anaïs" } });
});

test("recorder: the native chain is recorded as |<lang>=…; a native-only step is not a narrator", async () => {
  const deps = {
    speech: async () => Object.assign(mp3("HU"), { tts: "openrouter-elevenlabs", ttsVoice: "Csaba" }),
    foreignSpeech: async (_t: string, lang: typeof EN) => Object.assign(mp3("EN"), { tts: "openrouter-elevenlabs-native", ttsVoice: lang.nativeVoice!.name }),
  } as unknown as ClipDeps;
  const rec = recordChapterVoice(deps);
  await rec.deps.speech!("magyar", CLIP_VOICE_CSABA);
  await rec.deps.foreignSpeech!("I see her.", EN);
  assert.equal(rec.label([{ tts: "openrouter-elevenlabs" }, { tts: "openrouter-elevenlabs-native" }, { tts: "openrouter-elevenlabs" }]), NATIVE_EN);
  const fr = recordChapterVoice(deps);
  await fr.deps.speech!("magyar", CLIP_VOICE_CSABA);
  await fr.deps.foreignSpeech!("Bonjour.", FR);
  assert.equal(fr.label([{ tts: "openrouter-elevenlabs" }]), "openrouter-elevenlabs/Csaba|fr=openrouter-elevenlabs-native/Anaïs");
});

const ID = (n: number) => String(n).repeat(32).slice(0, 32).replace(/[^a-f0-9]/g, "a");
const SAY = "Angolul a névmás attól függ, mi a szerepe.";
const videoClip = { v: 2 as const, band: "adventure" as const, title: "Próba", shots: [{ image: ID(1), alt: "a" }, { image: ID(2), alt: "b" }, { image: ID(3), alt: "c" }],
  scenes: [0, 1, 2].map((i) => ({ say: SAY, shot: i, camera: "still" as const, video: ID(4), audio: ID(5), ms: 4000 })) };

test("video native re-voice returns the stored voice label (narrator + native)", async () => {
  const deps = {
    speech: async () => Object.assign(mp3("HU"), { tts: "openrouter-elevenlabs", ttsVoice: "Csaba" }),
    foreignSpeech: async (_t: string, lang: typeof EN) => Object.assign(mp3("EN"), { tts: "openrouter-elevenlabs-native", ttsVoice: lang.nativeVoice!.name }),
    concat: async () => mp3("MX", 80),
    audioMs: () => 4200,
  } as unknown as ClipDeps;
  const texts = ["Miért mondod, hogy [en]I see her[/en], és nem másképp?", SAY, "Mondjuk így: [en]I see him[/en], ez a helyes alak."];
  const r = await revoiceVideoClipNative(videoClip, texts, CLIP_VOICE_CSABA, EN, deps, async () => ID(6), "openrouter-elevenlabs");
  assert.ok("clip" in r, JSON.stringify(r));
  assert.equal((r as { voice?: string | null }).voice, NATIVE_EN);
});

test("video native re-voice: a clip with only native narration keeps a native-only label (|en=…) that the idempotence check recognizes", async () => {
  const deps = {
    speech: async () => Object.assign(mp3("HU"), { tts: "openrouter-elevenlabs", ttsVoice: "Csaba" }),
    foreignSpeech: async (_t: string, lang: typeof EN) => Object.assign(mp3("EN"), { tts: "openrouter-elevenlabs-native", ttsVoice: lang.nativeVoice!.name }),
    concat: async () => mp3("MX", 80),
    audioMs: () => 4200,
  } as unknown as ClipDeps;
  const r = await revoiceVideoClipNative(videoClip, ["[en]I see her every single day.[/en]", "[en]I see him every single day.[/en]", "[en]We see it every single day.[/en]"], CLIP_VOICE_CSABA, EN, deps, async () => ID(6), "openrouter-elevenlabs");
  assert.ok("clip" in r, JSON.stringify(r));
  const voice = (r as { voice: string | null }).voice;
  assert.equal(voice, "|en=openrouter-elevenlabs-native/Jessica");
  assert.deepEqual(parseClipVoice(voice), { narrator: [], native: { en: "openrouter-elevenlabs-native/Jessica" } });
  assert.equal(lib.nativeRevoiceRow({ voice: null }, { clip: {}, model: "m", voice, only: "openrouter-elevenlabs", narrator: "Csaba" }).voice, voice);
  assert.equal(revoiceTodo([{ lessonId: "l", sectionIndex: 0, voice }], ["gemini/Aoede"]).todo.length, 0);
  assert.equal(formatClipVoice({ narrator: [] }), null);
  assert.equal(parseClipVoice("|"), null);
});

test("video native re-voice: the paid calls of a scene that fails later are still booked", async () => {
  let native = 0;
  const deps = {
    speech: async () => Object.assign(mp3("HU"), { tts: "openrouter-elevenlabs", ttsVoice: "Csaba", usd: 0.02 }),
    foreignSpeech: async () => { native++; throw new Error("native provider down"); },
    concat: async () => mp3("MX", 80),
    audioMs: () => 4200,
  } as unknown as ClipDeps;
  const r = await revoiceVideoClipNative(videoClip, ["Miért mondod, hogy [en]I see her[/en], és nem másképp?", SAY, SAY], CLIP_VOICE_CSABA, EN, deps, async () => ID(6), "openrouter-elevenlabs");
  assert.ok("problems" in r);
  assert.ok(native >= 1);
  assert.ok(r.stats.ttsUsd >= 0.02 - 1e-9, `ttsUsd=${r.stats.ttsUsd}`);
});

test("language re-voice upsert row: producer 'revoice' and a non-null voice (recorded label, else the pinned narrator)", () => {
  const nativeRevoiceRow = (lib as Record<string, unknown>).nativeRevoiceRow as (row: Record<string, unknown>, o: { clip: unknown; model: string; voice: string | null; only: string; narrator: string }) => Record<string, unknown>;
  assert.equal(typeof nativeRevoiceRow, "function");
  const row = { lessonId: "l", sectionIndex: 2, heading: "H", sourceHash: "h", status: "ready", clip: { old: 1 }, attempts: 1, voice: null };
  const a = nativeRevoiceRow(row, { clip: { new: 1 }, model: "code:x", voice: NATIVE_EN, only: "openrouter-elevenlabs", narrator: "Csaba" });
  assert.equal(a.producer, "revoice");
  assert.equal(a.voice, NATIVE_EN);
  assert.deepEqual(a.clip, { new: 1 });
  assert.equal(a.status, "ready");
  const b = nativeRevoiceRow(row, { clip: { new: 1 }, model: "code:x", voice: null, only: "openrouter-elevenlabs", narrator: "Vera" });
  assert.equal(b.voice, "openrouter-elevenlabs/Vera");
  // the stored rows are skipped by the Aoede batch
  assert.equal(revoiceTodo([{ lessonId: "l", sectionIndex: 2, voice: a.voice as string }, { lessonId: "l", sectionIndex: 3, voice: b.voice as string }], ["gemini/Aoede", ...OWNER_CHOSEN_VOICES]).todo.length, 0);
  const src = readFileSync(new URL("../scripts/kisfilm-nyelvi-ujrahang.mts", import.meta.url), "utf8");
  assert.match(src, /dbClipStore\.upsert\(nativeRevoiceRow\(/, "the script writes through the helper");
});

test("--repair-marks cost cap: stops before an item whose reserve would pass the cap", async () => {
  const runCapped = (lib as Record<string, unknown>).runCapped as <T>(items: readonly T[], cap: number, work: (item: T) => Promise<number>) => Promise<{ usd: number; done: number; stoppedBy?: string }>;
  assert.equal(typeof runCapped, "function");
  const costs = [0.01, 0.05, 0.01];
  const seen: number[] = [];
  const r = await runCapped(costs, 0.07, async (c) => { seen.push(c); return c; });
  assert.deepEqual(seen, [0.01, 0.05], "the third would reserve the worst seen (0.05): 0.06 + 0.05 > 0.07");
  assert.equal(r.done, 2);
  assert.match(r.stoppedBy ?? "", /költségplafon \(0\.07 USD\)/);
  const none = await runCapped(costs, 0, async (c) => c);
  assert.equal(none.done, 0, "cap 0 → no paid call");
  const all = await runCapped(costs, 1, async (c) => c);
  assert.equal(all.done, 3);
  assert.equal(all.stoppedBy, undefined);
});

test("audit.json backup before overwrite: audit.json.bak-<timestamp>, nothing when there is no file", () => {
  const backupAudit = (lib as Record<string, unknown>).backupAudit as (file: string, now?: Date) => string | null;
  assert.equal(typeof backupAudit, "function");
  const dir = mkdtempSync(path.join(tmpdir(), "nyelvi-bak-"));
  const file = path.join(dir, "audit.json");
  assert.equal(backupAudit(file), null);
  writeFileSync(file, "{\"x\":1}");
  const bak = backupAudit(file, new Date("2026-12-09T22:15:30.123Z"));
  assert.equal(bak, `${file}.bak-20261209T221530Z`);
  assert.ok(existsSync(bak!));
  assert.equal(readFileSync(bak!, "utf8"), "{\"x\":1}");
  assert.equal(readdirSync(dir).length, 2);
  const src = readFileSync(new URL("../scripts/kisfilm-nyelvi-audit.mts", import.meta.url), "utf8");
  assert.match(src, /backupAudit\(file\)/, "the audit script backs up before the first save");
  assert.match(src, /runCapped\(/, "the repair branch runs under the cap");
});
