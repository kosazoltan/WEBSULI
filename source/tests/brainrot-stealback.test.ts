import assert from "node:assert/strict";
import test from "node:test";

import { SIM_STEP_MS } from "../client/src/game-engine/play/loop";
import type { QuestionPresentation } from "../client/src/game-engine/play/types";
import { createRng } from "../shared/game-rng";
import { bankPlayQuestion, createPlayerQuestionDirector } from "../client/src/game-engine/play/questionDirector";
import { createReviewQueue } from "../client/src/game-engine/play/reviewQueue";
import { createQuestionUi } from "../client/src/game-engine/play/questionUi";
import { baseWindowMs, paceBrainRotDirector } from "../client/src/lib/brainRot/pacing";
import { BRAIN_ROT_GAME_ID, BRAIN_ROT_SLOW_MO, brainRotDirectorConfig, createBrainRotCore, createBrainRotDriver, type BrainRotCore, type BrainRotEvent, type BrainRotQuestionUi } from "../client/src/lib/brainRot/core";
import { RIVAL_START_MS, STEAL_BACK_RANGE, STEAL_BACK_SLOW_MO } from "../client/src/lib/brainRot/rival";

/**
 * J5b-2 — Visszalopás-párbaj (terv `docs/specs/2026-12-02-j5b2-brainrot-visszalopas.md`, R1–R7): ha a rivális a vadász
 * közelében lop el egy szabad lényt, gombos kérdés-párbaj nyílik 0,35-ös lassítással; jó válasz → a lény a játékosé.
 */

const DT = SIM_STEP_MS;

function events(core: BrainRotCore): BrainRotEvent[] {
  const out: BrainRotEvent[] = [];
  core.drainEvents((e) => out.push({ ...e }));
  return out;
}

/** A tanító szakasz után a rivális egy szabad lényen áll; a vadász `playerDist` távolságra tőle. Egy lépés → lopás. */
function stealNear(core: BrainRotCore, playerDist: number): void {
  let guard = 0;
  while (core.state().worldMs <= RIVAL_START_MS + 50 || !core.state().creatures.some((c) => c.active && c.state === "free")) {
    core.step(DT, 0.5);
    if (++guard > 5000) throw new Error("nincs szabad lény");
  }
  const st = core.state();
  const c = st.creatures.find((x) => x.active && x.state === "free")!;
  const rv = st.rival!;
  rv.carryMs = 0;
  c.x = 0.5;
  c.y = 0.9;
  rv.x = 0.5;
  rv.y = 0.9;
  st.player.x = 0.5;
  st.player.y = 0.9 - playerDist;
  // a többi szabad lény messze (ne a vadász kapja el, ne a rivális válassza)
  for (const o of st.creatures) if (o !== c && o.active && o.state === "free") o.active = false;
  events(core);
  core.step(DT, 0.5);
}

test("R1: közeli lopás → párbaj nyílik (duel esemény), a lopás megtörténik; távoli lopás → nincs párbaj", () => {
  const near = createBrainRotCore({ seed: 3, rival: true });
  stealNear(near, STEAL_BACK_RANGE * 0.6);
  const ev = events(near);
  assert.equal(near.state().rival!.caught, 1);
  assert.ok(ev.some((e) => e.type === "rivalSteal"), ev.map((e) => e.type).join(","));
  assert.ok(ev.some((e) => e.type === "duel"), ev.map((e) => e.type).join(","));
  assert.ok(near.state().duel, "függő párbaj");
  assert.equal(near.state().duel!.questionId, -1);

  const far = createBrainRotCore({ seed: 3, rival: true });
  stealNear(far, STEAL_BACK_RANGE * 1.5);
  assert.equal(far.state().rival!.caught, 1);
  assert.equal(far.state().duel, null);
});

test("R1: kérdés nélküli menetben (directCatch) és lényt vivő vadásznál nincs párbaj", () => {
  const direct = createBrainRotCore({ seed: 3, rival: true, directCatch: true });
  stealNear(direct, STEAL_BACK_RANGE * 0.5);
  assert.equal(direct.state().duel, null);
  const carrying = createBrainRotCore({ seed: 3, rival: true });
  carrying.forceCatch();
  carrying.openCages(4, 17);
  stealNear(carrying, STEAL_BACK_RANGE * 0.5);
  assert.equal(carrying.state().duel, null);
  assert.equal(carrying.state().cagesOpen, true);
  assert.equal(carrying.state().cageQuestionId, 17);
  assert.equal(carrying.state().rival!.caught, 0);
  carrying.applyOutcome("correct", 0);
  carrying.step(DT, 0.5);
  assert.equal(carrying.state().rival!.caught, 1);
  assert.ok(carrying.state().duel, "a közeli lopás megvárta a ketrec lezárását");
});

