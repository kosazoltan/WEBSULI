import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { CLIP_BAND_STYLE } from "../shared/clip-style";
import { clipKeys, clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import { CLIP_TTS_INSTRUCTIONS, PCM_MP3_ARGS, clipTtsOrder, clipTtsSettings, pcmToMp3 } from "../server/lesson-clips-tts";

// Spec: docs/specs/2026-11-29-kisfilm-gemini-hang.md — fő hang Gemini Aoede, tartalék OpenAI nova, ElevenLabs csak kulccsal.
// Hálózat és valódi ffmpeg nincs: a fetch és a PCM→mp3 átalakító csonkolt.

const VOICE = CLIP_BAND_STYLE[Object.keys(CLIP_BAND_STYLE)[0] as keyof typeof CLIP_BAND_STYLE].voice;
type Call = { url: string; init?: RequestInit; body: Record<string, unknown> | null };

function geminiOk(pcm = Buffer.alloc(4800, 1)): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcm.toString("base64") } }] } }] }), { status: 200 });
}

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

/** Érvényes mp3 (MPEG-1 Layer III, 128 kbit/s, 44,1 kHz keretek) a szolgáltató jelével a keretek tartalmában. */
function mp3(tag: string, frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  frame.write(tag, 8, "latin1");
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}
const tagOf = (bytes: Buffer) => bytes.toString("latin1", 8, 40).split("\0")[0];

// KISFILM-AKCENTUS-HANGCSERE (12-12): Gemini / OpenAI only by an explicit primary — these provider-mechanics tests pin it.
const keys = (extra: Partial<ClipKeys> = {}): ClipKeys => ({ openRouter: "or", gemini: "gk", openAi: "ok", tts: { primary: "gemini", geminiVoice: "Aoede", openAiVoice: "nova" }, ...extra });
const header = (call: Call, name: string) => new Headers(call.init?.headers).get(name);

test("clipTtsOrder: alap a natív ElevenLabs-lánc (KISFILM-AKCENTUS-HANGCSERE 12-12); explicit gemini/openai előre vesz; off kikapcsol", () => {
  const all = { gemini: true, openai: true, elevenlabs: true };
  assert.deepEqual(clipTtsOrder(undefined, all), ["elevenlabs"], "csak a natív magyar hang (a háromkulcsos rekordban az ElevenLabs)");
  assert.deepEqual(clipTtsOrder(" OpenAI ", all), ["openai", "gemini", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder("elevenlabs", all), ["elevenlabs"]);
  assert.deepEqual(clipTtsOrder("off", all), []);
  assert.deepEqual(clipTtsOrder("valami", all), ["elevenlabs"], "ismeretlen érték = alap (natív lánc)");
  assert.deepEqual(clipTtsOrder(undefined, { gemini: true, openai: true, elevenlabs: false }), [], "natív hang nélkül nincs hang (a fejezet vár)");
  assert.deepEqual(clipTtsOrder("gemini", { gemini: false, openai: true, elevenlabs: false }), ["openai"]);
});

test("clipTtsSettings / clipKeys: alap hangok Aoede és nova, env felülírja; a GEMINI_API_KEY bekerül a kulcsok közé", () => {
  assert.deepEqual(clipTtsSettings({}), { primary: undefined, geminiVoice: "Aoede", openAiVoice: "nova" });
  assert.deepEqual(clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: "openai", LESSON_CLIP_TTS_GEMINI_VOICE: " Kore ", LESSON_CLIP_TTS_OPENAI_VOICE: "coral" }), { primary: undefined, geminiVoice: "Kore", openAiVoice: "coral" });
  const k = clipKeys({ OPENROUTER_API_KEY: "or", GEMINI_API_KEY: " g1 ", AI_INTEGRATIONS_OPENAI_API_KEY: "o1" });
  assert.equal(k?.gemini, "g1");
  assert.equal(k?.openAi, "o1");
  assert.equal(k?.tts?.geminiVoice, "Aoede");
});

