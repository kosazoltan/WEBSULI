import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLIP_VOICE_BENCE, CLIP_VOICE_CSABA, CLIP_VOICE_LILLA, CLIP_VOICE_VERA } from "../shared/clip-style";
import { ClipAbortError, speechDistance } from "../server/lesson-clips";
import { clipKeys, clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import { CLIP_TTS_ORDER, clipTtsOrder, clipTtsSettings, mp3Tempo } from "../server/lesson-clips-tts";
import { logger } from "../server/lib/logger";

// docs/specs/2026-12-29-f20-modellcsere.md: egyetlen hangútvonal (Microsoft, majd ElevenLabs, az OpenRouteren át). A korábbi Gemini / OpenAI hangokra írt
// szolgáltatófüggetlen szabályok (fizetési hiba, türelmes újrapróba, üres válasz, átirányítás, leállítás) itt a mostani láncon futnak.
type Call = { url: string; init?: RequestInit; body: Record<string, unknown> | null };
async function withFetch<T>(reply: (call: Call) => Response, run: (calls: Call[]) => Promise<T>): Promise<T> {
  const calls: Call[] = [];
  const spy = mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input instanceof Request ? input.url : input), init, body: typeof init?.body === "string" ? JSON.parse(init.body) : null };
    calls.push(call);
    return reply(call);
  });
  try { return await run(calls); } finally { spy.mock.restore(); }
}
/** Érvényes mp3 (MPEG-1 Layer III, 128 kbit/s, 44,1 kHz keretek) a hang jelével a keretek tartalmában. */
function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const tagOf = (bytes: Buffer) => bytes.toString("latin1", 8, 40).split("\0")[0];
const keys = (extra: Partial<ClipKeys> = {}): ClipKeys => ({ openRouter: "or", openAi: "ok", ...extra });
const isBence = (c: Call) => c.body?.voice === CLIP_VOICE_BENCE.id;
const SPEECH = "https://openrouter.ai/api/v1/audio/speech";

test("sorrend: Microsoft, azonos nemű ElevenLabs-mesélő, végül a másik; a kivezetett szolgáltatók neve nem változtat rajta", () => {
  assert.deepEqual([...CLIP_TTS_ORDER], ["openrouter-mai", "openrouter-elevenlabs", "openrouter-elevenlabs-alt"]);
  for (const primary of [undefined, "", "gemini", " OpenAI ", "elevenlabs", "openrouter-elevenlabs", "openrouter-elevenlabs-alt", "valami"]) {
    assert.deepEqual(clipTtsOrder(clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: primary })), CLIP_TTS_ORDER, String(primary));
    assert.deepEqual(clipTtsOrder(clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: primary, LESSON_CLIP_TTS_FALLBACK: "off" })), ["openrouter-mai"], String(primary));
  }
  assert.deepEqual(clipTtsOrder(clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: " OFF " })), []);
  assert.equal(clipProviders(keys({ tts: { primary: "off" } })).speech, undefined, "kikapcsolva nincs szerveroldali hang");
});

test("a Gemini- és a közvetlen ElevenLabs-kulcs akkor sem kerül használatba, ha a környezetben megmaradt", async () => {
  const k = clipKeys({ OPENROUTER_API_KEY: "or", GEMINI_API_KEY: "titok-g", ELEVENLABS_API_KEY: "titok-e", AI_INTEGRATIONS_OPENAI_API_KEY: "o1" })!;
  assert.equal(k.openAi, "o1");
  assert.doesNotMatch(JSON.stringify(k), /titok/);
  await withFetch(() => new Response("{}", { status: 400 }), async (calls) => {
    const deps = clipProviders(k, {}, { retryWaitMs: 0 });
    await assert.rejects(deps.speech!("Szia!", CLIP_VOICE_CSABA));
    assert.deepEqual(calls.map((c) => c.url), [SPEECH, SPEECH, SPEECH], "egy mondat csak ezen az egy útvonalon szólhat");
  });
});

