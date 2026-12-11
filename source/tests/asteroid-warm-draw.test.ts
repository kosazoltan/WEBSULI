import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { warmDrawAllowed } from "../client/src/lib/spaceAsteroid/warmup";

/* PR #834 review (12-11): the delayed warm-up draw (render + renderer.clear()) must never run once a run started — a fast start
   during the 1.5 s menu delay would blank the live game canvas and add the warm-up work to the first play frames. */
test("review #834: the warm-up draw runs only in the menu phases of a live scene", () => {
  assert.equal(warmDrawAllowed("intro", false), true);
  assert.equal(warmDrawAllowed("grade", false), true);
  assert.equal(warmDrawAllowed("play", false), false, "fast start: no draw / clear on the game canvas");
  assert.equal(warmDrawAllowed("over", false), false);
  assert.equal(warmDrawAllowed("intro", true), false, "disposed scene");
});

test("review #834: the delayed warmDraw is gated by the live phase and its timer is cancelled with the scene", () => {
  const src = readFileSync(new URL("../client/src/pages/SpaceAsteroidQuiz.tsx", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("const warmDraw = () => {"), src.indexOf("const warmDraw = () => {") + 600);
  assert.match(body, /warmDrawAllowed\(phaseRef\.current, sceneDisposed\)/);
  assert.match(src, /clearTimeout\(warmTimer\)/);
});
