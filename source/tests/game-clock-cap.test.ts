import assert from "node:assert/strict";
import test from "node:test";

import { SIM_STEP_MS } from "../client/src/game-engine/play/loop";
import { createBrainRotDriver } from "../client/src/lib/brainRot/core";
import { createAsteroidDriver } from "../client/src/lib/spaceAsteroid/sim";
import { createTowerDriver } from "../client/src/lib/speedMath/core";

/**
 * Kanban #114 (P-016): a közös játékhurok két órája — a kérdés-óra (a meghajtó `clock`-ja, ezzel jár le a kérdés ablaka és a
 * menet-óra) és a játékidő (a fix lépésű hurok, képkockánként legfeljebb 5 × 1/60 s) — ~12 fps alatt nem csúszhat szét.
 * Mért hiba (main, 2026-12-02): 4 fps-en (250 ms-os képkockák) a hurok képkockánként csak 83 ms játékidőt léptet, a kérdés-óra
 * viszont 250 ms-ot — a kérdés ablaka a világhoz képest háromszor gyorsabban fogy. Elvárás: a két óra együtt halad (a
 * különbség legfeljebb két lépés), bármilyen képkocka-időnél.
 */

type Probe = { name: string; frame: (dt: number) => void; simMs: () => number; clockMs: () => number };

function probes(): Probe[] {
  const asteroid = createAsteroidDriver({ seed: 1, questions: null, step: () => {}, over: () => false });
  const brainRot = createBrainRotDriver({ seed: 1, questions: null, band: () => 1 });
  const tower = createTowerDriver({ seed: 1, questions: null, intensity: () => 0.4 });
  return [
    { name: "Galaktikus Aszteroida", frame: (dt) => asteroid.frame(dt, false), simMs: () => asteroid.loop.simTimeMs(), clockMs: () => asteroid.clockMs() },
    { name: "Brain Rot", frame: (dt) => brainRot.frame(dt, false), simMs: () => brainRot.loop.simTimeMs(), clockMs: () => brainRot.clockMs() },
    { name: "Gyorsszámolás-torony", frame: (dt) => tower.frame(dt, false), simMs: () => tower.loop.simTimeMs(), clockMs: () => tower.clockMs() },
  ];
}

for (const fps of [4, 7, 30, 60]) {
  test(`#114: ${fps} fps — a kérdés-óra és a játékidő együtt halad (≤ 2 lépés eltérés)`, () => {
    const dt = 1000 / fps;
    for (const p of probes()) {
      p.frame(0);
      for (let i = 0; i < fps * 6; i++) p.frame(dt);
      const gap = Math.abs(p.clockMs() - p.simMs());
      assert.ok(gap <= 2 * SIM_STEP_MS + 1e-6, `${p.name}: kérdés-óra ${p.clockMs().toFixed(0)} ms, játékidő ${p.simMs().toFixed(0)} ms (eltérés ${gap.toFixed(0)} ms)`);
    }
  });
}
