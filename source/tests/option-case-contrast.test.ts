import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lessonSingleChoiceProblems, singleChoiceProblems } from "../shared/single-choice-check";

/**
 * STUDIO-OPCIO-NAGYBETU-DUP (docs/specs/2026-12-02-studio-opcio-nagybetu-dup.md) — measured live failures: English lessons stopped at
 * the final gate because a deliberate capitalisation distractor ("July" / "july") counted as a duplicate option. The prompts carry no
 * Hungarian spelling keyword; the item's own per-option feedback names the capital letter. Fixtures are the stored lesson blocks
 * (studio_jobs.output.lesson) of jobs 6667ebc4 (sections[9].blocks[4]) and 13964e02 (sections[9].blocks[3]).
 */
const july = {
  kind: "check", question: "Hogyan mondod: 12th July?", correctIndex: 0,
  options: ["the twelfth of July", "the twelve of July", "the twelfth of july"],
  feedbackPerOption: ["the + sorszám + of + hónap, nagy betűvel. Helyes.", "A twelve nem sorszám; twelfth kell.", "A hónap neve nagy kezdőbetűs: July."],
};
const tuesday = {
  kind: "check", question: "Melyik helyes?", correctIndex: 0,
  options: ["on Tuesday", "on tuesday", "in Tuesday"],
  feedbackPerOption: ["Nap előtt on, nagy kezdőbetű.", "A napok neve nagy kezdőbetűs.", "Nap előtt on áll."],
};

test("NAGYBETU-DUP: a betűméretet magyarázó tétel (6667ebc4, 13964e02) kis/nagybetű-változata nem ismétlődés", () => {
  assert.deepEqual(lessonSingleChoiceProblems({ sections: [{ blocks: [july, tuesday] }] }), []);
});

test("NAGYBETU-DUP: angol helyesírási kérdésforma (capital letter, spelled) betűméret-megtartó", async () => {
  const { isSpellingPrompt } = await import("../shared/option-key");
  for (const p of ["Which is written with a capital letter?", "Which word is spelled correctly?", "Which is the correct spelling?"]) assert.ok(isSpellingPrompt(p), p);
  // "capital" alone (a city) is not a spelling context.
  assert.ok(!isSpellingPrompt("What is the capital of England?"));
});

test("NAGYBETU-DUP: a betűméretet NEM magyarázó tétel betűméret-változata továbbra is ismétlődés", () => {
  const fruit = { prompt: "Melyik gyümölcs?", options: ["Alma", "alma", "Répa"], correctIndex: 0, feedbackPerOption: ["Igen, gyümölcs.", "Ez is az.", "Zöldség."] };
  assert.equal(singleChoiceProblems(fruit).length, 1);
  assert.equal(lessonSingleChoiceProblems({ sections: [{ blocks: [{ ...july, feedbackPerOption: ["Helyes.", "Tőszám.", "Rossz."] }] }] }).length, 1);
});

test("NAGYBETU-DUP: a kvízséma és az előfeldolgozó ugyanazt a kulcsot használja (a betűméret-disztraktor megmarad)", async () => {
  const { experienceQuizSchema } = await import("../shared/lesson-experience");
  const { autofixBankPacket } = await import("../server/studio/tools/bank-packet-autofix");
  const quiz = { id: "q1", sectionIndex: 0, coversConceptIds: ["c1"], question: tuesday.question, options: [...tuesday.options], correctIndex: 0,
    feedbackPerOption: [...tuesday.feedbackPerOption], intent: "recall" };
  const parsed = experienceQuizSchema.safeParse(quiz);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  const { packet } = autofixBankPacket({ methods: [], tasks: [], quiz: [structuredClone(quiz)] }, {} as never);
  assert.deepEqual((packet as { quiz: Array<{ options: string[] }> }).quiz[0]!.options, tuesday.options);
});

test("NAGYBETU-DUP: a tanítási check-blokk egyválasztós hibája a szerző-érvényesítőben javító fordulót kap, pontos utasítással", async () => {
  const { teachingChoiceProblems } = await import("../shared/single-choice-check");
  const bad = { ...july, feedbackPerOption: ["Helyes.", "Tőszám.", "Rossz."] };
  const problems = teachingChoiceProblems({ sections: [{ blocks: [] }, { blocks: [{ kind: "explain" }, bad] }] });
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /^sections\[1\]\.blocks\[1\]: /);
  assert.match(problems[0]!, /kis\/nagybetű/);
  assert.deepEqual(teachingChoiceProblems({ sections: [{ blocks: [july, tuesday] }] }), []);
  const engine = readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8");
  const validate = engine.slice(engine.indexOf("const validateLesson = "), engine.indexOf("async function shortenLesson"));
  assert.match(validate, /teachingChoiceProblems\(parsed\.data\)/);
});

test("NAGYBETU-DUP review #800: a játszhatósági szerződés ugyanazt a kulcsot használja — a betűméretet magyarázó kvíztétel játszható, a bank nem ürül", async () => {
  const { isPlayableQuestion, evaluatePlayable } = await import("../shared/game-quiz-contract");
  const item = { prompt: tuesday.question, options: [...tuesday.options], correctIndex: 0, feedbackPerOption: [...tuesday.feedbackPerOption] };
  assert.ok(evaluatePlayable(item), "cache-free path");
  assert.ok(isPlayableQuestion(item), "cached path");
  // Without a case explanation the old rule stays (not playable), and the cache notices a replaced feedback array.
  item.feedbackPerOption = ["Helyes.", "Rossz.", "Rossz."];
  assert.equal(isPlayableQuestion(item), false);
  assert.equal(isPlayableQuestion({ prompt: tuesday.question, options: [...tuesday.options], correctIndex: 0 }), false);
  // The published-bank path hands the quiz item (with its feedback) to the contract.
  const bank = readFileSync(new URL("../server/studio/canonical-quiz-bank.ts", import.meta.url), "utf8");
  assert.match(bank, /isPlayableQuestion\(\{ \.\.\.q, prompt: q\.question \}\)/);
});
