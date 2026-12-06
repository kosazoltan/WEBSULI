import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_PLAY, FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_PLAY, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { lessonSchema } from "../shared/lesson-schema";
import { clipSource } from "../shared/lesson-clip";
import { CLIP_VOICE_CSABA, CLIP_VOICE_VERA, clipAltVoice, clipBandFor, clipVoiceForClassroom } from "../shared/clip-style";
import { clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import { OPENROUTER_TTS_MODEL, OPENROUTER_TTS_URL, OPENROUTER_TTS_USD_PER_MCHAR, clipTtsOrder, openRouterTtsBody } from "../server/lesson-clips-tts";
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
const EL = { primary: "openrouter-elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova" };
const keys = (extra: Partial<ClipKeys> = {}): ClipKeys => ({ openRouter: "or-key", gemini: "gk", openAi: "ok", tts: EL, ...extra });
const isOrSpeech = (c: Call) => c.url === OPENROUTER_TTS_URL;

test("voice by grade: 1–4 Vera, 5–12 Csaba, unknown / 0 / non-integer Csaba; the alternative is the other one", () => {
  assert.equal(CLIP_VOICE_VERA.id, "xjlfQQ3ynqiEyRpArrT8");
  assert.equal(CLIP_VOICE_CSABA.id, "TCjj4QxGBFJeq0ODYm1f");
  for (const g of [1, 2, 3, 4]) assert.equal(clipVoiceForClassroom(g).name, "Vera", String(g));
  for (const g of [5, 6, 8, 9, 12]) assert.equal(clipVoiceForClassroom(g).name, "Csaba", String(g));
  for (const g of [0, -1, 4.5, Number.NaN, undefined]) assert.equal(clipVoiceForClassroom(g as number).name, "Csaba", String(g));
  assert.equal(clipAltVoice(CLIP_VOICE_VERA).name, "Csaba");
  assert.equal(clipAltVoice(CLIP_VOICE_CSABA).name, "Vera");
});

test("order: default unchanged (Gemini → OpenAI → ElevenLabs); openrouter-elevenlabs → own voice → other voice → Gemini → OpenAI", () => {
  const all = { gemini: true, openai: true, elevenlabs: true, "openrouter-elevenlabs": true, "openrouter-elevenlabs-alt": true };
  assert.deepEqual(clipTtsOrder(undefined, all), ["gemini", "openai", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder(" OpenRouter-ElevenLabs ", all), ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "gemini", "openai", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", { gemini: true, openai: false, elevenlabs: false, "openrouter-elevenlabs": true, "openrouter-elevenlabs-alt": true }), ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "gemini"]);
  // the old three-key availability record (index.ts start-up log) still works
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", { gemini: true, openai: true, elevenlabs: false }), ["gemini", "openai"]);
});

test("request body: the proven OpenRouter call (eleven-v4-turbo, our voice id, mp3)", () => {
  assert.equal(OPENROUTER_TTS_URL, "https://openrouter.ai/api/v1/audio/speech");
  assert.equal(OPENROUTER_TTS_MODEL, "elevenlabs/eleven-v4-turbo");
  assert.deepEqual(JSON.parse(openRouterTtsBody("Szia!", CLIP_VOICE_CSABA.id)), { model: "elevenlabs/eleven-v4-turbo", input: "Szia!", voice: "TCjj4QxGBFJeq0ODYm1f", response_format: "mp3" });
  assert.equal(OPENROUTER_TTS_USD_PER_MCHAR, 40);
});

test("the switch: first request is OpenRouter with the grade voice (Bearer key, no redirect); the result carries tts + usd by characters", async () => {
  await withFetch(() => new Response(mp3("CSABA"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    assert.deepEqual(deps.ttsOrder, ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "gemini", "openai"]);
    const text = "A HCl protont ad a víznek.";
    const out = await deps.speech!(text, CLIP_VOICE_CSABA) as Buffer & { tts?: string; usd?: number };
    assert.equal(tagOf(out), "CSABA");
    assert.equal(out.tts, "openrouter-elevenlabs");
    assert.equal(calls.length, 1);
    assert.ok(isOrSpeech(calls[0]));
    assert.equal(calls[0].body?.voice, CLIP_VOICE_CSABA.id);
    assert.equal(calls[0].body?.model, "elevenlabs/eleven-v4-turbo");
    assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer or-key");
    assert.equal(calls[0].init?.redirect, "error");
    assert.ok(Math.abs((out.usd ?? 0) - text.length * 40 / 1e6) < 1e-12, String(out.usd));
  });
});

test("fallback chain: Csaba fails → Vera; both fail → Gemini; Gemini fails → OpenAI", async () => {
  // Csaba 500 (×3 retries) → Vera answers
  await withFetch((c) => isOrSpeech(c) ? (c.body?.voice === CLIP_VOICE_CSABA.id ? new Response("x", { status: 500 }) : new Response(mp3("VERA"), { status: 200 })) : new Response("nem", { status: 500 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    const out = await deps.speech!("Szia!", CLIP_VOICE_CSABA) as Buffer & { tts?: string };
    assert.equal(tagOf(out), "VERA");
    assert.equal(out.tts, "openrouter-elevenlabs-alt");
    assert.ok(calls.some((c) => isOrSpeech(c) && c.body?.voice === CLIP_VOICE_VERA.id));
  });
  // Vera is the grade voice for a lower-grade film: its alternative is Csaba
  await withFetch((c) => isOrSpeech(c) && c.body?.voice === CLIP_VOICE_CSABA.id ? new Response(mp3("CSABA"), { status: 200 }) : new Response("x", { status: 400 }), async () => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    assert.equal(tagOf(await deps.speech!("Szia!", CLIP_VOICE_VERA)), "CSABA");
  });
  // both ElevenLabs voices fail → Gemini (PCM → mp3 stub)
  await withFetch((c) => c.url.includes("generativelanguage") ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: Buffer.alloc(4800, 1).toString("base64") } }] } }] }), { status: 200 }) : new Response("x", { status: 400 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0, toMp3: async () => mp3("AOEDE") });
    const out = await deps.speech!("Szia!", CLIP_VOICE_CSABA) as Buffer & { tts?: string };
    assert.equal(out.tts, "gemini");
    assert.equal(calls.filter(isOrSpeech).length, 2);
  });
  // ElevenLabs ×2 and Gemini fail → OpenAI
  await withFetch((c) => c.url.includes("api.openai.com") ? new Response(mp3("NOVA"), { status: 200 }) : new Response("x", { status: 400 }), async () => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
    const out = await deps.speech!("Szia!", CLIP_VOICE_CSABA) as Buffer & { tts?: string };
    assert.equal(out.tts, "openai");
    assert.equal(tagOf(out), "NOVA");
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
    ttsOrder: ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "gemini", "openai"],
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