test("átmeneti hiba (503 / 429) → legfeljebb három próba ugyanazon a hangon, utána a tartalék mesélő; átirányítást egyik sem követ", async () => {
  for (const status of [503, 429]) await withFetch((c) => isBence(c) ? new Response("{}", { status }) : new Response(mp3("CSABA")), async (calls) => {
    const out = await clipProviders(keys(), {}, { retryWaitMs: 0 }).speech!("Szia!", CLIP_VOICE_BENCE) as Buffer & { tts?: string; ttsVoice?: string };
    assert.equal(tagOf(out), "CSABA");
    assert.deepEqual([out.tts, out.ttsVoice], ["openrouter-elevenlabs", "Csaba"]);
    assert.deepEqual(calls.map(isBence), [true, true, true, false]);
    for (const c of calls) assert.equal(c.init?.redirect, "error");
  });
});

test("üres 200-as válasz nem hang → a tartalék mesélő; tartalék nélkül a mondat elbukik", async () => {
  const reply = (c: Call) => new Response(isBence(c) ? new Uint8Array(0) : mp3("CSABA"));
  await withFetch(reply, async () => {
    assert.equal(tagOf(await clipProviders(keys(), {}, { retryWaitMs: 0 }).speech!("Szia!", CLIP_VOICE_BENCE)), "CSABA");
  });
  await withFetch(reply, async (calls) => {
    const deps = clipProviders(keys({ tts: { fallback: false } }), {}, { retryWaitMs: 0 });
    assert.deepEqual(deps.ttsOrder, ["openrouter-mai"]);
    await assert.rejects(deps.speech!("Szia!", CLIP_VOICE_BENCE), /üres/);
    assert.equal(calls.length, 1);
  });
});

test("KISFILM-HANG-402: billingAbort → a futás megáll, a másik hang nem hívódik", async () => {
  await withFetch(() => new Response("{}", { status: 402 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { retryWaitMs: 0, billingAbort: true });
    await assert.rejects(deps.speech!("Szia!", CLIP_VOICE_VERA), (e: unknown) => e instanceof ClipAbortError && /402/.test(e.message));
    assert.equal(calls.length, 1);
  });
});

test("KISFILM-HANG-402: billingAbort nélkül szolgáltatónként egy hangos riasztás, utána a tartalék mesélő szól", async () => {
  const errors = mock.method(logger, "error", () => undefined);
  try {
    await withFetch((c) => isBence(c) ? new Response("{}", { status: 402 }) : new Response(mp3("CSABA")), async () => {
      const deps = clipProviders(keys(), {}, { retryWaitMs: 0 });
      assert.equal(tagOf(await deps.speech!("Szia!", CLIP_VOICE_BENCE)), "CSABA");
      await deps.speech!("Még egy mondat.", CLIP_VOICE_BENCE);
    });
    const alerts = errors.mock.calls.filter((c) => String(c.arguments[0]).includes("FIZETÉSI HIBA"));
    assert.equal(alerts.length, 1);
    assert.match(String(alerts[0].arguments[0]), /openrouter-mai.*402/);
  } finally { errors.mock.restore(); }
});

test("KISFILM-HANG-402: the clip backfill asks for billingAbort and names the reason when it stops", () => {
  const src = readFileSync(new URL("../scripts/kisfilm-kod-potlas.mts", import.meta.url), "utf8");
  assert.match(src, /clipProviders\(keys, \{\}, \{ billingAbort: true \}\)/);
  assert.match(src, /outcome\.problems\?\.\[0\]/);
});

test("a Microsoft teljes kiesésekor az ElevenLabs azonos nemű mesélője szól, a saját díjával: Bence → Csaba, Lilla → Vera", async () => {
  for (const [voice, back] of [[CLIP_VOICE_BENCE, CLIP_VOICE_CSABA], [CLIP_VOICE_LILLA, CLIP_VOICE_VERA]] as const) {
    await withFetch((c) => c.body?.model === "microsoft/mai-voice-2.1" ? new Response("{}", { status: 503 }) : new Response(mp3("EL")), async (calls) => {
      const out = await clipProviders(keys(), {}, { retryWaitMs: 0 }).speech!("Szia!", voice) as Buffer & { tts?: string; ttsVoice?: string; usd?: number };
      assert.deepEqual([tagOf(out), out.tts, out.ttsVoice], ["EL", "openrouter-elevenlabs", back.name]);
      assert.deepEqual([calls.at(-1)!.body?.model, calls.at(-1)!.body?.voice], ["elevenlabs/eleven-v4-turbo", back.id]);
      assert.ok(Math.abs((out.usd ?? 0) - "Szia!".length * 40 / 1e6) < 1e-12);
    });
  }
});

