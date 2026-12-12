import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIP_FOREIGN_LANGS, clipForeignLang, parseLangMarks } from "../shared/clip-lang";
import { CLIP_VOICE_CSABA, CLIP_VOICE_VERA } from "../shared/clip-style";
import { codeClipSystemPrompt } from "../server/lesson-clips-code";
import { clipKeys, clipProviders, type ClipKeys } from "../server/lesson-clips-providers";
import { OPENROUTER_TTS_URL } from "../server/lesson-clips-tts";
import { articulated } from "../server/lesson-clips-lang";

// Spec: docs/specs/2026-12-04-kisfilm-nyelvi-de-fr.md (owner form 2026-12-04 09:40): the German and French language lessons get
// their own NATIVE ElevenLabs voice, like the English one (Jessica en-US, 0.9× tempo, 300 ms pause). Measured 2026-12-04: the
// account has no native German / French voice; the public library voices work via OpenRouter (unknown voice → 400) and directly.

const DE = CLIP_FOREIGN_LANGS.nemet!;
const FR = CLIP_FOREIGN_LANGS.francia!;
const EN = CLIP_FOREIGN_LANGS.angol!;
const HU_VOICE_IDS = new Set([CLIP_VOICE_CSABA.id, CLIP_VOICE_VERA.id]);
const LEA_DE = "pMrwpTuGOma7Nubxs5jo";
const ANAIS_FR = "5OnMHwgTFgvPVwE8jP6B";

function mp3(frames = 40): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

test("German lesson: native de-DE ElevenLabs voice (Lea), articulated like English", () => {
  const de = clipForeignLang("Német nyelv");
  assert.equal(de?.code, "de");
  assert.equal(de?.locale, "de-DE");
  assert.deepEqual(de?.nativeVoice, { id: LEA_DE, name: "Lea" });
  assert.equal(clipForeignLang("nemet")?.code, "de");
  assert.equal(de?.tempo, EN.tempo);
  assert.equal(de?.gapMs, EN.gapMs);
});

test("French lesson: native fr-FR ElevenLabs voice (Anaïs), articulated like English", () => {
  const fr = clipForeignLang("Francia nyelv");
  assert.equal(fr?.code, "fr");
  assert.equal(fr?.locale, "fr-FR");
  assert.deepEqual(fr?.nativeVoice, { id: ANAIS_FR, name: "Anaïs" });
  assert.equal(fr?.tempo, EN.tempo);
  assert.equal(fr?.gapMs, EN.gapMs);
});

test("the three native voices are distinct and none is a Hungarian narrator", () => {
  const ids = [EN, DE, FR].map((l) => l.nativeVoice?.id);
  assert.equal(new Set(ids).size, 3);
  for (const id of ids) assert.ok(id && !HU_VOICE_IDS.has(id), String(id));
});

test("providers: a German / French segment goes to OpenRouter with the native voice; the env override still wins", async () => {
  const keys: ClipKeys = { openRouter: "or-key", openAi: "ok", tts: { primary: "openrouter-elevenlabs", geminiVoice: "Aoede", openAiVoice: "nova" } };
  const realFetch = globalThis.fetch;
  const voices: unknown[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(input), OPENROUTER_TTS_URL);
    voices.push(JSON.parse(String(init?.body)).voice);
    return new Response(new Uint8Array(mp3()));
  }) as typeof fetch;
  try {
    const deps = clipProviders(keys);
    await deps.foreignSpeech!(articulated("der Apfel", "de"), DE);
    await deps.foreignSpeech!(articulated("Bonjour !", "fr"), FR);
    const env = clipKeys({ OPENROUTER_API_KEY: "x", LESSON_CLIP_NATIVE_VOICE_DE: "germanVoice456" })!;
    await clipProviders({ ...keys, nativeVoices: env.nativeVoices }).foreignSpeech!("Hallo.", DE);
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(voices, [LEA_DE, ANAIS_FR, "germanVoice456"]);
});

test("prompt + marks: German and French lessons mark with their own code", () => {
  assert.match(codeClipSystemPrompt("studio", DE), /\[de\]Apfel\[\/de\]/);
  assert.match(codeClipSystemPrompt("studio", FR), /\[fr\]pomme\[\/fr\]/);
  assert.deepEqual(parseLangMarks("Így köszönünk: [fr]Bonjour ![/fr]", "fr"), { say: "Így köszönünk: Bonjour !", spans: [{ from: 15, to: 24, lang: "fr" }] });
  assert.ok("error" in parseLangMarks("Az alma: [en]apple[/en].", "de"), "another language's mark is an error");
});
