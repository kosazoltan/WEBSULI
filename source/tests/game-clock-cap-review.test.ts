import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as blockcraft from "../client/src/lib/blockcraft/core";

/*
 * Kanban #114 review (#772): (1) the BlockCraft level countdown follows the capped game clock, not the wall clock (4 fps:
 * 3 real seconds = 1 s game time, so the level loses 1 s, not 3); (2) the FPS probe measures the raw frame time, not the
 * capped one (250 ms frames = 4 fps, not 12); (3) Szólétra's fixed-loop clock survives an effect restart (reduced-motion
 * toggle) and is reset together with `loop.reset()`.
 */
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

test("#772 review: the level countdown advances by whole seconds of the capped game clock", () => {
  const levelClockSeconds = (blockcraft as Record<string, unknown>).levelClockSeconds as
    | ((baseMs: number, clockMs: number) => { ticks: number; baseMs: number })
    | undefined;
  assert.equal(typeof levelClockSeconds, "function", "levelClockSeconds exists");
  // 4 fps for 3 real seconds: the capped game clock moves 12 × 83.3 ms ≈ 1000 ms.
  assert.deepEqual(levelClockSeconds!(0, 999.9), { ticks: 0, baseMs: 0 });
  assert.deepEqual(levelClockSeconds!(0, 1000), { ticks: 1, baseMs: 1000 });
  assert.deepEqual(levelClockSeconds!(1000, 3500), { ticks: 2, baseMs: 3000 });
  assert.deepEqual(levelClockSeconds!(3000, 2000), { ticks: 0, baseMs: 3000 }, "never backwards");
  const page = read("../client/src/pages/BlockCraftQuiz.tsx");
  assert.match(page, /levelClockSeconds\(/, "the page drives the level clock from the game clock");
  assert.doesNotMatch(page, /levelClockTick\([^)]*\);[\s\S]{0,400}\}, 1000\);/, "no wall-clock 1 s interval for the level clock");
});

test("#772 review: FPS counters sum the raw frame time (Szólétra, PlayLab)", () => {
  for (const rel of ["../client/src/pages/WordLadderHuEn.tsx", "../client/src/pages/PlayLab.tsx"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /fpsAcc \+= dt;/, `${rel}: the FPS counter must not use the capped dt`);
  }
});

test("#772 review: Szólétra's loop clock lives in a ref, reset with loop.reset()", () => {
  const src = read("../client/src/pages/WordLadderHuEn.tsx");
  assert.doesNotMatch(src, /let loopBase: number \| null = null;/, "the loop clock base is not effect-local");
  const reset = src.slice(src.indexOf("loop.reset();") - 400, src.indexOf("loop.reset();") + 400);
  assert.match(reset, /loopClockRef\.current = /, "the loop clock is reset together with the loop");
});