test("Gemini az első: a jóváhagyott utasítás + Aoede megy, a base64 PCM az ffmpeg-átalakítón át mp3 lesz; OpenAI-hang nem indul", async () => {
  const pcm = Buffer.alloc(4800, 7);
  const converted: Array<{ pcm: Buffer; rate: number }> = [];
  await withFetch(() => geminiOk(pcm), async (calls) => {
    const deps = clipProviders(keys(), {}, { toMp3: async (bytes, rate) => { converted.push({ pcm: bytes, rate }); return mp3("GEMINI"); }, retryWaitMs: 0 });
    const out = await deps.speech!("A Duna Európa második leghosszabb folyója.", VOICE);
    assert.equal(tagOf(out), "GEMINI");
    assert.equal(calls.length, 1);
    const [g] = calls;
    assert.match(g.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash-preview-tts:generateContent$/);
    assert.equal(header(g, "x-goog-api-key"), "gk");
    const body = g.body as { contents: Array<{ parts: Array<{ text: string }> }>; generationConfig: { responseModalities: string[]; speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } } } };
    assert.equal(body.contents[0].parts[0].text, `${CLIP_TTS_INSTRUCTIONS} Olvasd fel: A Duna Európa második leghosszabb folyója.`);
    assert.deepEqual(body.generationConfig.responseModalities, ["AUDIO"]);
    assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Aoede");
    assert.equal(converted.length, 1);
    assert.deepEqual(converted[0].pcm, pcm);
    assert.equal(converted[0].rate, 24000);
  });
  assert.equal(CLIP_TTS_INSTRUCTIONS, "Kedves, nyugodt, közepes tempójú magyar mesélő, általános iskolás gyerekeknek. Tiszta, természetes magyar kiejtés.");
});

test("Gemini-hiba (újrapróbák után is 503) → OpenAI gpt-4o-mini-tts nova az utasítással; az mp3 közvetlenül jön", async () => {
  await withFetch((call) => call.url.includes("generativelanguage") ? new Response("{}", { status: 503 }) : new Response(mp3("NOVA"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { toMp3: async () => { throw new Error("nem hívható"); }, retryWaitMs: 0 });
    const out = await deps.speech!("Szia!", VOICE);
    assert.equal(tagOf(out), "NOVA");
    const gem = calls.filter((c) => c.url.includes("generativelanguage"));
    assert.ok(gem.length >= 2 && gem.length <= 3, `a Gemini 5xx-re újrapróbál (${gem.length})`);
    const oa = calls.filter((c) => c.url === "https://api.openai.com/v1/audio/speech");
    assert.equal(oa.length, 1);
    assert.equal(header(oa[0], "authorization"), "Bearer ok");
    assert.deepEqual(oa[0].body, { model: "gpt-4o-mini-tts", voice: "nova", input: "Szia!", instructions: CLIP_TTS_INSTRUCTIONS, response_format: "mp3" });
  });
});

test("Gemini-válasz hang nélkül (nincs inlineData) → OpenAI-tartalék", async () => {
  await withFetch((call) => call.url.includes("generativelanguage") ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "nem" }] } }] }), { status: 200 }) : new Response(mp3("NOVA"), { status: 200 }), async () => {
    const deps = clipProviders(keys(), {}, { toMp3: async () => mp3("x"), retryWaitMs: 0 });
    assert.equal(tagOf((await deps.speech!("Szia!", VOICE))), "NOVA");
  });
});

test("ElevenLabs-kulcs nélkül soha nincs ElevenLabs-hívás: Gemini és OpenAI hibájánál a hang elutasít (tartalék hang szól)", async () => {
  await withFetch(() => new Response("{}", { status: 500 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { toMp3: async () => mp3("x"), retryWaitMs: 0 });
    await assert.rejects(deps.speech!("Szia!", VOICE));
    assert.equal(calls.filter((c) => c.url.includes("elevenlabs")).length, 0);
    assert.ok(calls.some((c) => c.url.includes("api.openai.com/v1/audio/speech")));
  });
});

test("ElevenLabs-kulccsal ő a harmadik: Gemini és OpenAI hibája után a sáv saját hangján szól; a hangkaput nem ő adja", async () => {
  await withFetch((call) => call.url.includes("elevenlabs") ? new Response(mp3("11"), { status: 200 }) : new Response("{}", { status: 500 }), async (calls) => {
    const deps = clipProviders(keys({ elevenLabs: "ek" }), {}, { toMp3: async () => mp3("x"), retryWaitMs: 0 });
    assert.equal(tagOf((await deps.speech!("Szia!", VOICE))), "11");
    assert.ok(calls.some((c) => c.url.includes(`/v1/text-to-speech/${VOICE.id}`)));
    const noOpenAi = clipProviders({ openRouter: "or", gemini: "gk", elevenLabs: "ek", tts: { primary: "gemini", geminiVoice: "Aoede", openAiVoice: "nova" } }, {}, { retryWaitMs: 0 });
    assert.equal(noOpenAi.hear, undefined, "Gemini-hangra az ElevenLabs-felismerő nem ítél (kvóta)");
  });
});

