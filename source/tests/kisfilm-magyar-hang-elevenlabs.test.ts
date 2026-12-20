import { test } from "node:test";
import assert from "node:assert/strict";
import { isAccentedHungarianClip } from "../server/lesson-clips-voice";
import { clipTtsSettings, clipTtsOrder, CLIP_TTS_ELEVENLABS_ORDER } from "../server/lesson-clips-tts";

// KISFILM-AKCENTUS-HANGCSERE (docs/specs/2026-12-12-kisfilm-magyar-hang-elevenlabs.md): owner 2026-12-12 — in production only the
// ElevenLabs narrator (Csaba / Vera) speaks Hungarian; Gemini Aoede / OpenAI Nova (accented) never as a default or a fallback.
const all = { gemini: true, openai: true, elevenlabs: true, "openrouter-elevenlabs": true, "openrouter-elevenlabs-alt": true };
const ACCENTED = ["gemini", "openai"];

test("unset / unknown primary = the native Hungarian chain, no Gemini / OpenAI", () => {
  for (const p of [undefined, "", "valami"]) {
    const order = clipTtsOrder(p, all);
    assert.deepEqual(order, ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "elevenlabs"], String(p));
    assert.ok(!order.some((x) => ACCENTED.includes(x)));
  }
});

test("ElevenLabs primaries never fall back to an accented voice", () => {
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", all), ["openrouter-elevenlabs", "openrouter-elevenlabs-alt", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder("elevenlabs", all), ["elevenlabs", "openrouter-elevenlabs", "openrouter-elevenlabs-alt"]);
  assert.deepEqual(clipTtsOrder("openrouter-elevenlabs", { gemini: true, openai: true, elevenlabs: false }), [], "no native narrator available → no voice (the chapter waits)");
  assert.ok(!CLIP_TTS_ELEVENLABS_ORDER.some((x) => ACCENTED.includes(x)));
});

test("production settings keep the grade narrator even for legacy or alternate primaries", () => {
  for (const primary of ["gemini", " OpenAI ", "openrouter-elevenlabs-alt", "unknown", ""]) {
    const tts = clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: primary });
    assert.deepEqual(clipTtsOrder(tts.primary, all), CLIP_TTS_ELEVENLABS_ORDER, primary);
    assert.deepEqual(clipTtsOrder(tts.primary, all, false), ["openrouter-elevenlabs"]);
    assert.deepEqual(clipTtsOrder(tts.primary, { gemini: true, openai: true }), []);
  }
  assert.equal(clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: " OFF " }).primary, "off");
  assert.equal(clipTtsSettings({ LESSON_CLIP_TTS_PRIMARY: " ElevenLabs " }).primary, "elevenlabs");
});

test("#395 only accepts single stored Aoede or nova labels without native segments", () => {
  for (const voice of ["gemini/Aoede", "openai/nova"]) {
    assert.equal(isAccentedHungarianClip(voice, false), true);
    assert.equal(isAccentedHungarianClip(voice, true), false);
  }
  for (const voice of [null, undefined, "", "openrouter-elevenlabs/Csaba", "elevenlabs/Vera", "gemini/Aoede+openai/nova", "gemini/Aoede|en=voice"]) {
    assert.equal(isAccentedHungarianClip(voice, false), false);
  }
});

test("an explicit gemini / openai adapter remains available for direct provider checks", () => {
  assert.deepEqual(clipTtsOrder("gemini", all), ["gemini", "openai", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder(" OpenAI ", all), ["openai", "gemini", "elevenlabs"]);
  assert.deepEqual(clipTtsOrder("off", all), []);
});
