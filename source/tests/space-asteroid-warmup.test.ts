import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * G-15a CPU (kanban #85 K.4/8): the asteroid shader warm-up must survive and really draw once.
 * Measured: disposing the warm materials released the programs (three.js releaseProgram), and a compiled-but-never-drawn
 * program still cost ~200 ms at its first draw (ANGLE builds the final shader variant on the first draw call).
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const page = readFileSync(join(root, "client/src/pages/SpaceAsteroidQuiz.tsx"), "utf8");
const code = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const warmStart = code.indexOf("const warm = new THREE.Group()");
const warmBlock = code.slice(warmStart, code.indexOf("createPostFx(", warmStart));

test("warm-up keeps its materials alive (no dispose → programs stay cached)", () => {
  assert.ok(warmStart > 0, "warm-up block present");
  assert.doesNotMatch(warmBlock, /\.dispose\(\)/, "the warm-up must not dispose materials or geometries");
  assert.match(warmBlock, /warm\.visible = false/, "the warm group is hidden after use");
});

test("warm-up covers hidden answer crystals, bullets and the shockwave sprite", () => {
  assert.match(warmBlock, /buildAnswerCrystalMesh\(\)/);
  assert.match(warmBlock, /new THREE\.Mesh\(bulletGlow\.body, bulletGlow\.bodyPlayer\)/);
  assert.match(warmBlock, /map: shockwaveTexture\(\)/);
});

test("warm-up draws once through the post-processing chain, delayed after compile, and clears the canvas", () => {
  assert.match(warmBlock, /postFx\.render\(\);\s*renderer\.setRenderTarget\(null\);\s*renderer\.clear\(\);/);
  assert.match(warmBlock, /window\.setTimeout\([\s\S]*WARM_DRAW_DELAY_MS\)/);
  assert.match(code, /const WARM_DRAW_DELAY_MS = \d+;/);
});

test("warm-up (#834 review): idle callback invoked on window, run start flips the phase ref synchronously, no stacked delay", () => {
  assert.match(warmBlock, /window\.requestIdleCallback\(warmDraw/);
  assert.doesNotMatch(warmBlock, /const idle = /);
  assert.doesNotMatch(warmBlock, /window\.setTimeout\(cleanup, 1500\)/);
  assert.match(code, /phaseRef\.current = "play";[^\n]*\n\s*setPhase\("play"\);/);
});
