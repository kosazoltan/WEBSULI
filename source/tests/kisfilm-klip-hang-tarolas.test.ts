import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { CLIP_BAND_STYLE, clipBandFor } from "../shared/clip-style";
import { clipVoiceSatisfies, formatClipVoice, OWNER_CHOSEN_VOICES, parseClipVoice } from "../shared/clip-voice";
import { eligibleSections, makeAndStoreCodeClip, makeChapterClip, type ClipDeps, type ClipProducer, type ClipRow } from "../server/lesson-clips";
import { makeChapterCodeClip } from "../server/lesson-clips-code";
import { clipProviders } from "../server/lesson-clips-providers";
import { revoiceTodo } from "../server/lesson-clips-voice";
import { mediaId } from "../server/lesson-clip-media";
import { decideBackfill, parseVoiceLog, summarizeBackfill } from "../scripts/kisfilm-klip-hang-lib";

// KISFILM-KLIP-HANG-TAROLAS (docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md): every finished clip row stores which provider/voice
// narrated it, so the re-voicers skip clips that already have the target voice (owner rule: finished clips stay as they are).

type Spoken = Buffer & { tts?: string; ttsVoice?: string };
const NAMES: Record<string, string> = { gemini: "Aoede", openai: "nova", elevenlabs: "Vera" };

test("clip voice label: format, parse, target check (single voice, mixed, native segments, unknown)", () => {
  assert.equal(formatClipVoice({ narrator: ["gemini/Aoede"] }), "gemini/Aoede");
  assert.equal(formatClipVoice({ narrator: ["gemini/Aoede", "openai/nova"] }), "gemini/Aoede+openai/nova");
  assert.equal(formatClipVoice({ narrator: ["elevenlabs/Vera"], native: { en: "elevenlabs/Rachel" } }), "elevenlabs/Vera|en=elevenlabs/Rachel");
  assert.equal(formatClipVoice({ narrator: [] }), null);
  assert.deepEqual(parseClipVoice("elevenlabs/Vera|en=elevenlabs/Rachel"), { narrator: ["elevenlabs/Vera"], native: { en: "elevenlabs/Rachel" } });
  assert.equal(parseClipVoice(null), null);
  assert.equal(parseClipVoice("nem hang"), null);
  assert.equal(clipVoiceSatisfies("gemini/Aoede", "gemini/Aoede"), true);
  assert.equal(clipVoiceSatisfies("gemini/aoede", "gemini/Aoede"), true, "voice names compare case-insensitively");
  assert.equal(clipVoiceSatisfies("openai/nova", "gemini/Aoede"), false);
  assert.equal(clipVoiceSatisfies("gemini/Aoede+openai/nova", "gemini/Aoede"), false, "a mixed narration is not the target");
  assert.equal(clipVoiceSatisfies(null, "gemini/Aoede"), false, "unknown voice = re-voice (today's behaviour)");
  assert.equal(clipVoiceSatisfies("elevenlabs/Vera|en=elevenlabs/Rachel", { narrator: "elevenlabs/Vera", native: { en: "elevenlabs/Rachel" } }), true);
  assert.equal(clipVoiceSatisfies("elevenlabs/Vera", { narrator: "elevenlabs/Vera", native: { en: "elevenlabs/Rachel" } }), false, "the native voice is missing");
});

// KISFILM-AKCENTUS-HANGCSERE (12-12): Gemini / OpenAI only by an explicit primary — this provider-mechanics test pins it.
const keys = { openRouter: "or", gemini: "gk", openAi: "ok", tts: { primary: "gemini", geminiVoice: "Aoede", openAiVoice: "nova" } };
function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

test("provider chain: the returned audio names the provider AND the voice (gemini/Aoede; fallback openai/nova)", async () => {
  const VOICE = CLIP_BAND_STYLE[Object.keys(CLIP_BAND_STYLE)[0] as keyof typeof CLIP_BAND_STYLE].voice;
  const realFetch = globalThis.fetch;
  let geminiDown = false;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("generativelanguage")) {
      if (geminiDown) return new Response("{}", { status: 503 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.alloc(4800, 1).toString("base64") } }] } }] }), { status: 200 });
    }
    return new Response(mp3("NOVA"), { status: 200 });
  }) as typeof fetch;
  try {
    const deps = clipProviders(keys, {}, { toMp3: async () => mp3("GEMINI"), retryWaitMs: 0 });
    const a = await deps.speech!("Szia!", VOICE) as Spoken;
    assert.equal(a.tts, "gemini");
    assert.equal(a.ttsVoice, "Aoede");
    geminiDown = true;
    const b = await deps.speech!("Szia!", VOICE) as Spoken;
    assert.equal(b.tts, "openai");
    assert.equal(b.ttsVoice, "nova");
  } finally { globalThis.fetch = realFetch; }
});

