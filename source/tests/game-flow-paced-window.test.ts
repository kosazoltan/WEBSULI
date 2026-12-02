import assert from "node:assert/strict";
import test from "node:test";
import { createRng, seedFrom } from "../shared/game-rng";
import { createQuestionDirector, type DirectorConfig, type QuestionDirector } from "../client/src/game-engine/play/questionDirector";
import { createReviewQueue } from "../client/src/game-engine/play/reviewQueue";
import { paceBrainRotDirector } from "../client/src/lib/brainRot/pacing";
import { paceDirector } from "../client/src/lib/wordLadder/pacing";
import type { FourChoiceQuiz } from "../client/src/types/gameQuiz";

/*
 * G-5 (kanban #134, P-016): a Brain Rot és a Szólétra a director kérdését burkolja (később induló óra, hosszabb ablak). A közös
 * flow / intensity a LÁTOTT (burkolt) ablakot lássa: a látott ablak első felében adott jó válasz „gyors”.
 */

const T0 = 1_800_000_000_000;
const CONFIG: DirectorConfig = {
  gameId: "speed-quiz-math",
  optionCount: 4,
  minGapMs: 1500,
  maxGapMs: 6000,
  targetPerMin: 10,
  baseWindowMs: 4000,
  slowMo: 0.5,
  grade: 7,
};

function quiz(id: string): FourChoiceQuiz {
  return { id, prompt: `Mennyi ${id}?`, options: [`${id}-A`, `${id}-B`, `${id}-C`, `${id}-D`], correctIndex: 1 };
}

function baseDirector(): QuestionDirector {
  let k = 0;
  const review = createReviewQueue(null, { now: () => T0, rng: createRng(seedFrom("flow-ablak-rq", 1)) });
  return createQuestionDirector({
    config: CONFIG,
    provider: {
      material: () => null,
      fresh: () => {
        k += 1;
        return { key: `q${k}`, quiz: quiz(`q${k}`), source: "bank" };
      },
      restore: () => null,
    } as unknown as Parameters<typeof createQuestionDirector>[0]["provider"],
    review,
    rng: createRng(seedFrom("flow-ablak", 1)),
    startBand: 0.4,
    now: () => T0,
  });
}

const cases: { name: string; wrap: (d: QuestionDirector) => QuestionDirector }[] = [
  { name: "Brain Rot", wrap: (d) => paceBrainRotDirector(d, { grade: () => 7 }) },
  { name: "Szólétra", wrap: (d) => paceDirector(d, { grade: () => 7, tempo: () => "calm" }) },
];

for (const c of cases) {
  test(`${c.name}: a burkolt ablak első negyedében adott jó válasz „gyors” a flow-nak (az intenzitás a gyors cél felé lép)`, () => {
    const raw = baseDirector();
    const d = c.wrap(raw);
    const before = d.intensity();
    const p = d.request("rescue", 10_000);
    assert.ok(p, "van kérdés");
    const rawWindow = raw.active()!.windowMs;
    const rawStart = raw.active()!.startedAtSimMs;
    assert.ok(p!.windowMs > rawWindow || p!.startedAtSimMs > rawStart, "a burkoló módosít");
    const at = p!.startedAtSimMs + Math.floor(p!.windowMs / 4);
    // A nyers órához mérve lassú lenne (a nyers ablak felén túl) — különben a teszt nem különböztet.
    assert.ok(at - rawStart >= rawWindow * 0.5, `a nyers ablakhoz mérve lassú (${at - rawStart} ms / ${rawWindow} ms)`);
    const out = d.answer(p!.id, p!.options.findIndex((o) => o.correct), at);
    assert.equal(out?.result, "correct");
    const fastTarget = before + 0.15 * (1 - before);
    assert.ok(Math.abs(d.intensity() - fastTarget) < 1e-9, `az intenzitás ${d.intensity()} (gyors cél: ${fastTarget})`);
  });
}

test("burkoló nélkül változatlan: a nyers ablak felén túli jó válasz lassú (0,6-os cél)", () => {
  const d = baseDirector();
  const before = d.intensity();
  const p = d.request("rescue", 10_000)!;
  const out = d.answer(p.id, p.options.findIndex((o) => o.correct), p.startedAtSimMs + Math.ceil(p.windowMs * 0.6));
  assert.equal(out?.result, "correct");
  assert.ok(Math.abs(d.intensity() - (before + 0.15 * (0.6 - before))) < 1e-9, `az intenzitás ${d.intensity()}`);
});
