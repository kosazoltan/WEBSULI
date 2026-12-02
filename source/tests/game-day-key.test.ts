import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { gameDayKey } from "../shared/game-rng";

/**
 * P-021 / G-15a: a játékok napi seedje az Europe/Budapest szerinti naptári nap (terv: docs/specs/2026-12-02-napi-seed-budapest.md).
 * Mért hiba (main, 2026-12-02): az öt lap `new Date().toISOString().slice(0, 10)`-et (UTC-nap) használt — Budapesten éjfél után
 * 1–2 óráig a tegnapi pálya jött.
 */

test("téli idő: UTC 23:30 = budapesti 00:30 másnap", () => {
  assert.equal(gameDayKey(new Date("2026-12-01T23:30:00Z")), "2026-12-02");
  assert.equal(gameDayKey(new Date("2026-12-01T22:59:00Z")), "2026-12-01");
});

test("nyári idő: UTC 22:30 = budapesti 00:30 másnap", () => {
  assert.equal(gameDayKey(new Date("2026-07-14T22:30:00Z")), "2026-07-15");
  assert.equal(gameDayKey(new Date("2026-07-14T21:59:00Z")), "2026-07-14");
});

test("óraátállás napjai (2026-03-29, 2026-10-25): a nap a budapesti éjfélkor vált", () => {
  assert.equal(gameDayKey(new Date("2026-03-28T23:00:00Z")), "2026-03-29");
  assert.equal(gameDayKey(new Date("2026-03-29T21:59:00Z")), "2026-03-29");
  assert.equal(gameDayKey(new Date("2026-03-29T22:00:00Z")), "2026-03-30");
  assert.equal(gameDayKey(new Date("2026-10-24T22:00:00Z")), "2026-10-25");
  assert.equal(gameDayKey(new Date("2026-10-25T22:59:00Z")), "2026-10-25");
  assert.equal(gameDayKey(new Date("2026-10-25T23:00:00Z")), "2026-10-26");
});

test("forrás-őr: egyik játéklap sem számol napi seedet UTC-napból", () => {
  const pages = ["SpaceAsteroidQuiz.tsx", "BrainRotSteal.tsx", "SpeedQuizMath.tsx", "TornadoHunter200.tsx", "TsunamiEscapeEnglish.tsx"];
  for (const p of pages) {
    const src = readFileSync(join(import.meta.dirname, "..", "client", "src", "pages", p), "utf8");
    const seedLines = src.split(/\r?\n/).filter((l) => l.includes("seedBase") && l.includes("readGameSeed()"));
    assert.ok(seedLines.length > 0, `${p}: a napi seed sora megvan`);
    for (const l of seedLines) {
      assert.ok(!l.includes("toISOString()"), `${p}: UTC-napból számolt seed: ${l.trim()}`);
      assert.ok(l.includes("gameDayKey("), `${p}: a seed a budapesti napból: ${l.trim()}`);
    }
  }
});
