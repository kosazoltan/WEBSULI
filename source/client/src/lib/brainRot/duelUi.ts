import type { BrainRotEventType } from "./core";
import type { QuestionResult } from "../../game-engine/play/types";

/**
 * J5b-2 steal-back duel — page-level decisions (PR #806 review), kept pure for tests.
 */

/** The highest combo multiplier of the run: every scoring event books it — a steal-back raises the combo like a kept catch. */
export function maxMultiplierAfter(event: BrainRotEventType, multiplier: number, currentMax: number): number {
  const scoring = event === "kept" || event === "direct" || event === "stealBack";
  return scoring && multiplier > currentMax ? multiplier : currentMax;
}

/** A duel answer claims the coupon bonus exactly like a cage answer: any picked option of a non-aborted question. */
export function duelClaimsCoupon(result: QuestionResult, pickedOriginalIndex: number | null): boolean {
  return result !== "aborted" && pickedOriginalIndex !== null;
}

/** The duel question keeps its buttons until its own reveal ends (the correct target stays visible for the ≥ 1.8 s reveal). */
export function duelQuizMode(duelOpen: boolean, revealPresentationId: number | null, duelPresentationId: number | null): "buttons" | "bar" {
  if (duelOpen) return "buttons";
  return revealPresentationId !== null && revealPresentationId === duelPresentationId ? "buttons" : "bar";
}
