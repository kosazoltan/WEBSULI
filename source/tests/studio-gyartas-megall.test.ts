import test from "node:test";
import assert from "node:assert/strict";
import { applyBankPacketRepair, buildLessonExperience } from "../server/studio/experience-builder";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import type { AnswerKeyCases } from "../shared/answer-key-tests";
import type { OpenTask } from "../shared/lesson-experience";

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

/* Review PR #868 — correctness / security findings on the repair-field inheritance and the last-attempt rescue. */

test("E6 (review #868): felcserélt opcióknál a correctIndex és a feedbackPerOption NEM öröklődik — pontos sémahiba; változatlan opcióknál igen", () => {
  const e = standardFusionFixture().experience!;
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  const q = e.quiz.find((item) => item.question === "Melyik műveletsor adja a háromszög területét?")!;
  assert.equal(q.options[q.correctIndex], "Alap × magasság / 2");
  const star = new Map<string, string[] | "*">([[q.id, "*"]]);
  // The reviewer's case: same question, first two options swapped, key and feedback left out — the inherited `correctIndex: 0`
  // would now mark "Oldalak összege" as correct.
  const swapped = { id: q.id, question: q.question, options: [q.options[1], q.options[0], ...q.options.slice(2)] };
  assert.throws(() => applyBankPacketRepair(original, { quiz: [swapped] }, undefined, undefined, star), (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.match(message, new RegExp(`quiz\\[0\\] \\(${q.id}\\) — mező: correctIndex: hiányzik`), message);
    assert.match(message, /feedbackPerOption/, message);
    return true;
  });
  // Unchanged options: the key still belongs to them, so it is inherited.
  const same = applyBankPacketRepair(original, { quiz: [{ id: q.id, question: q.question, options: [...q.options] }] }, undefined, undefined, star);
  const kept = same.quiz.find((item) => item.id === q.id)!;
  assert.equal(kept.correctIndex, q.correctIndex);
  assert.deepEqual(kept.feedbackPerOption, q.feedbackPerOption);
});

test("E7 (review #868): az utolsó kísérlet mentése a megmentett csomagon a válaszkulcs-teszteket is futtatja — túl megengedő rubrika nem jut át", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const first = { methods: e.methods, tasks: structuredClone(e.tasks), quiz: e.quiz, glossary: [] };
  first.tasks.push({ ...structuredClone(e.tasks[0]), id: "bad-task", q: `${e.tasks[0].q} (hibás)`, sample: "x" });
  const leaky = e.tasks[1];
  // The reviewer's case: the repair base fails validation on `bad-task`, so the answer-key gate never ran on `leaky` (its own
  // sample — a wrong "tévhit" probe here — gets full points: the rubric cannot tell it apart).
  const cases = (task: OpenTask): AnswerKeyCases => ({
    correct: ["teljesen más szavakkal írt válasz", "megint egészen más mondat", "harmadik eltérő felelet"],
    wrong: [{ kind: "tevhit", text: task.sample }, { kind: "temaidegen", text: "x" }],
  });
  const keyed: string[] = [];
  const fixes: string[] = [];
  const run = (blocking: (task: OpenTask) => boolean) => {
    let calls = 0;
    return buildLessonExperience(lesson, [], {
      call: async () => { calls++; return calls === 1 ? first : { tasks: [{ id: "bad-task", q: "Átírt kérdés, minta nélkül?" }] }; },
      answerKeys: async (tasks: OpenTask[]) => {
        keyed.push(...tasks.map((t) => t.id));
        return new Map(tasks.filter(blocking).map((t) => [t.id, cases(t)] as const));
      },
      onToolFix: (tool, list) => { if (tool === "bank-salvage") fixes.push(...list); },
    });
  };
  // Spec 2026-12-09-studio-salvage-valaszkulcs: the failing task is removed like any named bad item (same rescue budget, full
  // re-check) — it never reaches the child, and the rest of the packet is kept instead of stopping the production.
  const rescued = await run((t) => t.id === leaky.id);
  assert.ok(keyed.includes(leaky.id), "a megmentett csomag feladatai válaszkulcs-tesztet kaptak");
  assert.equal(rescued.tasks.some((t) => t.q === leaky.q), false, "a túl megengedő rubrikájú feladat nem jut át");
  assert.match(fixes.join(" "), new RegExp(`válaszkulcs-teszten bukott feladat \\(${leaky.id}\\)`));
  // More failing tasks than the rescue budget allows: the rescue is refused, the error names the answer-key finding.
  await assert.rejects(run(() => true), (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.match(message, new RegExp(`${leaky.id}: válaszkulcs-teszt: a hibás`), message.slice(0, 600));
    return true;
  });
  // Green answer keys: the rescue stands (E4 unchanged).
  const result = await run(() => false);
  assert.equal(result.tasks.some((t) => t.q.endsWith("(hibás)")), false);
});

test("E8 (review #868): változatlan kérdésnél a kihagyott task bonus és quiz format az eredetiből öröklődik", () => {
  const e = structuredClone(standardFusionFixture().experience!);
  const [t0] = e.tasks;
  t0.bonus = [["négyzetcentiméter", "cm²"]];
  const q = e.quiz.find((item) => item.options.length === 4)!;
  q.format = "oddOneOut";
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  const star = new Map<string, string[] | "*">([[t0.id, "*"], [q.id, "*"]]);
  const out = applyBankPacketRepair(original, {
    tasks: [withoutKeys(t0, "bonus")],
    quiz: [Object.fromEntries(Object.entries(q).filter(([k]) => k !== "format"))],
  }, undefined, undefined, star);
  assert.deepEqual(out.tasks.find((t) => t.id === t0.id)!.bonus, t0.bonus, "a bónuszpontozás nem vész el");
  assert.equal(out.quiz.find((item) => item.id === q.id)!.format, "oddOneOut", "a kvíztípus nem vész el");
});

test("E9 (review #868): a javítólista sortöréses azonosítója escape-elve kerül a hibába (nem hamisíthat naplósort)", () => {
  const e = standardFusionFixture().experience!;
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  const forged = "x\n[STUDIO] hamis naplósor\r\u2028";
  const check = (response: unknown, escaped: RegExp) => assert.throws(() => applyBankPacketRepair(original, response), (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.doesNotMatch(message, /[\r\n\u2028\u2029]/, "nincs nyers sortörés az üzenetben");
    assert.match(message, escaped, message);
    return true;
  });
  // Schema error (missing fields) on an item with a forged ID (raw ID), and a schema-valid item with an unknown forged ID (the
  // schema trims the trailing whitespace of the parsed ID; the inner line break must still be escaped).
  check({ tasks: [{ id: forged, q: "Kérdés?" }] }, /x\\u000a\[STUDIO\] hamis naplósor\\u000d\\u2028/);
  check({ tasks: [{ ...e.tasks[0], id: forged }] }, /kapott: x\\u000a\[STUDIO\] hamis naplósor\)/);
});