test("Közvetlen OpenAI-adapter: az OpenAI az első, Gemini nem hívódik; off: nincs szerveroldali hang", async () => {
  await withFetch(() => new Response(mp3("NOVA"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys({ tts: { primary: "openai", geminiVoice: "Aoede", openAiVoice: "nova" } }), {}, { retryWaitMs: 0 });
    assert.equal(tagOf((await deps.speech!("Szia!", VOICE))), "NOVA");
    assert.equal(calls.filter((c) => c.url.includes("generativelanguage")).length, 0);
  });
  assert.equal(clipProviders(keys({ tts: { primary: "off", geminiVoice: "Aoede", openAiVoice: "nova" } })).speech, undefined);
});

test("pcmToMp3: s16le 24 kHz mono bemenet → 44,1 kHz 128 kbit/s mono mp3 az ffmpeg-gel (csonkolt futtató)", async () => {
  const args = PCM_MP3_ARGS("be.pcm", "ki.mp3", 24000);
  for (const a of ["s16le", "24000", "44100", "128k", "libmp3lame"]) assert.ok(args.includes(a), a);
  assert.equal(args[args.length - 1], "ki.mp3");
  const seen: Array<{ file: string; args: string[]; input: Buffer }> = [];
  const out = await pcmToMp3(Buffer.from("PCM"), 24000, {
    ffmpeg: "/x/ffmpeg",
    exec: (file, a, _o, cb) => {
      void (async () => { seen.push({ file, args: a, input: await readFile(a[a.indexOf("-i") + 1]) }); await writeFile(a[a.length - 1], "MP3"); cb(null); })();
      return { kill: () => true };
    },
  });
  assert.equal(out.toString(), "MP3");
  assert.equal(seen[0].file, "/x/ffmpeg");
  assert.equal(seen[0].input.toString(), "PCM");
});

test("review #691: üres 200-as OpenAI-válasz nem hang → következő szolgáltató; a TTS-kérések nem követik az átirányítást", async () => {
  await withFetch((call) => call.url.includes("generativelanguage") ? new Response("{}", { status: 500 }) : call.url.includes("elevenlabs") ? new Response(mp3("11"), { status: 200 }) : new Response(new Uint8Array(0), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys({ elevenLabs: "ek" }), {}, { toMp3: async () => mp3("x"), retryWaitMs: 0 });
    assert.equal(tagOf(await deps.speech!("Szia!", VOICE)), "11");
    for (const c of calls.filter((c) => !c.url.includes("elevenlabs"))) assert.equal(c.init?.redirect, "error", c.url);
  });
});

test("review #691: pcmToMp3 a megszakítás jelére SIGKILL-lel leállítja az ffmpeg-et és hibával zárul", async () => {
  const ac = new AbortController();
  const killed: string[] = [];
  const pending = pcmToMp3(Buffer.from("PCM"), 24000, {
    signal: ac.signal,
    exec: (_file, _a, _o, cb) => ({ kill: (sig) => { killed.push(String(sig)); cb(new Error("killed")); return true; } }),
  });
  setTimeout(() => ac.abort(), 20);
  await assert.rejects(pending, /mp3-átalakítás/);
  assert.deepEqual(killed, ["SIGKILL"]);
});

test("hang nélküli Gemini-válasz (finishReason OTHER) újrapróba: a második hangos válasz Gemini-hang, OpenAI nem hívódik; háromszor üres → nova", async () => {
  const empty = () => new Response(JSON.stringify({ candidates: [{ finishReason: "OTHER", content: { parts: [] } }] }), { status: 200 });
  let n = 0;
  await withFetch((call) => call.url.includes("generativelanguage") ? (++n === 1 ? empty() : geminiOk()) : new Response(mp3("NOVA"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { toMp3: async () => mp3("GEMINI"), retryWaitMs: 0 });
    assert.equal(tagOf(await deps.speech!("Szia!", VOICE)), "GEMINI");
    assert.equal(calls.filter((c) => c.url.includes("generativelanguage")).length, 2);
    assert.equal(calls.filter((c) => c.url.includes("api.openai.com")).length, 0);
  });
  await withFetch((call) => call.url.includes("generativelanguage") ? empty() : new Response(mp3("NOVA"), { status: 200 }), async (calls) => {
    const deps = clipProviders(keys(), {}, { toMp3: async () => mp3("GEMINI"), retryWaitMs: 0 });
    assert.equal(tagOf(await deps.speech!("Szia!", VOICE)), "NOVA");
    assert.equal(calls.filter((c) => c.url.includes("generativelanguage")).length, 3);
  });
});
