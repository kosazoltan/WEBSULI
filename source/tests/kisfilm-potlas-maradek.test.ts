import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { lessonSchema } from "../shared/lesson-schema";
import { CLIP_PROMPT_VERSION } from "../shared/clip-style";
import * as clips from "../server/lesson-clips";
import { CODE_CLIP_VERSION } from "../server/lesson-clips-code";

// KISFILM-POTLAS-MARADEK (docs/specs/2026-12-02-kisfilm-potlas-maradek.md): a chapter that failed twice with the CURRENT code version
// is skipped by the server (2 attempts), but the cost-capped manual backfill may give it a targeted 3rd attempt (`--max-attempts`).
const { clipTodo, eligibleSections, CLIP_MAX_ATTEMPTS } = clips;
const clipBackfillMaxAttempts = (clips as Record<string, unknown>).clipBackfillMaxAttempts as ((raw: string | undefined) => number) | undefined;

function lesson() { return lessonSchema.parse(fusionFixture()); }
function failedTwice() {
  const l = lesson();
  const [s0] = eligibleSections(l);
  return { l, row: { lessonId: "L", sectionIndex: 0, heading: s0.heading, sourceHash: s0.hash, status: "failed" as const, clip: { promptVersion: CLIP_PROMPT_VERSION, codeVersion: CODE_CLIP_VERSION }, attempts: CLIP_MAX_ATTEMPTS } };
}

test("KISFILM-POTLAS-MARADEK: a kétszer bukott (aktuális kódverziós) fejezet alapból kimarad, a pótló 3. próbája felveszi", () => {
  const { l, row } = failedTwice();
  assert.equal(clipTodo(l, [row], true).find((t) => t.sectionIndex === 0), undefined, "server default: 2 attempts");
  const todo = (clipTodo as (...a: unknown[]) => ReturnType<typeof clipTodo>)(l, [row], true, 3);
  assert.equal(todo.find((t) => t.sectionIndex === 0)?.attempts, 2, "backfill round 3: attempts continue from 2");
  const done = (clipTodo as (...a: unknown[]) => ReturnType<typeof clipTodo>)(l, [{ ...row, attempts: 3 }], true, 3);
  assert.equal(done.find((t) => t.sectionIndex === 0), undefined, "a third failure is final for --max-attempts 3");
});

test("KISFILM-POTLAS-MARADEK: a --max-attempts kapcsoló — alapérték a szerveré, csak 1–4 egész fogadható el", () => {
  assert.equal(typeof clipBackfillMaxAttempts, "function");
  assert.equal(clipBackfillMaxAttempts!(undefined), CLIP_MAX_ATTEMPTS);
  assert.equal(clipBackfillMaxAttempts!("3"), 3);
  for (const bad of ["0", "5", "2.5", "x", ""]) assert.throws(() => clipBackfillMaxAttempts!(bad), /max-attempts/);
});