test("hangkapu: scribe-v3 hallgatja vissza, kiesésekor a gpt-transcribe; OpenAI-kulcs nem kell hozzá", async () => {
  await withFetch(() => Response.json({ text: "Szia!" }), async (calls) => {
    assert.equal(await clipProviders({ openRouter: "or" }).hear!(mp3("X")), "Szia!");
    assert.deepEqual(calls.map((c) => [c.url, c.body?.model, c.body?.language]), [["https://openrouter.ai/api/v1/audio/transcriptions", "elevenlabs/scribe-v3", "hu"]]);
  });
  for (const down of [() => new Response("{}", { status: 503 }), () => Response.json({})]) await withFetch((c) => c.body?.model === "openai/gpt-transcribe" ? Response.json({ text: "Szia!" }) : down(), async (calls) => {
    assert.equal(await clipProviders({ openRouter: "or" }).hear!(mp3("X")), "Szia!");
    assert.equal(calls.length, 2);
  });
  await withFetch(() => new Response("{}", { status: 500 }), async () => { await assert.rejects(clipProviders({ openRouter: "or" }).hear!(mp3("X")), /hangkapu: HTTP 500/); });
});

test("a felismerő számjegyes ragozott alakja nem eltérés; a tényleges hiba igen (mért átiratok, 2026-12-29)", () => {
  assert.equal(speechDistance("Tizenkettő osztva hárommal egyenlő néggyel.", "12 osztva 3-mal egyenlő 4-gyel."), 0);
  assert.ok(speechDistance("Tizenkettő osztva hárommal egyenlő néggyel.", "Tizenkettő osztva hárommal egyenlő héttel.") > 0);
  assert.ok(speechDistance("Ötvenhat meg huszonnyolc az nyolcvannégy.", "56 meg 28 az 86.") > 0);
});

test("szóidő: scribe-v3 az OpenRouteren, szó-időbélyeggel; OpenAI-kulcs nélkül is megy, hibája továbbmegy a hívónak", async () => {
  const audio = mp3("X");
  await withFetch(() => Response.json({ text: "a nevező", words: [{ word: "a", start: 0, end: 0.1 }, { word: " nevező", start: 0.42, end: 0.9 }, { word: "", start: 1 }] }), async (calls) => {
    assert.deepEqual(await clipProviders({ openRouter: "or" }).timings!(audio), [{ w: "a", t: 0 }, { w: "nevező", t: 420 }]);
    assert.equal(calls[0].url, "https://openrouter.ai/api/v1/audio/transcriptions");
    assert.deepEqual(calls[0].body, { model: "elevenlabs/scribe-v3", input_audio: { data: audio.toString("base64"), format: "mp3" }, language: "hu", response_format: "verbose_json", timestamp_granularities: ["word"] });
    assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer or");
  });
  await withFetch(() => new Response("{}", { status: 502 }), async () => {
    await assert.rejects(clipProviders({ openRouter: "or" }).timings!(audio), /szóidő: HTTP 502/);
  });
});

test("review #691: az mp3-átalakítás a megszakítás jelére SIGKILL-lel leáll és hibával zárul", async () => {
  const ac = new AbortController();
  const killed: string[] = [];
  const pending = mp3Tempo(Buffer.from("MP3"), 1.1, { signal: ac.signal,
    exec: (_file, _a, _o, cb) => ({ kill: (sig) => { killed.push(String(sig)); cb(new Error("killed")); return true; } }) });
  setTimeout(() => ac.abort(), 20);
  await assert.rejects(pending, /mp3-átalakítás/);
  assert.deepEqual(killed, ["SIGKILL"]);
});
