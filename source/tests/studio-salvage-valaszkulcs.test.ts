import test from "node:test";
import assert from "node:assert/strict";
import { buildLessonExperience } from "../server/studio/experience-builder";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import type { AnswerKeyCases } from "../shared/answer-key-tests";
import type { OpenTask } from "../shared/lesson-experience";

/*
 * Spec docs/specs/2026-12-09-studio-salvage-valaszkulcs.md — the REGULAR rescue path (`salvagePacket` on a packet whose
 * deterministic check names one bad item, at the last attempt or when the same issue list repeats) used to accept the rest of
 * the packet without the answer-key tests: a task whose rubric gives full points to a wrong answer reached the child.
 * PR #868 wired the same gate (`answerKeyBlockers`) into the repair-path rescue only.
 */

const lesson = () => standardFusionFixture();
/** The reviewer's leak shape (#868 E7): the task's own sample is the "misconception" probe, so the rubric cannot reject it. */
const leakyCases = (task: OpenTask): AnswerKeyCases => ({
  correct: ["teljesen más szavakkal írt válasz", "megint egészen más mondat", "harmadik eltérő felelet"],
  wrong: [{ kind: "tevhit", text: task.sample }, { kind: "temaidegen", text: "x" }],
});

/** First answer: the fixture bank plus one task whose sample fails the deterministic check; repair rounds change nothing. */
function run(blocking: (task: OpenTask) => boolean) {
  const l = lesson(), e = l.experience!;
  const first = { methods: e.methods, tasks: structuredClone(e.tasks), quiz: e.quiz, glossary: [] };
  first.tasks.push({ ...structuredClone(e.tasks[0]), id: "bad-task", q: `${e.tasks[0].q} (hibás)`, sample: "x" });
  let calls = 0;
  const keyed: string[] = [];
  const fixes: Array<{ tool: string; text: string }> = [];
  const result = buildLessonExperience(l, [], {
    call: async () => { calls++; return calls === 1 ? first : { tasks: [] }; },
    answerKeys: async (tasks: OpenTask[]) => {
      keyed.push(...tasks.map((t) => t.id));
      return new Map(tasks.filter(blocking).map((t) => [t.id, leakyCases(t)] as const));
    },
    onToolFix: (tool, list) => fixes.push(...list.map((text) => ({ tool, text }))),
  });
  return { e, result, keyed, fixes, calls: () => calls };
}

test("S1: a rendes mentés a megmentett csomagon válaszkulcs-tesztet futtat — a túl megengedő rubrikájú feladat kikerül, a gyártás nem áll meg", async () => {
  const leakyId = lesson().experience!.tasks[1].id;
  const r = run((t) => t.id === leakyId);
  const leaky = r.e.tasks[1];
  const result = await r.result;
  assert.ok(r.keyed.includes(leaky.id), `a megmentett csomag feladatai válaszkulcs-tesztet kaptak (tesztelt: ${JSON.stringify(r.keyed.slice(0, 5))})`);
  assert.equal(result.tasks.some((t) => t.q === leaky.q), false, "a túl megengedő rubrikájú feladat nem jut a gyerekhez");
  assert.equal(result.tasks.some((t) => t.q.endsWith("(hibás)")), false, "a determinisztikusan hibás feladat sem");
  assert.equal(result.tasks.length, r.e.tasks.length - 1, "csak ez az egy feladat esett ki (a csomag többi része átvéve)");
  assert.match(r.fixes.map((f) => f.text).join(" | "), new RegExp(`válaszkulcs-teszt.*${leaky.id}`), "a kivétel naplózva, a feladat megnevezésével");
});

test("S2: ha a válaszkulcs-bukott feladatok kivétele nem fér a mentő keretbe, a mentés elmarad — a hiba a válaszkulcs-leletet nevezi meg", async () => {
  const r = run(() => true);
  await assert.rejects(r.result, (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.match(message, /bankcsomagja a javító kör után sem megfelelő/, message.slice(0, 300));
    assert.match(message, /válaszkulcs-teszt: a hibás/, message.slice(0, 600));
    return true;
  });
});

test("S3: zöld válaszkulcs-teszteknél a rendes mentés változatlan (a hibás tétel kikerül, a többi átvéve)", async () => {
  const r = run(() => false);
  const result = await r.result;
  assert.equal(result.tasks.length, r.e.tasks.length);
  assert.equal(result.tasks.some((t) => t.q.endsWith("(hibás)")), false);
  assert.ok(r.fixes.some((f) => /bank-(stuck|salvage)/.test(f.tool) && /1 hibás tétel kivéve \(bad-task\)/.test(f.text)), JSON.stringify(r.fixes.map((f) => f.tool)));
});
