import assert from "node:assert/strict";
import test from "node:test";

import { createRng } from "../shared/game-rng";
import { REVEAL_CORRECT_MS, REVEAL_WRONG_MS, createQuestionUi } from "../client/src/game-engine/play/useQuestionDirector";
import { bankPlayQuestion, createQuestionDirector, type QuestionProvider } from "../client/src/game-engine/play/questionDirector";
import { createReviewQueue } from "../client/src/game-engine/play/reviewQueue";
import { ANSWER_ARM_MS, WATER_LOSE, createTsunamiDriver, tsunamiDirectorConfig } from "../client/src/lib/tsunami/water";

/**
 * Szökőár — a menet vége a VALÓDI úton (a kérdésre adott válasz dönti el): a lap az eredménykártyát akkor nyitja, amikor a
 * meghajtó már nem fut ÉS a kérdés-sáv lezárult (`ui.settled()`: a menet vége + nincs nyitott kérdés + nincs futó kijelzés).
 * Mért hiba (e2e „valódi érintés”, 2026-12-02): ha a menetet egy válasz zárja (rossz → a víz eléri a vonalat; jó → menedék),
 * a válasz kijelzése elindul, de a meghajtó a menet vége után már nem lépteti a kérdés-sávot — a kijelzés sosem jár le, a
 * kártya sosem nyílik.
 */

const STEP = 1000 / 60;

function setup() {
  let n = 0;
  const provider: QuestionProvider = {
    couponOnly: false,
    material: () => null,
    fresh: () => {
      n += 1;
      return bankPlayQuestion("tsunami-english", { id: `t${n}`, prompt: `Word ${n}?`, options: [`a${n}`, `b${n}`, `c${n}`, `d${n}`], correctIndex: 0 });
    },
    restore: () => null,
  };
  const director = createQuestionDirector({ config: tsunamiDirectorConfig(4), provider, review: createReviewQueue(null), rng: createRng(3), startBand: 0.4, now: () => 0 });
  let driver: ReturnType<typeof createTsunamiDriver> | null = null;
  const ui = createQuestionUi({ director: () => director, onView: () => {}, onOutcome: (o, p) => driver!.onOutcome(o, p) });
  driver = createTsunamiDriver({ seed: 1, difficulty: "easy", questions: ui });
  return { ui, driver };
}

/** Kérdést nyit, kivárja az élesítést, és visszaadja a helyes / egy rossz opció indexét. */
function openArmed(s: ReturnType<typeof setup>): { correct: number; wrong: number } {
  const p = s.ui.request("trigger", s.driver.clockMs());
  assert.ok(p, "a request kérdést nyit");
  for (let t = 0; t <= ANSWER_ARM_MS + 100 && s.driver.armedPresentationId() !== p.id; t += STEP) s.driver.frame(STEP, false);
  assert.equal(s.driver.armedPresentationId(), p.id, "a kérdés élesedett");
  const correct = p.options.findIndex((o) => o.correct);
  return { correct, wrong: correct === 0 ? 1 : 0 };
}

/** A lap menetvég-feltétele (`!core.running() && ui.settled()`) ennyi ms alatt teljesül, vagy null. */
function msUntilEnd(s: ReturnType<typeof setup>, limitMs: number): number | null {
  for (let t = 0; t <= limitMs; t += STEP) {
    if (!s.driver.core.running() && s.ui.settled()) return t;
    s.driver.frame(STEP, false);
  }
  return null;
}

test("rossz válasz zárja a menetet (a víz eléri a vonalat): a kijelzés után a kérdés-sáv lezárul — az eredménykártya nyílhat", () => {
  const s = setup();
  (s.driver.core.state() as { water: number }).water = WATER_LOSE - 2;
  const { wrong } = openArmed(s);
  s.driver.tapOption(wrong);
  assert.equal(s.driver.core.state().phase, "lost", "a rossz válasz a vonalig emelte a vizet");
  const ms = msUntilEnd(s, REVEAL_WRONG_MS + 2_000);
  assert.notEqual(ms, null, `a menet vége után ${REVEAL_WRONG_MS + 2_000} ms-on belül a kérdés-sáv lezárul (settled)`);
  assert.ok(ms! >= REVEAL_WRONG_MS - STEP, `a hibás válasz kijelzése végigfut (${ms} ms ≥ ${REVEAL_WRONG_MS} ms)`);
});

test("az utolsó jó válasz hozza a menedéket: a kijelzés után a kérdés-sáv lezárul — a győzelmi kártya nyílhat", () => {
  const s = setup();
  const st = s.driver.core.state() as { correct: number; target: number; phase: string };
  st.correct = st.target - 1;
  const { correct } = openArmed(s);
  s.driver.tapOption(correct);
  assert.equal(st.phase, "won", "az utolsó jó válasz győzelem");
  const ms = msUntilEnd(s, REVEAL_CORRECT_MS + 2_000);
  assert.notEqual(ms, null, `a győzelem után ${REVEAL_CORRECT_MS + 2_000} ms-on belül a kérdés-sáv lezárul (settled)`);
});

test("a menet vége után nem nyílik új kérdés (a kérdés-sáv léptetése a lezárásig tart, utána csendes)", () => {
  const s = setup();
  (s.driver.core.state() as { water: number }).water = WATER_LOSE - 2;
  const { wrong } = openArmed(s);
  s.driver.tapOption(wrong);
  for (let t = 0; t <= 20_000; t += STEP) s.driver.frame(STEP, false);
  assert.equal(s.ui.active(), null, "nincs nyitott kérdés a menet vége után");
  assert.equal(s.ui.view().presentation, null, "a kérdés-sáv üres");
});
