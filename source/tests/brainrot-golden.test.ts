import assert from "node:assert/strict";
import test from "node:test";

import { SIM_STEP_MS } from "../client/src/game-engine/play/loop";
import { BRAIN_ROT_KINDS, createBrainRotCore, GOLDEN_BAND_BOOST, GOLDEN_EVERY_MS, GOLDEN_VALUE, questionBandFor, type BrainRotCore, type BrainRotEvent } from "../client/src/lib/brainRot/core";

/**
 * J5b-3 — Arany lény (terv `docs/specs/2026-12-02-j5b3-brainrot-arany-leny.md`, R1–R5): 20 s-enként egy Arany lény,
 * ×3 pont, a kérdése `band + 0,2` sávból.
 */

const DT = SIM_STEP_MS;

function run(core: BrainRotCore, ms: number, ev?: BrainRotEvent[]): void {
  const n = Math.round(ms / DT);
  for (let i = 0; i < n; i++) {
    core.step(DT, 0.5);
    core.drainEvents((e) => ev?.push({ ...e }));
  }
}

test("R1: J5b-módban 20 s-enként születik Arany lény (golden esemény); J5a-módban nincs", () => {
  assert.equal(GOLDEN_EVERY_MS, 20_000);
  const core = createBrainRotCore({ seed: 4, rival: true });
  const ev: BrainRotEvent[] = [];
  run(core, GOLDEN_EVERY_MS - 500, ev);
  assert.equal(ev.filter((e) => e.type === "golden").length, 0, "20 s előtt nincs");
  run(core, 1000, ev);
  assert.equal(ev.filter((e) => e.type === "golden").length, 1, "20 s-nál egy");
  const g = core.state().creatures.filter((c) => c.active && c.golden);
  assert.equal(g.length, 1);
  const plain = createBrainRotCore({ seed: 4 });
  const ev2: BrainRotEvent[] = [];
  run(plain, 70_000, ev2);
  assert.equal(ev2.filter((e) => e.type === "golden").length, 0);
});

test("R1: egyszerre legfeljebb egy élő Arany lény", () => {
  const core = createBrainRotCore({ seed: 4, rival: true });
  run(core, GOLDEN_EVERY_MS + 100);
  const g = core.state().creatures.find((c) => c.active && c.golden)!;
  g.lifeMs = 1e9; // ne szökjön el
  g.stamina = 1e9;
  const st = core.state();
  st.rival!.carryMs = 1e9; // a rivális ne vigye el
  run(core, GOLDEN_EVERY_MS);
  assert.equal(core.state().creatures.filter((c) => c.active && c.golden).length, 1);
});

test("R2: a ketrecben megtartott Arany lény ×3 pontot ér, a győzelembe egynek számít", () => {
  const core = createBrainRotCore({ seed: 6, rival: true });
  core.forceCatch();
  const st = core.state();
  const carried = st.creatures.find((c) => c.id === st.carry!.id)!;
  carried.golden = true;
  core.openCages(4, 1);
  core.applyOutcome("correct", 0);
  assert.equal(core.state().caught, 1);
  assert.equal(core.state().score, BRAIN_ROT_KINDS[carried.kind]!.xp * GOLDEN_VALUE);
});

test("R3: az Arany lényhez kért kérdés sávja band + 0,2 (plafon 1); más lénynél változatlan", () => {
  const core = createBrainRotCore({ seed: 6, rival: true });
  assert.equal(questionBandFor(core.state(), 0.5), 0.5, "nincs vitt lény");
  core.forceCatch();
  const st = core.state();
  assert.equal(questionBandFor(st, 0.5), 0.5, "közönséges lény");
  st.creatures.find((c) => c.id === st.carry!.id)!.golden = true;
  assert.ok(Math.abs(questionBandFor(st, 0.5) - (0.5 + GOLDEN_BAND_BOOST)) < 1e-9);
  assert.equal(questionBandFor(st, 0.95), 1);
  assert.ok(Math.abs(GOLDEN_BAND_BOOST - 0.2) < 1e-9);
});

test("R5: determinisztikus; a hash tartalmazza a golden jelzőt", () => {
  const a = createBrainRotCore({ seed: 11, rival: true });
  const b = createBrainRotCore({ seed: 11, rival: true });
  run(a, GOLDEN_EVERY_MS + 200);
  run(b, GOLDEN_EVERY_MS + 200);
  assert.equal(a.hash(), b.hash());
  const g = a.state().creatures.find((c) => c.active && c.golden);
  if (g) {
    const h = a.hash();
    g.golden = false;
    assert.notEqual(a.hash(), h);
  }
});
