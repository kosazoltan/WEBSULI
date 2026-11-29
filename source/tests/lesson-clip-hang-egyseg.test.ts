import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { CLIP_BAND_STYLE, clipBandFor } from "../shared/clip-style";
import { makeChapterClip, unifyVoice, type ClipDeps } from "../server/lesson-clips";

// KISFILM-HANG-EGYSEG (tulajdonosi döntés): egy kisfilmben egy narrátorhang. Ha egy jelenetnél a Gemini (Aoede) hibázik és a hang az
// OpenAI (nova) tartalékból jön, a fejezet MINDEN jelenete nova hangon készül újra. Befecskendezett hangfüggőségekkel, hálózat nélkül.

const lesson = lessonSchema.parse(fusionFixture());
const BAND = clipBandFor(lesson.classroom);
const STYLE = CLIP_BAND_STYLE[BAND];
const n = STYLE.narration.scenes[0];
const SAYS = Array.from({ length: n }, (_, i) => `Ez a(z) ${["első", "második", "harmadik", "negyedik", "ötödik"][i]} jelenet elmondható mondata.`);
const draft = JSON.stringify({ title: "Próba-kisfilm", scenes: SAYS.map((say, i) => ({ say, image: `A clear drawable situation ${"x".repeat(i + 1)}.`, motion: "Something moves smoothly in the picture.", alt: "A jelenet képe.", ...(i === 0 ? { overlay: { kind: "title", text: "A kisfilm címe" } } : {}) })) });
const input = () => ({ title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: lesson.sections[0].heading, source: clipSource(lesson, 0)!, animateIndexes: [] });

function voiceDeps(geminiFailsOn: Set<string>) {
  const calls: Array<{ text: string; only?: string; tts: string }> = [];
  const media = new Map<string, string>();
  let id = 0;
  const deps: ClipDeps = {
    chat: async () => draft,
    image: async (prompt) => ({ bytes: Buffer.from(prompt.slice(0, 20)), mime: "image/jpeg" }),
    check: async () => ({ ok: true, note: "ok", text: false, unsafe: false, matches: true }),
    still: async (image) => image.bytes,
    audioMs: () => 6400,
    ttsOrder: ["gemini", "openai"],
    // A Gemini a megjelölt mondatnál hibázik → a lánc a nova tartalékot adja; `only` csak a megadott szolgáltatót engedi.
    speech: async (text, _voice, opts) => {
      const tts = opts?.only ?? ([...geminiFailsOn].some((s) => text.startsWith(s.slice(0, 12))) ? "openai" : "gemini");
      calls.push({ text, only: opts?.only, tts });
      return Object.assign(Buffer.from(`${tts}:${text}`), { tts });
    },
  };
  const put = async (_kind: string, _mime: string, bytes: Buffer) => { const key = String(++id).padStart(32, "0"); media.set(key, bytes.toString()); return key; };
  return { deps, calls, media, put };
}

test("egy jelenet Gemini-hibája → a fejezet minden jelenete nova (openai) hangon készül újra", async () => {
  const { deps, calls, media, put } = voiceDeps(new Set([SAYS[1]]));
  const result = await makeChapterClip(input(), BAND, deps, put);
  assert.ok("clip" in result, JSON.stringify(result));
  const voices = result.clip.scenes.map((s) => media.get(s.audio!)!.split(":")[0]);
  assert.deepEqual(voices, Array(n).fill("openai"), "egy kisfilm = egy narrátorhang");
  assert.equal(calls.filter((c) => c.only === "openai").length, n - 1, "a Gemini-hangú jelenetek újra elkészülnek, csak a nova szólhat");
  assert.ok(result.clip.scenes.every((s) => s.ms === 6400));
});

test("minden Gemini-hang rendben → minden jelenet Aoede (gemini), nincs újrahangosítás", async () => {
  const { deps, calls, media, put } = voiceDeps(new Set());
  const result = await makeChapterClip(input(), BAND, deps, put);
  assert.ok("clip" in result, JSON.stringify(result));
  assert.deepEqual(result.clip.scenes.map((s) => media.get(s.audio!)!.split(":")[0]), Array(n).fill("gemini"));
  assert.equal(calls.length, n);
  assert.ok(calls.every((c) => c.only === undefined));
});

test("unifyVoice: ha az egységesítés egy jelenetnél nem sikerül, a régi hang marad (a kisfilm nem bukik)", async () => {
  const scenes = [{ say: "Első mondat itt.", audio: "a", tts: "gemini" }, { say: "Második mondat itt.", audio: "b", tts: "openai" }];
  const stats = { speeches: 0, audioRetries: 0 };
  const target = await unifyVoice(scenes, STYLE.voice, { audioMs: () => 0, ttsOrder: ["gemini", "openai"], speech: async () => { throw new Error("HTTP 500"); } }, async () => "x", stats);
  assert.equal(target, "openai");
  assert.deepEqual(scenes.map((s) => s.audio), ["a", "b"]);
  assert.equal(await unifyVoice([{ say: "x", tts: "gemini" }], STYLE.voice, { audioMs: () => 0 }, async () => "x", stats), null, "egyféle hang: nincs teendő");
});