test("R3 + R5: a párbaj nem nyit ketrecet; jó válasz → a lény a játékosé (stealBack), rossz → a riválisé marad", () => {
  const core = createBrainRotCore({ seed: 5, rival: true });
  stealNear(core, STEAL_BACK_RANGE * 0.5);
  core.openDuel(11);
  assert.equal(core.state().cagesOpen, false);
  assert.equal(core.state().duel!.questionId, 11);
  core.applyDuelOutcome("correct");
  const ev = events(core);
  assert.equal(core.state().caught, 1);
  assert.equal(core.state().rival!.caught, 0);
  assert.ok(core.state().score > 0);
  assert.ok(ev.some((e) => e.type === "stealBack"));
  assert.equal(core.state().duel, null);

  const lose = createBrainRotCore({ seed: 5, rival: true });
  stealNear(lose, STEAL_BACK_RANGE * 0.5);
  lose.openDuel(12);
  lose.applyDuelOutcome("wrong");
  assert.equal(lose.state().caught, 0);
  assert.equal(lose.state().rival!.caught, 1);
  assert.ok(events(lose).some((e) => e.type === "duelLost"));
  assert.equal(lose.state().duel, null);

  const ab = createBrainRotCore({ seed: 5, rival: true });
  stealNear(ab, STEAL_BACK_RANGE * 0.5);
  ab.openDuel(13);
  ab.applyDuelOutcome("aborted");
  assert.equal(ab.state().rival!.caught, 1);
  assert.equal(ab.state().duel, null);
});

test("R6: párbaj alatt a vadász nem kap el lényt", () => {
  const core = createBrainRotCore({ seed: 5, rival: true });
  stealNear(core, STEAL_BACK_RANGE * 0.5);
  assert.equal(core.canCatch(), false);
});

test("R12: a rivális a párbaj végén csak az akkor elérhető szabad lényt lophatja el", () => {
  const core = createBrainRotCore({ seed: 3, rival: true });
  core.forceDuel();
  core.openDuel(23);
  stealNear(core, STEAL_BACK_RANGE * 0.5);
  const st = core.state();
  assert.equal(st.duel?.questionId, 23);
  assert.equal(st.rival!.caught, 1, "csak az eredeti párbaj zsákmánya");
  const prey = st.creatures.find((c) => c.active && c.state === "free")!;
  prey.x = 0.1;
  core.applyDuelOutcome("wrong");
  core.step(DT, 0.5);
  assert.equal(st.duel, null);
  assert.equal(st.rival!.caught, 1);
  assert.equal(prey.active, true);
  assert.ok(st.rival!.x < 0.5, "a rivális követi az eltávolodott lényt");
});

function fakeUi() {
  let open: QuestionPresentation | null = null;
  let n = 0;
  const ui: BrainRotQuestionUi & { openNow(): QuestionPresentation | null } = {
    frame: () => {},
    timeScale: () => (open ? BRAIN_ROT_SLOW_MO : 1),
    finished: () => false,
    finish: () => {
      open = null;
    },
    request: (_r, clock) => {
      if (open) return null;
      n += 1;
      open = { id: n, question: { key: `k${n}`, quiz: { id: "", prompt: "p", options: ["a", "b", "c", "d"], correctIndex: 0 }, source: "bank" }, isReview: false, options: [0, 1, 2, 3].map((i) => ({ label: String(i), originalIndex: i, correct: i === 0 })), windowMs: 6000, slowMo: BRAIN_ROT_SLOW_MO, startedAtSimMs: clock, reason: "trigger" };
      return open;
    },
    abort: () => {
      open = null;
    },
    canAsk: () => !open,
    active: () => open,
    pick: () => {
      open = null;
    },
    openNow: () => open,
  };
  return ui;
}