function lesson6() {
  const l = fusionFixture();
  l.classroom = 6;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  l.sections[0] = { ...l.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  l.sections.splice(1, l.sections.length - 1);
  return lessonSchema.parse(l);
}

/** Voice stub: `fallbackOn` texts come from the fallback (openai) unless `only` pins a provider; `named: false` = legacy bytes. */
function codeDeps(opts: { fallbackOn?: string; named?: boolean; speech?: boolean } = {}): ClipDeps {
  return {
    chat: async () => JSON.stringify(FIXTURE_DRAFT_STUDIO),
    image: async () => { throw new Error("no image"); },
    check: async () => { throw new Error("no check"); },
    still: async () => { throw new Error("no still"); },
    ttsOrder: ["gemini", "openai"],
    ...(opts.speech === false ? {} : {
      speech: async (text: string, _voice: unknown, o?: { only?: string }) => {
        const tts = o?.only ?? (opts.fallbackOn && text === opts.fallbackOn ? "openai" : "gemini");
        return Object.assign(Buffer.from(`${tts}:${text}`), opts.named === false ? { tts } : { tts, ttsVoice: NAMES[tts] });
      },
    }),
    hear: async (audio: Buffer) => audio.toString().replace(/^[a-z]+:/, ""),
    audioMs: () => 6200,
  } as ClipDeps;
}
const put = async (_k: string, _m: string, bytes: Buffer) => mediaId(bytes);
const codeInput = () => {
  const l = lesson6();
  return { title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "lecke-1", sectionIndex: 0 };
};

test("code clip: the chapter result carries the narrating voice (one voice; unified fallback; no voice provider / legacy bytes = null)", async () => {
  const one = await makeChapterCodeClip(codeInput(), clipBandFor(6), codeDeps(), put);
  assert.ok("clip" in one, JSON.stringify((one as { problems?: unknown }).problems));
  assert.equal(one.voice, "gemini/Aoede");
  const mixed = await makeChapterCodeClip(codeInput(), clipBandFor(6), codeDeps({ fallbackOn: FIXTURE_DRAFT_STUDIO.steps[1].say }), put);
  assert.ok("clip" in mixed);
  assert.equal(mixed.voice, "openai/nova", "after unifyVoice the whole clip is on the fallback voice");
  const legacy = await makeChapterCodeClip(codeInput(), clipBandFor(6), codeDeps({ named: false }), put);
  assert.ok("clip" in legacy);
  assert.equal(legacy.voice, null, "a provider without a voice name gives no guess");
  const silent = await makeChapterCodeClip(codeInput(), clipBandFor(6), codeDeps({ speech: false }), put);
  assert.ok("clip" in silent);
  assert.equal(silent.voice, null);
});

test("video clip: the chapter result carries the narrating voice", async () => {
  const lesson = lessonSchema.parse(fusionFixture());
  const band = clipBandFor(lesson.classroom);
  const n = CLIP_BAND_STYLE[band].narration.scenes[0];
  const says = Array.from({ length: n }, (_, i) => `Ez a(z) ${["első", "második", "harmadik", "negyedik", "ötödik"][i]} jelenet elmondható mondata.`);
  const draft = JSON.stringify({ title: "Próba-kisfilm", scenes: says.map((say, i) => ({ say, image: `A clear drawable situation ${"x".repeat(i + 1)}.`, motion: "Something moves smoothly in the picture.", alt: "A jelenet képe.", ...(i === 0 ? { overlay: { kind: "title", text: "A kisfilm címe" } } : {}) })) });
  let id = 0;
  const deps: ClipDeps = {
    chat: async () => draft,
    image: async (prompt) => ({ bytes: Buffer.from(prompt.slice(0, 20)), mime: "image/jpeg" }),
    check: async () => ({ ok: true, note: "ok", text: false, unsafe: false, matches: true }),
    still: async (image) => image.bytes,
    audioMs: () => 6400,
    ttsOrder: ["gemini", "openai"],
    speech: async (text) => Object.assign(Buffer.from(`gemini:${text}`), { tts: "gemini", ttsVoice: "Aoede" }),
  };
  const result = await makeChapterClip({ title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, heading: lesson.sections[0].heading, source: clipSource(lesson, 0)!, animateIndexes: [] }, band, deps,
    async () => String(++id).padStart(32, "0"));
  assert.ok("clip" in result, JSON.stringify(result));
  assert.equal(result.voice, "gemini/Aoede");
});

test("makeAndStoreCodeClip: the ready row stores the voice, a failed row stores none; the outcome names it for the ledger", async () => {
  const lesson = lesson6();
  const section = eligibleSections(lesson)[0];
  const rows: Array<ClipRow & { model: string; producer: ClipProducer }> = [];
  const store = { upsert: async (row: ClipRow & { model: string; producer: ClipProducer }) => { rows.push(row); }, putMedia: async (_k: string, _m: string, bytes: Buffer) => mediaId(bytes) };
  const ok = await makeAndStoreCodeClip(store, codeDeps(), { lessonId: "lecke-1", lesson, section, attempts: 1, band: clipBandFor(6), producer: "backfill" });
  assert.equal(ok.status, "ready");
  // The first write is the durable attempt claim (before the paid calls); the results follow it.
  assert.deepEqual([rows[0].status, (rows[0].clip as { claimed?: boolean }).claimed, rows[0].attempts], ["failed", true, 1]);
  rows.shift();
  assert.equal(rows[0].voice, "gemini/Aoede");
  // Merged with #837 (KISFILM-NAPI-KERET-EHEZES): the same row also keeps its producer for the daily cap.
  assert.equal(rows[0].producer, "backfill");
  assert.equal(ok.voice, "gemini/Aoede");
  const bad = await makeAndStoreCodeClip(store, { ...codeDeps(), chat: async () => "nem json" }, { lessonId: "lecke-1", lesson, section, attempts: 2, band: clipBandFor(6), producer: "backfill" });
  assert.equal(bad.status, "failed");
  assert.equal((rows[1].clip as { claimed?: boolean }).claimed, true);
  assert.equal(rows[2].producer, "backfill");
  assert.equal(rows[2].voice ?? null, null);
});

test("makeAndStoreCodeClip: the attempt is claimed durably BEFORE the provider call (a crash cannot re-bill it)", async () => {
  const lesson = lesson6();
  const section = eligibleSections(lesson)[0];
  const rows: Array<ClipRow & { model: string; producer: ClipProducer }> = [];
  const store = { upsert: async (row: ClipRow & { model: string; producer: ClipProducer }) => { rows.push(row); }, putMedia: async (_k: string, _m: string, bytes: Buffer) => mediaId(bytes) };
  await assert.rejects(makeAndStoreCodeClip(store, { ...codeDeps(), chat: async () => { throw new Error("process died"); } }, { lessonId: "lecke-1", lesson, section, attempts: 3, band: clipBandFor(6), producer: "backfill" }), /process died/);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].attempts, 3);
  assert.equal(rows[0].status, "failed");
});

