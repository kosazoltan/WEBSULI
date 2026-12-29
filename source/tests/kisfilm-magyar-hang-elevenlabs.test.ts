import { test } from "node:test";
import assert from "node:assert/strict";
import { isAccentedHungarianClip } from "../server/lesson-clips-voice";

// KISFILM-AKCENTUS-HANGCSERE (docs/specs/2026-12-12-kisfilm-magyar-hang-elevenlabs.md): only the ElevenLabs narrator (Csaba / Vera)
// speaks Hungarian. The voice order is tested in lesson-clip-hang-egyutvonal.test.ts; here: recognising the stored old films.
test("#395 only accepts single stored Aoede or nova labels without native segments", () => {
  for (const voice of ["gemini/Aoede", "openai/nova"]) {
    assert.equal(isAccentedHungarianClip(voice, false), true);
    assert.equal(isAccentedHungarianClip(voice, true), false);
  }
  for (const voice of [null, undefined, "", "openrouter-elevenlabs/Csaba", "elevenlabs/Vera", "gemini/Aoede+openai/nova", "gemini/Aoede|en=voice"]) {
    assert.equal(isAccentedHungarianClip(voice, false), false);
  }
});
