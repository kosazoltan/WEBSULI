import assert from "node:assert/strict";
import test from "node:test";

import {
  createRival,
  pickRivalTarget,
  rivalTempo,
  stepRival,
  RIVAL_CARRY_MS,
  RIVAL_REACH,
  RIVAL_SPEED,
  RIVAL_START_MS,
  type RivalPrey,
} from "../client/src/lib/brainRot/rival";
import { brainRotWinTarget, brainRotWon, CLEAR_CATCHES, createBrainRotCore, PLAYER_SPEED, type BrainRotEvent } from "../client/src/lib/brainRot/core";

/**
 * J5b-1 — rivális tolvaj (terv `docs/specs/2026-12-02-j5b1-brainrot-rivalis.md`, R1–R7). A rivális tiszta modul: a
 * legközelebbi szabad lény felé megy, a falon csúszik, a sáv szerint ±20% tempóval; lopás után egy ideig viszi a zsákmányt.
 */

const prey = (x: number, y: number, extra: Partial<RivalPrey> = {}): RivalPrey => ({ active: true, state: "free", x, y, r: 0.05, ...extra });

test("R1: a legközelebbi SZABAD lényt választja (vitt, szökő, inaktív lény kimarad)", () => {
  const rv = createRival(1, 1.5);
  rv.x = 0.5;
  rv.y = 0.5;
  const list = [
    prey(0.52, 0.5, { state: "carried" }),
    prey(0.5, 0.53, { state: "escaping" }),
    prey(0.5, 0.49, { active: false }),
    prey(0.9, 0.9),
    prey(0.3, 0.6),
  ];
  assert.equal(pickRivalTarget(rv, list), list[4]);
  assert.equal(pickRivalTarget(rv, [prey(0.5, 0.5, { state: "carried" })]), null);
});

test("R1: a tempó a sáv szerint ±20%, és mindig a vadász alapsebessége alatt", () => {
  assert.ok(Math.abs(rivalTempo(0) - RIVAL_SPEED * 0.8) < 1e-9);
  assert.ok(Math.abs(rivalTempo(0.5) - RIVAL_SPEED) < 1e-9);
  assert.ok(Math.abs(rivalTempo(1) - RIVAL_SPEED * 1.2) < 1e-9);
  assert.ok(Math.abs(rivalTempo(7) - RIVAL_SPEED * 1.2) < 1e-9, "a sáv 0..1-re szorítva");
  assert.ok(Math.abs(rivalTempo(Number.NaN) - RIVAL_SPEED) < 1e-9, "érvénytelen sáv: középérték");
  assert.ok(rivalTempo(1) < PLAYER_SPEED, "a gyerek mindig gyorsabb");
});

test("R1: egyenesen a cél felé lép a tempóval, a fal mentén csúszik (az arénán belül marad)", () => {
  const rv = createRival(1, 1.5);
  rv.x = 0.2;
  rv.y = 0.2;
  const target = prey(0.8, 0.2);
  stepRival(rv, [target], 1000, 0.5, 1, 1.5);
  assert.ok(Math.abs(rv.x - (0.2 + RIVAL_SPEED)) < 1e-6, `x=${rv.x}`);
  assert.ok(Math.abs(rv.y - 0.2) < 1e-9);
  // Az arénán kívüli (szélre szorult) cél felé: a pozíció a falon belül.
  const rv2 = createRival(1, 1.5);
  rv2.x = 0.5;
  rv2.y = 0.5;
  const out = prey(-0.4, 0.5);
  for (let i = 0; i < 100; i++) stepRival(rv2, [out], 50, 1, 1, 1.5);
  assert.ok(rv2.x >= rv2.r - 1e-9 && rv2.x <= 1 - rv2.r + 1e-9, `x=${rv2.x}`);
});

test("R2: elérve a lény a riválisé; utána a vivési szünetben nem mozdul és nem lop", () => {
  const rv = createRival(1, 1.5);
  rv.x = 0.5;
  rv.y = 0.5;
  const a = prey(0.5 + RIVAL_REACH * 0.5, 0.5);
  const got = stepRival(rv, [a], 16, 0.5, 1, 1.5);
  assert.equal(got, a);
  assert.equal(rv.caught, 1);
  assert.equal(rv.carryMs, RIVAL_CARRY_MS);
  const b = prey(0.5, 0.5);
  const x0 = rv.x;
  assert.equal(stepRival(rv, [b], RIVAL_CARRY_MS - 100, 0.5, 1, 1.5), null, "vivés közben nincs lopás");
  assert.equal(rv.x, x0);
  assert.equal(stepRival(rv, [b], 200, 0.5, 1, 1.5), b, "a szünet után újra lop");
  assert.equal(rv.caught, 2);
});