test("R2 + R4: a meghajtó kérdést kér a függő párbajhoz; nyitott párbaj alatt a világ 0,35× lassul", () => {
  const ui = fakeUi();
  const d = createBrainRotDriver({ seed: 8, questions: ui, band: () => 0.5, arenaW: 1, arenaH: 1.56, rival: true });
  stealNear(d.core, STEAL_BACK_RANGE * 0.5);
  assert.ok(d.core.state().duel);
  d.resolve();
  const p = ui.openNow();
  assert.ok(p, "a párbajhoz kérdés nyílt");
  d.core.openDuel(p!.id);
  assert.equal(d.core.state().cagesOpen, false);
  const w0 = d.core.state().worldMs;
  for (let i = 0; i < 60; i++) d.frame(DT, false);
  const grown = d.core.state().worldMs - w0;
  assert.ok(Math.abs(STEAL_BACK_SLOW_MO - 0.35) < 1e-9);
  assert.ok(grown > 300 && grown < 400, `1 s alatt ${grown.toFixed(0)} ms világidő (0,35×)`);
});

test("R7: a hash tartalmazza a párbaj állapotát", () => {
  const a = createBrainRotCore({ seed: 9, rival: true });
  const b = createBrainRotCore({ seed: 9, rival: true });
  stealNear(a, STEAL_BACK_RANGE * 0.5);
  stealNear(b, STEAL_BACK_RANGE * 0.5);
  assert.equal(a.hash(), b.hash());
  const h = a.hash();
  a.openDuel(4);
  assert.notEqual(a.hash(), h);
});

function playerDuel(seconds: number) {
  const base = createPlayerQuestionDirector({
    config: brainRotDirectorConfig(7),
    provider: {
      couponOnly: false, material: () => null, restore: () => null,
      fresh: () => bankPlayQuestion(BRAIN_ROT_GAME_ID, { id: "duel", prompt: "1 + 1?", options: ["2", "3", "4", "5"], correctIndex: 0 }),
    },
    review: createReviewQueue(null), rng: createRng(7), startBand: 0.5,
  });
  const director = paceBrainRotDirector(base, { grade: () => 7 });
  let remaining = seconds;
  const ui = createQuestionUi({
    director: () => director,
    couponSeconds: () => remaining,
    onView: () => {},
    onShow: p => driver.core.openDuel(p.id),
    onOutcome: o => driver.core.applyDuelOutcome(o.result),
  });
  const driver: ReturnType<typeof createBrainRotDriver> = createBrainRotDriver({ seed: 7, questions: ui, band: () => 0.5, rival: true, questionRoundMs: baseWindowMs });
  driver.core.forceDuel();
  driver.resolve();
  return { driver, director, ui, setRemaining: (s: number) => { remaining = s; } };
}

test("R9: a párbaj a szünet után is elfogadja a választ 14 999 ms-nál, a teljes ablak végén lejár", () => {
  for (const answer of [true, false]) {
    const { driver, ui } = playerDuel(18);
    const p = ui.active();
    assert.ok(p);
    assert.equal(driver.core.state().duel?.questionId, p.id);
    assert.equal(driver.loop.timeScale(), STEAL_BACK_SLOW_MO, "duel slow motion starts before the next frame");
    driver.frame(p.startedAtSimMs, false);
    driver.frame(3000, true);
    driver.frame(14_999, false);
    assert.equal(ui.active()?.id, p.id);
    if (answer) {
      assert.equal(ui.pick(p.options.findIndex(o => o.correct), driver.clockMs())?.result, "correct");
      assert.equal(driver.core.state().caught, 1);
    } else {
      driver.frame(p.windowMs - 15_000, false);
      assert.equal(ui.active()?.id, p.id);
      driver.frame(1, false);
      assert.equal(ui.view().lastOutcome?.result, "timeout");
      assert.equal(driver.core.state().caught, 0);
    }
  }
});

test("R10: a kuponba nem férő párbaj elmarad, a lopás megmarad és a vadász újra foghat", () => {
  for (const seconds of [16, 17]) {
    const { driver, director, ui } = playerDuel(seconds);
    assert.equal(ui.active(), null);
    assert.equal(director.stats(0).asked, 0);
    assert.equal(driver.core.state().duel, null);
    assert.equal(driver.core.state().rival?.caught, 1);
    assert.equal(driver.core.canCatch(), true);
  }
});

test("R10: a következő párbaj kuponhiány miatt sem vághatja le az előző megoldás kijelzését", () => {
  const { driver, ui, setRemaining } = playerDuel(18);
  const p = ui.active()!;
  ui.pick(p.options.findIndex(o => !o.correct), driver.clockMs());
  setRemaining(10);
  driver.core.forceDuel();
  driver.frame(20, false);
  driver.frame(1799, false);
  assert.ok(ui.view().reveal);
  driver.frame(300, false);
  assert.equal(ui.view().reveal, null);
  assert.equal(driver.core.state().duel, null);
  assert.equal(driver.core.canCatch(), true);
});
