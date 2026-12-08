import test from "node:test";
import assert from "node:assert/strict";
import { applyBankPacketRepair, buildLessonExperience } from "../server/studio/experience-builder";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";

/*
 * Spec docs/specs/2026-12-08-studio-gyartas-megall.md — a production must not stop because a repair-mode patch item omits a
 * structural field that the program can take from the original item with the same ID (measured: job 045bb22c, 2026-12-08,
 * section 5: the repair patch `tasks[2]` had no `mode`; attempts 2 and 4 died on the patch schema, the run stopped).
 */

type Task = ReturnType<typeof standardFusionFixture>["experience"] extends infer E ? E extends { tasks: Array<infer T> } ? T : never : never;
const withoutKeys = (task: Task, ...keys: string[]) => Object.fromEntries(Object.entries(task).filter(([k]) => !keys.includes(k)));

test("E1: a javítólista feladatából hiányzó mode az azonos ID-jú eredeti tételből öröklődik — a gyártás nem áll meg (mért eset, 045bb22c)", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const first = { methods: e.methods, tasks: structuredClone(e.tasks), quiz: e.quiz, glossary: [] };
  // Content issue on the first task (rubric/sample mismatch) → targeted repair mode with field permissions on that task.
  first.tasks[0].sample = "Az alap és a magasság szorzata.";
  const users: string[] = [];
  const result = await buildLessonExperience(lesson, [], { call: async (_system, user) => {
    users.push(user);
    if (users.length === 1) return first;
    // Anonymised shape of the measured model output: the repaired task is returned without its `mode` field.
    return { tasks: [withoutKeys(e.tasks[0], "mode")] };
  } });
  assert.equal(users.length, 2, "egy javító kör elég (a hiányzó mezőt a program pótolja, nem kér új kört)");
  assert.match(users[1], /JAVÍTÁSI MÓD/);
  assert.equal(result.tasks[0].mode, e.tasks[0].mode, "a mode az eredeti tételből öröklődött");
  assert.equal(result.tasks[0].sample, e.tasks[0].sample, "a javítás érvényesült");
});

test("E2: mezőszintű jogosultságnál (változatlan kérdés) minden hiányzó kötelező mező az eredetiből öröklődik", () => {
  const e = standardFusionFixture().experience!;
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  const [t0] = e.tasks;
  const perms = new Map<string, string[] | "*">([[t0.id, ["sample", "required"]]]);
  const fixes: string[] = [];
  const out = applyBankPacketRepair(original, { tasks: [{ id: t0.id, required: t0.required, sample: `${t0.sample} Bővítve.` }] }, undefined, undefined, perms, (m) => fixes.push(m));
  assert.equal(out.tasks[0].sample, `${t0.sample} Bővítve.`);
  assert.deepEqual({ ...out.tasks[0], sample: t0.sample }, { ...t0 }, "a többi mező az eredeti");
  assert.match(fixes.join(" "), new RegExp(`${t0.id}: hiányzó mező\\(k\\) az eredeti tételből`));
});

test("E3: átírt kérdésnél csak a szerkezeti mezők öröklődnek; hiányzó tartalmi mező pontos, olvasható hibát ad (ID + mező), nem nyers Zod-JSON-t", () => {
  const e = standardFusionFixture().experience!;
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  const [t0] = e.tasks;
  const star = new Map<string, string[] | "*">([[t0.id, "*"]]);
  // Rewritten question with its own rubric and sample, but no mode / minWords → structural fields inherited.
  const rewritten = { ...withoutKeys(t0, "mode", "minWords", "needsSentence", "sectionIndex", "coversConceptIds"), q: "Egészen új kérdés a területről?" };
  const out = applyBankPacketRepair(original, { tasks: [rewritten] }, undefined, undefined, star);
  assert.equal(out.tasks[0].q, "Egészen új kérdés a területről?");
  assert.equal(out.tasks[0].mode, t0.mode);
  assert.equal(out.tasks[0].minWords, t0.minWords);
  // Rewritten question WITHOUT a sample: the old sample belongs to the old question — never inherited.
  const noSample = withoutKeys({ ...t0, q: "Egészen új kérdés a területről?" } as Task, "sample");
  assert.throws(() => applyBankPacketRepair(original, { tasks: [noSample] }, undefined, undefined, star), (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.doesNotMatch(message, /^\s*\[/, "nem nyers Zod-JSON");
    assert.match(message, new RegExp(`tasks\\[0\\] \\(${t0.id}\\)`), message);
    assert.match(message, /sample/);
    return true;
  });
});

test("E4: az utolsó kísérlet javítólistája sem érvényes → a mentő kivétel a meglévő csomagon fut (a hibás tétel kikerül), nem áll meg a gyártás", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const first = { methods: e.methods, tasks: structuredClone(e.tasks), quiz: e.quiz, glossary: [] };
  first.tasks.push({ ...structuredClone(e.tasks[0]), id: "bad-task", q: `${e.tasks[0].q} (hibás)`, sample: "x" });
  let calls = 0;
  const fixes: string[] = [];
  const result = await buildLessonExperience(lesson, [], {
    call: async () => { calls++; return calls === 1 ? first : { tasks: [{ id: "bad-task", q: "Átírt kérdés, minta nélkül?" }] }; },
    onToolFix: (tool, list) => { if (tool === "bank-salvage") fixes.push(...list); },
  });
  assert.equal(result.tasks.some((t) => t.id.endsWith("bad-task") || t.q.endsWith("(hibás)")), false, "a hibás feladat nem jut a gyerekhez");
  assert.equal(calls, 4, "a mentő (utolsó) kísérletig jut, ott a javítási alapon fut a kivétel");
  assert.match(fixes.join(" "), /javítólistája nem illeszthető — a javítási alapból 1 hibás tétel kivéve \(bad-task\)/);
});
