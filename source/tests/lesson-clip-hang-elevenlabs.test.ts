import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_PLAY, FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_PLAY, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { CLIP_VOICE_BENCE, CLIP_VOICE_CSABA, CLIP_VOICE_LILLA, CLIP_VOICE_VERA, clipBandFor, clipVoiceFor, elevenAltNarrator, elevenNarrator, maiNarrator } from "../shared/clip-style";
import { clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import { OPENROUTER_TTS_MODEL, OPENROUTER_TTS_URL, OPENROUTER_TTS_USD_PER_MCHAR, openRouterTtsBody } from "../server/lesson-clips-tts";
import { unifyVoice, type ClipDeps } from "../server/lesson-clips";
import { codeClipCostUsd, makeChapterCodeClip } from "../server/lesson-clips-code";
import { mediaId } from "../server/lesson-clip-media";

// Spec: docs/specs/2026-12-02-kisfilm-hang-elevenlabs.md (KISFILM-HANG-TERMESZETES) — owner decision 2026-12-02: ElevenLabs
// Eleven v4 Turbo via OpenRouter, upper grades (5–12) Csaba, lower grades (1–4) Vera, each other's fallback. No network.

type Call = { url: string; init?: RequestInit; body: Record<string, unknown> | null };
async function withFetch<T>(reply: (call: Call) => Response, run: (calls: Call[]) => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    let body: Record<string, unknown> | null = null;
    if (typeof init?.body === "string") { try { body = JSON.parse(init.body); } catch { body = null; } }
    const call = { url, init, body };
    calls.push(call);
    return reply(call);
  }) as typeof fetch;
  try { return await run(calls); } finally { globalThis.fetch = realFetch; }
}
function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const tagOf = (bytes: Buffer) => bytes.toString("latin1", 8, 40).split("\0")[0];
const keys = (extra: Partial<ClipKeys> = {}): ClipKeys => ({ openRouter: "or-key", openAi: "ok", ...extra });
const isOrSpeech = (c: Call) => c.url === OPENROUTER_TTS_URL;

test("a mesélő a tantárgyból: humán → Lilla, reál → Bence; be nem sorolható tárgynál alsóban Lilla, különben Bence", () => {
  assert.equal(CLIP_VOICE_VERA.id, "xjlfQQ3ynqiEyRpArrT8");
  assert.equal(CLIP_VOICE_CSABA.id, "TCjj4QxGBFJeq0ODYm1f");
  for (const s of ["Magyar nyelv és irodalom", "Magyar nyelvtan", "Történelem", "Angol nyelv", "Német", "Etika", "Ének-zene", "Vizuális kultúra", "Rajz", "tarsadalmi-ismeretek", "Hon- és népismeret", "Művészettörténet"])
    for (const g of [2, 6, 11]) assert.equal(clipVoiceFor(s, g).name, "Lilla", `${s} ${g}`);
  for (const s of ["Matematika", "Fizika", "Kémia", "Biológia", "Földrajz", "Magyarország földrajza", "Természetismeret", "környezetismeret", "Digitális kultúra", "Informatika", "Programozási nyelvek", "Technika és tervezés"])
    for (const g of [2, 6, 11]) assert.equal(clipVoiceFor(s, g).name, "Bence", `${s} ${g}`);
  for (const [g, name] of [[1, "Lilla"], [4, "Lilla"], [5, "Bence"], [12, "Bence"], [0, "Bence"], [Number.NaN, "Bence"]] as const) assert.equal(clipVoiceFor("Osztályfőnöki", g).name, name, String(g));
  // A tartalék azonos nemű; a végső tartalék a másik ElevenLabs-mesélő.
  for (const [v, chain] of [[CLIP_VOICE_BENCE, ["Bence", "Csaba", "Vera"]], [CLIP_VOICE_LILLA, ["Lilla", "Vera", "Csaba"]], [CLIP_VOICE_CSABA, ["Bence", "Csaba", "Vera"]], [CLIP_VOICE_VERA, ["Lilla", "Vera", "Csaba"]]] as const)
    assert.deepEqual([maiNarrator(v).name, elevenNarrator(v).name, elevenAltNarrator(v).name], [...chain]);
});

