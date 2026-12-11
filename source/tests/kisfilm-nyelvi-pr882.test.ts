import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { acquireLock, repairHint, repairIndex, sameNarration } from "../scripts/kisfilm-nyelvi-lib";
import { unifyVoice } from "../server/lesson-clips";

// PR #882 review fixes: audit identity, repair indices, state lock, native-only steps in the voice unification.

test("sameNarration: an audit applies only to the clip's current narration", () => {
  assert.equal(sameNarration(["a", "b "], ["a", "b"]), true);
  assert.equal(sameNarration(["a", "b"], ["a", "c"]), false);
  assert.equal(sameNarration(["a", "b"], ["a"]), false);
});

test("repairIndex / repairHint: every indexed marking error is retried, the fix-mark error is not a unit repair", () => {
  assert.equal(repairIndex("3: nincs lezáró jelölés"), 3);
  assert.equal(repairIndex("2: nyelvkapu: jelöletlen angol szó"), 2);
  assert.equal(repairIndex("2: a jelölt szöveg eltér az eredetitől"), 2);
  assert.equal(repairIndex("1: a javítás jelölése hibás"), null);
  assert.equal(repairIndex("hibás egység: {}"), null);
  assert.equal(repairHint(["2: nyelvkapu: x", "2: a jelölt szöveg eltér az eredetitől", "2: hibás címke"]), "x; hibás címke");
});

test("acquireLock: a second holder is refused until the first releases", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nyelvi-lock-"));
  const file = path.join(dir, "audit.json");
  const release = acquireLock(file);
  assert.throws(() => acquireLock(file), /másik futás/);
  release();
  acquireLock(file)();
});

test("unifyVoice: a native-only step (native provider tag) is no narrator — not a target, not re-spoken", async () => {
  const spoken: Array<string | undefined> = [];
  const scenes = [
    { say: "egy", audio: "a1", tts: "openrouter-elevenlabs" },
    { say: "kettő", audio: "a2", tts: "openrouter-elevenlabs-native" },
    { say: "három", audio: "a3", tts: "openrouter-elevenlabs" },
  ];
  const deps = {
    speech: async (_t: string, _v: unknown, o?: { only?: string }) => { spoken.push(o?.only); return Buffer.from("x"); },
    audioMs: () => 1000, ttsOrder: ["openrouter-elevenlabs", "openrouter-elevenlabs-alt"],
  };
  const target = await unifyVoice(scenes, { name: "Vera" } as never, deps as never, async () => "n", { speeches: 0, audioRetries: 0, ttsUsd: 0 });
  assert.equal(target, null, "one narrator provider only: nothing to unify");
  assert.deepEqual(spoken, []);
  assert.equal(scenes[1].audio, "a2");
});
