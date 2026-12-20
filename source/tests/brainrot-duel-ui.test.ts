import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { duelQuizMode, duelClaimsCoupon, maxMultiplierAfter } from "../client/src/lib/brainRot/duelUi";

/* PR #806 review (12-11): the steal-back duel (J5b-2) — max combo booked on stealBack, coupon bonus for a duel answer, buttons kept
   during the duel's reveal. */
test("review #806: stealBack books the highest combo multiplier like kept / direct", () => {
  assert.equal(maxMultiplierAfter("stealBack", 4, 3), 4);
  assert.equal(maxMultiplierAfter("kept", 2, 3), 3);
  assert.equal(maxMultiplierAfter("lost", 4, 3), 3, "a non-scoring event does not raise the maximum");
});

test("review #806: a duel answer claims the coupon bonus like a cage answer — an aborted one does not", () => {
  assert.equal(duelClaimsCoupon("correct", 2), true);
  assert.equal(duelClaimsCoupon("wrong", 1), true, "the bonus is per answered lesson question, like the cage branch");
  assert.equal(duelClaimsCoupon("aborted", 2), false);
  assert.equal(duelClaimsCoupon("timeout", null), false, "nothing picked");
});

test("review #806: the duel stays in buttons mode until its reveal ends", () => {
  assert.equal(duelQuizMode(true, null, null), "buttons");
  assert.equal(duelQuizMode(false, 7, 7), "buttons", "the duel's own reveal keeps the buttons (correct target visible)");
  assert.equal(duelQuizMode(false, null, 7), "bar", "reveal over");
  assert.equal(duelQuizMode(false, 8, 7), "bar", "a cage question's reveal");
  const page = readFileSync(new URL("../client/src/pages/BrainRotSteal.tsx", import.meta.url), "utf8");
  assert.match(page, /mode=\{duelQuizMode\(/);
  assert.match(page, /duelClaimsCoupon\(/);
  assert.match(page, /maxMultiplierAfter\(/);
});