test("request body: the proven OpenRouter call (eleven-v4-turbo, our voice id, mp3)", () => {
  assert.equal(OPENROUTER_TTS_URL, "https://openrouter.ai/api/v1/audio/speech");
  assert.equal(OPENROUTER_TTS_MODEL, "elevenlabs/eleven-v4-turbo");
  assert.deepEqual(JSON.parse(openRouterTtsBody("Szia!", CLIP_VOICE_CSABA.id)), { model: "elevenlabs/eleven-v4-turbo", input: "Szia!", voice: "TCjj4QxGBFJeq0ODYm1f", response_format: "mp3" });
  assert.equal(OPENROUTER_TTS_USD_PER_MCHAR, 40);
});

test("az első kérés a Microsoft-mesélőé (Bearer kulcs, átirányítás nélkül); az eredmény a szolgáltatót és a karakterdíjat hordozza", async () => {
  await withFetch(() => new Response(mp3("BENCE"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    assert.deepEqual(deps.ttsOrder, ["openrouter-mai", "openrouter-elevenlabs", "openrouter-elevenlabs-alt"]);
    const text = "A HCl protont ad a víznek.";
    const out = await deps.speech!(text, CLIP_VOICE_BENCE) as Buffer & { tts?: string; usd?: number };
    assert.deepEqual([tagOf(out), out.tts, calls.length], ["BENCE", "openrouter-mai", 1]);
    assert.ok(isOrSpeech(calls[0]));
    assert.deepEqual([calls[0].body?.voice, calls[0].body?.model], ["hu-HU-Bence:MAI-Voice-2.1", "microsoft/mai-voice-2.1"]);
    assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer or-key");
    assert.equal(calls[0].init?.redirect, "error");
    assert.ok(Math.abs((out.usd ?? 0) - text.length * 22 / 1e6) < 1e-12, String(out.usd));
  });
});

test("fallback chain: Bence fails → Csaba → Vera, Lilla fails → Vera; every voice fails → NO voice (never Gemini / OpenAI, owner 12-12)", async () => {
  const fallsTo = async (down: string[], from: typeof CLIP_VOICE_BENCE, id: string, tts: string) => withFetch((c) => down.includes(String(c.body?.voice)) ? new Response("x", { status: 500 }) : new Response(mp3("OK"), { status: 200 }), async (calls) => {
    const out = await clipProviders(keys(), {}, { retryWaitMs: 0 }).speech!("Szia!", from) as Buffer & { tts?: string };
    assert.deepEqual([calls.at(-1)!.body?.voice, out.tts], [id, tts]);
  });
  await fallsTo([CLIP_VOICE_BENCE.id], CLIP_VOICE_BENCE, CLIP_VOICE_CSABA.id, "openrouter-elevenlabs");
  await fallsTo([CLIP_VOICE_BENCE.id, CLIP_VOICE_CSABA.id], CLIP_VOICE_BENCE, CLIP_VOICE_VERA.id, "openrouter-elevenlabs-alt");
  await fallsTo([CLIP_VOICE_LILLA.id], CLIP_VOICE_LILLA, CLIP_VOICE_VERA.id, "openrouter-elevenlabs");
  // every OpenRouter voice fails → the chapter gets no voice (it waits and is retried later); Gemini / OpenAI are never called
  await withFetch(() => new Response("x", { status: 400 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    await assert.rejects(deps.speech!("Szia!", CLIP_VOICE_BENCE));
    assert.ok(calls.length === 3 && calls.every(isOrSpeech), "no accented provider call");
  });
});

test("HTTP 402 from OpenRouter is the loud billing alert (KISFILM-HANG-402): billingAbort stops the run", async () => {
  await withFetch(() => new Response("{}", { status: 402 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0, billingAbort: true });
    await assert.rejects(deps.speech!("Szia!", CLIP_VOICE_CSABA), /402/);
    assert.equal(calls.length, 1);
  });
});

test("at most 2 OpenRouter voice requests run at the same time", async () => {
  let running = 0, peak = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 15)); running--; return new Response(mp3("X"), { status: 200 }); }) as typeof fetch;
  try {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    await Promise.all(Array.from({ length: 6 }, (_, i) => deps.speech!(`Mondat ${i}.`, CLIP_VOICE_CSABA)));
  } finally { globalThis.fetch = realFetch; }
  assert.equal(peak, 2);
});