test("R4: győzelem rivális mellett: 7 megtartott lény ÉS több a riválisnál; rivális nélkül a régi szabály", () => {
  assert.equal(brainRotWon(CLEAR_CATCHES, null), true);
  assert.equal(brainRotWon(CLEAR_CATCHES - 1, null), false);
  assert.equal(brainRotWon(CLEAR_CATCHES, CLEAR_CATCHES), false, "döntetlen a riválissal: nincs győzelem");
  assert.equal(brainRotWon(CLEAR_CATCHES + 1, CLEAR_CATCHES), true);
  assert.equal(brainRotWon(CLEAR_CATCHES - 1, 0), false);
});

test("R7/R5: a mag alapból rivális nélkül fut; bekapcsolva a rivális a tanító szakasz után indul", () => {
  const off = createBrainRotCore({ seed: 1 });
  assert.equal(off.state().rival, null);
  const on = createBrainRotCore({ seed: 1, rival: true });
  const st = on.state();
  assert.ok(st.rival, "rivális állapot");
  const x0 = st.rival!.x;
  const y0 = st.rival!.y;
  for (let t = 0; t < RIVAL_START_MS - 200; t += 16) on.step(16, 0.5);
  assert.equal(on.state().rival!.x, x0, "a tanító szakaszban áll");
  assert.equal(on.state().rival!.y, y0);
  for (let t = 0; t < 3000; t += 16) on.step(16, 0.5);
  const r = on.state().rival!;
  assert.ok(Math.hypot(r.x - x0, r.y - y0) > 0.05, "a tanító szakasz után mozog");
});

test("R3: a rossz ketrecből szökött lény a riválisé (rivalSteal esemény); a jó válasz nem ad neki", () => {
  const core = createBrainRotCore({ seed: 7, rival: true });
  const evs: BrainRotEvent[] = [];
  core.forceCatch();
  core.openCages(4, 1);
  core.applyOutcome("wrong", 1);
  core.drainEvents((e) => evs.push({ ...e }));
  assert.equal(core.state().rival!.caught, 1);
  assert.ok(evs.some((e) => e.type === "rivalSteal"), evs.map((e) => e.type).join(","));
  core.forceCatch();
  core.openCages(4, 2);
  core.applyOutcome("correct", 0);
  assert.equal(core.state().rival!.caught, 1);
  assert.equal(core.state().caught, 1);
});

test("R6: determinisztikus — azonos seed + lépések → azonos hash, és a hash tartalmazza a rivális állapotát", () => {
  const run = (rival: boolean) => {
    const c = createBrainRotCore({ seed: 11, rival });
    for (let t = 0; t < 30_000; t += 16) c.step(16, 0.6);
    return c;
  };
  const a = run(true);
  const b = run(true);
  assert.equal(a.hash(), b.hash());
  assert.notEqual(a.hash(), run(false).hash());
  assert.ok(a.state().rival!.caught >= 1, `30 s alatt a rivális lop (${a.state().rival!.caught})`);
});

test("review #802: a pályanyitás célja rivális mellett max(7, rivális + 1) — a hiányzó mennyiség ebből számol", () => {
  assert.equal(brainRotWinTarget(null), CLEAR_CATCHES);
  assert.equal(brainRotWinTarget(0), CLEAR_CATCHES);
  assert.equal(brainRotWinTarget(CLEAR_CATCHES - 1), CLEAR_CATCHES);
  assert.equal(brainRotWinTarget(CLEAR_CATCHES), CLEAR_CATCHES + 1, "7–7: döntetlen, 8 kell");
  assert.equal(brainRotWinTarget(9), 10, "9 rivális-zsákmány: 10 kell");
  for (const rv of [0, 3, 7, 9, 15]) for (let c = 0; c <= 20; c++) assert.equal(brainRotWon(c, rv), c >= brainRotWinTarget(rv), `${c}/${rv}`);
});
