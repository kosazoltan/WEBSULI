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

test("Codex #882: the re-voice 'done' mark is bound to the voiced narration; the audit saves after every paid clip", async () => {
  const { markRevoiceDone, revoiceDone } = await import("../scripts/kisfilm-nyelvi-lib");
  const state: { done: string[]; doneTexts?: Record<string, string[]> } = { done: ["regi:1"] };
  assert.equal(revoiceDone(state, "regi:1", ["bármi"]), true, "a state file from before the change keeps its marks");
  markRevoiceDone(state, "l:0", ["The cat", "Egy macska"]);
  assert.equal(revoiceDone(state, "l:0", ["The cat", "Egy macska"]), true);
  assert.equal(revoiceDone(state, "l:0", ["The dog", "Egy kutya"]), false, "a regenerated clip is voiced again");
  markRevoiceDone(state, "l:0", ["The dog", "Egy kutya"]);
  assert.deepEqual(state.done, ["regi:1", "l:0"], "no duplicate mark");
  assert.equal(revoiceDone(state, "l:0", ["The dog", "Egy kutya"]), true);
  const { readFileSync } = await import("node:fs");
  const audit = readFileSync(new URL("../scripts/kisfilm-nyelvi-audit.mts", import.meta.url), "utf8");
  assert.match(audit, /n\+\+;\s*(\/\/[^\n]*\s*)?save\(\);/, "saved after each clip");
});
