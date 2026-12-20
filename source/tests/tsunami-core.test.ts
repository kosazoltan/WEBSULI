import assert from "node:assert/strict";
import test from "node:test";

import { MIN_GAME_ANSWER_MS } from "../shared/game-answer-time";
import { createRng } from "../shared/game-rng";
import { bankPlayQuestion, createPlayerQuestionDirector } from "../client/src/game-engine/play/questionDirector";
import { createQuestionUi } from "../client/src/game-engine/play/questionUi";
import { createReviewQueue } from "../client/src/game-engine/play/reviewQueue";
import { createFixedLoop } from "../client/src/game-engine/play/loop";
import { paceTsunamiDirector, tsunamiFrameMs, tsunamiWindowMs } from "../client/src/lib/tsunami/pacing";
import { ANSWER_ARM_MS, WATER_LOSE, createTsunamiDriver, tsunamiDirectorConfig } from "../client/src/lib/tsunami/water";

// A kapus pálya helyett a víz és a négy válaszgomb mellett mérjük a #906 válaszidejét.
function setup(prompt: string, seconds?: number) {
  const base = createPlayerQuestionDirector({
    config: tsunamiDirectorConfig(4),
    provider: {
      couponOnly: false,
      material: () => null,
      fresh: () => bankPlayQuestion("tsunami-english", { id: "time", prompt, options: ["5", "6", "7", "8"], correctIndex: 0 }),
      restore: () => null,
    },
    review: createReviewQueue(null),
    rng: createRng(7),
    startBand: 0.5,
  });
  const director = paceTsunamiDirector(base, { grade: () => 4 });
  let visibleId: number | null = null;
  const ui = createQuestionUi({
    director: () => director,
    couponSeconds: () => seconds,
    couponExtraMs: () => 1000,
    onView: () => {},
    onOutcome: (o, p) => driver.onOutcome(o, p),
  });
  const driver: ReturnType<typeof createTsunamiDriver> = createTsunamiDriver({ seed: 7, difficulty: "hard", questions: ui, armedVisible: id => id === visibleId });
  return { driver, director, ui, show: (id: number) => { visibleId = id; } };
}

const short = "Mennyi 2 + 3?";
const long = "Három almát és még két almát kapott Anna a piacon. Hány almát kapott összesen?";

test("Az éles gomboktól legalább 15 másodperc marad a víz határán és szünet után is", () => {
  for (const prompt of [short, long]) {
    for (const answer of [true, false]) {
      const { driver, ui, show } = setup(prompt);
      const p = ui.request("trigger", 0);
      assert.ok(p);
      assert.ok(p.windowMs - ANSWER_ARM_MS >= MIN_GAME_ANSWER_MS);
      if (prompt === long) assert.ok(p.windowMs > 20_000);
      const st = driver.core.state();
      (st as { water: number }).water = WATER_LOSE - 0.001;
      show(p.id + 1);
      for (let i = 0; i < 6; i++) driver.frame(250, false);
      assert.equal(st.water, WATER_LOSE);
      assert.equal(st.phase, "run");
      assert.equal(driver.armedPresentationId(), p.id);
      show(p.id);
      driver.frame(200, false);
      assert.equal(driver.clockMs(), ANSWER_ARM_MS);
      driver.frame(2_000, true);
      driver.frame(MIN_GAME_ANSWER_MS - 1, false);
      assert.equal(ui.active()?.id, p.id);
      driver.frame(p.windowMs - ANSWER_ARM_MS - MIN_GAME_ANSWER_MS, false);
      assert.equal(ui.active()?.id, p.id, "a hosszabb ablak utolsó ezredmásodperce is megmarad");
      if (answer) {
        assert.equal(driver.tapOption(p.options.findIndex(o => o.correct))?.result, "correct");
        assert.ok(st.water < WATER_LOSE);
        assert.equal(st.phase, "run");
      } else {
        driver.frame(1, false);
        assert.equal(ui.view().lastOutcome?.result, "timeout");
        assert.equal(st.phase, "lost");
      }
    }
  }
});

test("Kuponnál a végleges olvasási idő és a megjelenítési tartalék is férjen bele", () => {
  for (const scheduled of [true, false]) {
    for (const [prompt, seconds, fits] of [[short, 17, false], [short, 18, true], [long, 18, false], [long, 40, true]] as const) {
      const { director, ui } = setup(prompt, seconds);
      if (scheduled) ui.frame(10_000, { calm: true });
      else ui.request("trigger", 10_000);
      assert.equal(!!ui.active(), fits);
      assert.equal(director.stats(10_000).asked, fits ? 1 : 0);
    }
  }
  assert.equal(tsunamiWindowMs(short, ["a", "b", "c", "d"], 4, 45_000), 45_000);
});

test("Lassú képkockán az elrendezés órája is a fix hurok teljes idejét számolja", () => {
  const loop = createFixedLoop(() => {});
  loop.frame(0);
  let measured = 0;
  let now = 0;
  for (const gap of [...Array<number>(8).fill(125), 900]) {
    const frame = tsunamiFrameMs(now, now + gap);
    now += gap;
    loop.frame(now);
    measured += frame;
    // A páratlan 125 ms-os képkocka fél lépést még az akkumulátorban hagy.
    if (now >= 1000) assert.equal(measured, Math.round(loop.simTimeMs()));
  }
  assert.equal(measured, 1250);
  assert.equal(tsunamiFrameMs(null, 500), 0);
  assert.equal(tsunamiFrameMs(200, 150), 0);
});