test("code clip: the voice comes from the lesson GRADE (grade 5 → Csaba; grade 3 → Vera), cost by characters", async () => {
  for (const [grade, name] of [[5, "Csaba"], [3, "Vera"], [7, "Csaba"]] as const) {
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
    const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: grade, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(grade), { ...deps, hear: undefined }, async (_k, _m, b) => mediaId(b));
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

test("KISFILM-ELEVENLABS-KOLTSEG × KISFILM-HANG-TERMESZETES: LESSON_CLIP_TTS_FALLBACK=off keeps only the OpenRouter ElevenLabs narrator", () => {
  const avail = { gemini: true, openai: true, elevenlabs: true, "openrouter-elevenlabs": true, "openrouter-elevenlabs-alt": true };
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", avail, false), ["openrouter-elevenlabs"], "no alt narrator, no Gemini / OpenAI fallback");
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", avail, true), ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "gemini", "openai", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", { ...avail, "openrouter-elevenlabs": false }, false), [], "unavailable primary → no voice at all");
  const deps = clipProviders({ openRouter: "or", gemini: "gk", openAi: "ok", tts: { primary: "openrouter-elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova", fallback: false } } as ClipKeys);
  assert.deepEqual(deps.ttsOrder, ["openrouter-elevenlabs"]);
});