test("Aoede re-voicer: clips already on the target voice are skipped and counted; unknown / other / mixed are re-voiced", () => {
  const rows = [
    { lessonId: "a", sectionIndex: 0, voice: "gemini/Aoede" },
    { lessonId: "a", sectionIndex: 1, voice: "openai/nova" },
    { lessonId: "b", sectionIndex: 0, voice: null },
    { lessonId: "b", sectionIndex: 1, voice: "gemini/Aoede+openai/nova" },
    { lessonId: "c", sectionIndex: 2, voice: "elevenlabs/Vera" },
    { lessonId: "d", sectionIndex: 0, voice: "elevenlabs/Csaba" },
  ];
  const r = revoiceTodo(rows, "gemini/Aoede", ["c:2"]);
  assert.deepEqual(r.todo, [{ id: "a", idx: 1 }, { id: "b", idx: 0 }, { id: "b", idx: 1 }, { id: "d", idx: 0 }]);
  assert.equal(r.skipped, 1);
  // Owner decision 12-02 / 12-05: the ElevenLabs narrators are kept too — the Aoede batch never replaces them.
  const kept = revoiceTodo(rows, ["gemini/Aoede", ...OWNER_CHOSEN_VOICES]);
  assert.deepEqual(kept.todo, [{ id: "a", idx: 1 }, { id: "b", idx: 0 }, { id: "b", idx: 1 }]);
  assert.equal(kept.skipped, 3);
  const src = readFileSync(new URL("../scripts/kisfilm-ujrahang.mts", import.meta.url), "utf8");
  assert.match(src, /revoiceTodo\(/, "the script filters through the shared helper");
  // KISFILM-AKCENTUS-HANGCSERE (12-12): the batch now makes the ElevenLabs narrator; it keeps the owner-chosen narrators and picks
  // only the accented stored voices (an unlabeled clip is never re-voiced by it).
  assert.match(src, /\[\.\.\.OWNER_CHOSEN_VOICES\]/, "the batch keeps the owner-chosen ElevenLabs narrators");
  assert.match(src, /\.filter\(\(r\) => isAccentedHungarianClip\(r\.voice, r\.native\)\)/);
  assert.match(src, /row\.voice = result\.voice;/, "the re-voiced row stores its new voice");
});

test("storage: migration 0052 adds the nullable voice column; the DB store writes and reads it", () => {
  const mig = new URL("../migrations/0052_lesson_clip_voice.sql", import.meta.url);
  assert.ok(existsSync(mig));
  assert.match(readFileSync(mig, "utf8"), /ALTER TABLE lesson_clips ADD COLUMN IF NOT EXISTS voice varchar\(160\)/);
  const db = readFileSync(new URL("../server/lesson-clips-db.ts", import.meta.url), "utf8");
  assert.match(db, /voice = EXCLUDED\.voice/);
  assert.match(db, /SELECT lesson_id, section_index, heading, source_hash, status, clip, attempts, voice/);
  assert.match(readFileSync(new URL("../shared/schema.ts", import.meta.url), "utf8"), /voice: varchar\("voice", \{ length: 160 \}\)/);
});

const LOG = [
  "[2026-12-05T12:54:52.662Z] [INFO] [lesson-clips] hang: elevenlabs/Csaba (6713 ms hang, 449 ms kérés, 103 karakter)",
  "[2026-12-05T12:54:52.669Z] [INFO] [lesson-clips] hang: elevenlabs/Csaba (6060 ms hang, 457 ms kérés, 112 karakter)",
  "[2026-12-05T12:55:12.670Z] [INFO] [lesson-clips] kódos kész: d11855be-c27d-4f83-9f9e-ba0bcf7a9856 / 7. fejezet — változat cinema-tintaocean, 10 lépés",
  "[potlas] d11855be-c27d-4f83-9f9e-ba0bcf7a9856 / 7. fejezet: ready cinema-tintaocean ≈0.1328 USD",
  "[2026-12-05T12:56:01.000Z] [INFO] [lesson-clips] hang: gemini/Aoede (6713 ms hang, 449 ms kérés, 103 karakter)",
  "[2026-12-05T12:56:02.000Z] [INFO] [lesson-clips] hang: openai/nova (6060 ms hang, 457 ms kérés, 112 karakter)",
  "[2026-12-05T12:56:02.100Z] [WARN] [lesson-clips] vegyes hang a fejezetben (gemini, openai) — az egész kisfilm openai hangon készül",
  "[2026-12-05T12:56:03.000Z] [INFO] [lesson-clips] hang: openai/nova (6060 ms hang, 457 ms kérés, 112 karakter)",
  "[2026-12-05T12:56:05.092Z] [INFO] [lesson-clips] kódos kész: 3ab57e9c-3a25-42ae-86e8-3ced7c180bc0 / 4. fejezet — változat studio-tervezoasztal",
  "[2026-12-05T12:57:00.000Z] [INFO] [lesson-clips] hang: gemini/Aoede (1 ms hang, 1 ms kérés, 1 karakter)",
  "[2026-12-05T12:57:00.500Z] [INFO] [lesson-clips] hang: openai/nova (1 ms hang, 1 ms kérés, 1 karakter)",
  "[2026-12-05T12:57:01.000Z] [WARN] [lesson-clips] vegyes hang a fejezetben (gemini, openai) — az egész kisfilm openai hangon készül",
  "[2026-12-05T12:57:01.500Z] [WARN] [lesson-clips] a hang egységesítése nem sikerült, a jelenet a régi hangon marad: x",
  "[2026-12-05T12:57:23.327Z] [INFO] [lesson-clips] kódos kész: 4db2df2f-9505-4524-8bb6-5cfb11c748bd / 8. fejezet — változat x",
  "[2026-12-05T12:58:00.000Z] [INFO] [lesson-clips] hang: gemini/Aoede (1 ms hang, 1 ms kérés, 1 karakter)",
  "[2026-12-05T12:58:18.589Z] [WARN] [lesson-clips] kódos nem készült el (6e571019-a6d1-4aae-8137-6df4df274ae7 / 2. fejezet, 2. kör, ≈0.1138 USD): steps",
  "[2026-12-05T12:59:00.000Z] [INFO] [lesson-clips] hang: gemini/Aoede (1 ms hang, 1 ms kérés, 1 karakter)",
  "[ujrahang] 959cab35-60cd-4191-90d8-060f22a1833e / 5. fejezet: kész 41.2 mp ≈0.03 USD (össz. 0.030)",
].join("\n");

test("backfill log parser: per chapter the voice lines up to its closing line (serial runs), unify target honoured", () => {
  const events = parseVoiceLog(LOG, "run.log");
  assert.deepEqual(events.map((e) => [e.lessonId, e.sectionIndex, e.status, e.voice]), [
    ["d11855be-c27d-4f83-9f9e-ba0bcf7a9856", 6, "ready", "elevenlabs/Csaba"],
    ["3ab57e9c-3a25-42ae-86e8-3ced7c180bc0", 3, "ready", "openai/nova"],
    ["4db2df2f-9505-4524-8bb6-5cfb11c748bd", 7, "ready", null],
    ["6e571019-a6d1-4aae-8137-6df4df274ae7", 1, "failed", null],
    ["959cab35-60cd-4191-90d8-060f22a1833e", 4, "ready", "gemini/Aoede"],
  ]);
  assert.equal(events[0].at, Date.parse("2026-12-05T12:55:12.670Z"));
  assert.equal(events[4].at, Date.parse("2026-12-05T12:59:00.000Z"), "an untimed closing line takes the last timestamp seen");
});

test("backfill decision: only an exact, single, timely, unambiguous log event fills the voice; everything else stays NULL", () => {
  const events = parseVoiceLog(LOG, "run.log");
  const at = (s: string) => Date.parse(s);
  const decisions = decideBackfill([
    { lessonId: "d11855be-c27d-4f83-9f9e-ba0bcf7a9856", sectionIndex: 6, updatedAt: at("2026-12-05T12:55:12.600Z"), voice: null },
    { lessonId: "3ab57e9c-3a25-42ae-86e8-3ced7c180bc0", sectionIndex: 3, updatedAt: at("2026-12-05T12:56:05.000Z"), voice: null },
    { lessonId: "4db2df2f-9505-4524-8bb6-5cfb11c748bd", sectionIndex: 7, updatedAt: at("2026-12-05T12:57:23.300Z"), voice: null },
    { lessonId: "d11855be-c27d-4f83-9f9e-ba0bcf7a9856", sectionIndex: 6, updatedAt: at("2026-12-05T15:00:00.000Z"), voice: null },
    { lessonId: "ffffffff-0000-0000-0000-000000000000", sectionIndex: 0, updatedAt: at("2026-12-05T12:00:00.000Z"), voice: null },
    { lessonId: "959cab35-60cd-4191-90d8-060f22a1833e", sectionIndex: 4, updatedAt: at("2026-12-05T12:59:00.000Z"), voice: "gemini/Aoede" },
  ], [...events, ...parseVoiceLog(LOG, "tee-copy.log")]);
  assert.deepEqual(decisions.map((d) => [d.voice, d.reason]), [
    ["elevenlabs/Csaba", "egyertelmu"],
    ["openai/nova", "egyertelmu"],
    [null, "vegyes-hang"],
    [null, "nincs-naplo"],
    [null, "nincs-naplo"],
    [null, "mar-kitoltve"],
  ]);
  const sum = summarizeBackfill(decisions);
  assert.equal(sum.total, 6);
  assert.deepEqual(sum.byVoice, { "elevenlabs/Csaba": 1, "openai/nova": 1 });
  assert.equal(sum.byReason["nincs-naplo"], 2);
});