test("voice unity (KISFILM-HANG-EGYSEG): a film with Csaba and Vera scenes is re-voiced wholly on the later one in the chain", async () => {
  const scenes = [{ say: "Egy.", tts: "openrouter-elevenlabs", audio: "a" }, { say: "Kettő.", tts: "openrouter-elevenlabs-alt", audio: "b" }];
  const asked: Array<string | undefined> = [];
  const deps: Pick<ClipDeps, "speech" | "hear" | "audioMs" | "ttsOrder" | "tempo"> = {
    ttsOrder: ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "elevenlabs"],
    speech: async (_t, _v, opts) => { asked.push(opts?.only); return Object.assign(mp3("ALT"), { tts: opts?.only }); },
    audioMs: () => 3000,
  };
  const stats = { speeches: 0, audioRetries: 0 };
  const target = await unifyVoice(scenes, CLIP_VOICE_CSABA, deps, async (_k, _m, b) => mediaId(b), stats);
  assert.equal(target, "openrouter-elevenlabs-alt");
  assert.deepEqual(asked, ["openrouter-elevenlabs-alt"]);
  assert.ok(scenes.every((s) => s.tts === "openrouter-elevenlabs-alt"));
});

function lessonFor(classroom: number) {
  const l = fusionFixture();
  l.classroom = classroom;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  const play = classroom <= 4;
  l.sections[0] = { ...l.sections[0], heading: play ? "Írásbeli összeadás" : "Törtek bővítése", blocks: [{ ...explain, text: play ? FIXTURE_SOURCE_PLAY : FIXTURE_SOURCE_STUDIO } as typeof explain] };
  l.sections.splice(1, l.sections.length - 1);
  return lessonSchema.parse(l);
}

test("code clip: the voice comes from the SUBJECT (maths → Bence, history → Lilla), cost by characters", async () => {
  for (const [grade, name, subject] of [[5, "Bence", "Matematika"], [3, "Bence", "Matematika"], [7, "Lilla", "Történelem"]] as const) {
    const l = lessonFor(grade);
    const voices: string[] = [];
    const texts: string[] = [];
    const deps: ClipDeps = {
      chat: async () => JSON.stringify(grade <= 4 ? FIXTURE_DRAFT_PLAY : FIXTURE_DRAFT_STUDIO),
      image: async () => { throw new Error("no image"); }, check: async () => { throw new Error("no check"); }, still: async () => { throw new Error("no still"); },
      speech: async (text, voice) => { voices.push(voice.name); texts.push(text); return Object.assign(mp3("EL"), { tts: "openrouter-elevenlabs", usd: text.length * 40 / 1e6 }); },
      hear: async () => "",
      audioMs: () => 6200,
    };
    const r = await makeChapterCodeClip({ title: l.title, subject, classroom: grade, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(grade), { ...deps, hear: undefined }, async (_k, _m, b) => mediaId(b));
    assert.ok("clip" in r, JSON.stringify("problems" in r ? r.problems : null));
    assert.ok(voices.length > 0 && voices.every((v) => v === name), `${grade}: ${voices.join(",")}`);
    if ("clip" in r) {
      const chars = texts.reduce((s, t) => s + t.length, 0);
      assert.ok(Math.abs((r.stats.ttsUsd ?? -1) - chars * 40 / 1e6) < 1e-9, `ttsUsd ${r.stats.ttsUsd} vs ${chars}`);
      const withoutTts = codeClipCostUsd({ ...r.stats, ttsUsd: undefined });
      const withTts = codeClipCostUsd(r.stats);
      // KISFILM-ELEVENLABS-KOLTSEG (main #855): the metered fee comes ON TOP of the flat per-call estimate (upper bound for the cap).
      assert.ok(Math.abs((withTts - withoutTts) - chars * 40 / 1e6) < 2e-4, `${withTts} ${withoutTts}`);
    }
  }
});
