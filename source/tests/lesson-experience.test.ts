import { test } from "node:test";
import assert from "node:assert/strict";
import { fusionFixture, compactFusionFixture, standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { experienceSchema, experienceTheme, publicationBankProblems, METHOD_KINDS, LESSON_BANK_RESERVE, LESSON_BANK_SIZES } from "../shared/lesson-experience";
import { evaluateOpenAnswer, missingAnswerConcepts, normalizeAnswer, sampleIds, sampleTaskIds, scoreSummary } from "../shared/lesson-experience-score";
import { experienceProblems } from "../shared/lesson-experience-validation";
import { lessonSchema } from "../shared/lesson-schema";
import { applyBankPacketRepair, buildLessonExperience, resolveBankReview, type ExperienceCheckpoint, PACKET_ATTEMPTS, PACKET_RESCUE_ATTEMPTS, RetryableBankCallError, quizCorrectIndexProblems } from "../server/studio/experience-builder";
import { exportQuizItemsFromChecks } from "../server/studio/quiz-export";
import { planLessonBank, bankUnitQuota } from "../shared/lesson-bank-plan";

test("mandatory 7.4 minimum: each independent deficit blocks publication, old readers survive", () => {
  const e = standardFusionFixture().experience!;
  assert.deepEqual(publicationBankProblems(e), []);
  assert.equal(experienceSchema.safeParse(e).success, true);
  for (const bad of [
    { ...e, tasks: e.tasks.slice(0, 44) }, { ...e, quiz: e.quiz.slice(0, 74) },
    ...METHOD_KINDS.map(kind => ({ ...e, methods: e.methods.filter(m => m.kind !== kind) })),
    { ...e, methods: e.methods.slice(0, -1) },
    { ...e, bankPlan: { ...e.bankPlan!, taskRound: 5 } },
    { ...e, bankPlan: { ...e.bankPlan!, quizRound: 10 } },
  ]) { assert.equal(experienceSchema.safeParse(bad).success, false); assert.ok(publicationBankProblems(bad).length); }
  assert.equal(experienceSchema.safeParse(compactFusionFixture().experience).success, true);
  assert.ok(publicationBankProblems(compactFusionFixture().experience!).length);
  for (const classroom of [0, 1, 2, 4, 6, 8, 12]) {
    const plan = planLessonBank({ ...standardFusionFixture(), classroom });
    assert.equal(plan.taskRound, 15); assert.equal(plan.quizRound, 25);
  }
});

test("packet quotas collectively meet the complete minimum across small and large sources", () => {
  for (const size of [1, 2, 3, 6, 11, 40, 80]) {
    const plan = { units: Array.from({ length: size }, (_, sectionIndex) => ({ sectionIndex, conceptIds: ["one", "two"] })), taskRound: 15, quizRound: 25 };
    const quotas = plan.units.map((_, i) => bankUnitQuota(plan, i));
    assert.ok(quotas.reduce((n, q) => n + q.taskCount, 0) >= 45);
    assert.ok(quotas.reduce((n, q) => n + q.quizCount, 0) >= 75);
    assert.equal(new Set(quotas.flatMap(q => q.methodKinds)).size, 10);
    assert.ok(quotas.flatMap(q => q.methodKinds).filter(k => k === "gate").length >= 2);
    assert.ok(quotas.every(q => new Set(q.methodKinds).size >= 2));
  }
});

test("two gate IDs cannot stand in for two distinct questions", () => {
  const e = standardFusionFixture().experience!;
  const gates = e.methods.filter(m => m.kind === "gate");
  gates[1].prompt = ` ${gates[0].prompt.toLocaleUpperCase("hu")}! `;
  assert.match(publicationBankProblems(e).join(";"), /Ismétlődő kapukérdés/);
  assert.equal(experienceSchema.safeParse(e).success, false);
});

test("new lesson banks require independently at least 15 text tasks and 15 quizzes", () => {
  const e = compactFusionFixture().experience!;
  assert.equal(experienceSchema.safeParse(e).success, true);
  for (const bank of ["tasks", "quiz"] as const) {
    assert.equal(experienceSchema.safeParse({ ...e, [bank]: e[bank].slice(0, 14) }).success, false);
  }
  const previous = { ...e, version: "fusion-7.4-2", tasks: e.tasks.slice(0, 2), quiz: e.quiz.slice(0, 2), bankPlan: { ...e.bankPlan!, taskRound: 2, quizRound: 2 } };
  assert.equal(experienceSchema.safeParse(previous).success, true, "existing small lessons remain readable");
  const old = compactFusionFixture();
  old.experience = experienceSchema.parse(previous);
  assert.deepEqual(experienceProblems(old), []);
  const teaching = old.sections[0].blocks.find(b => b.kind === "explain")!;
  if (teaching.kind === "explain") teaching.coversConceptIds.push("uncovered");
  assert.ok(experienceProblems(old).some(p => p.includes("bankterv")), "old bank coverage remains enforced");
});

test("oral-heavy banks still fill short and complete scored task rounds", () => {
  const bank = compactFusionFixture().experience!.tasks.map((t, i) => ({ ...t, mode: i === 1 ? "written" as const : "oral" as const }));
  for (const count of [3, 5, 15]) {
    const ids = sampleTaskIds(bank, count, () => 0.5);
    assert.equal(ids.length, count);
    assert.equal(new Set(ids).size, count);
  }
  assert.deepEqual(new Set(sampleTaskIds(bank, 15)), new Set(bank.map(t => t.id)));
});

test("legacy lessons survive; new banks retain their data and reject incomplete/duplicate content", () => {
  const lesson = fusionFixture();
  assert.ok(lessonSchema.safeParse({ ...lesson, experience: undefined }).success);
  assert.equal(lessonSchema.parse(lesson).experience?.quiz.length, 75);
  assert.deepEqual(experienceProblems(lesson), []);
  assert.equal(experienceSchema.safeParse({ ...lesson.experience, tasks: lesson.experience!.tasks.slice(1) }).success, false);
  const repeated = structuredClone(lesson.experience!); repeated.quiz[1] = repeated.quiz[0];
  assert.equal(experienceSchema.safeParse(repeated).success, false);
  const duplicateChoices = structuredClone(lesson.experience!); duplicateChoices.methods.find(m => m.kind === "gate")!.options = ["A", "A"];
  assert.equal(experienceSchema.safeParse(duplicateChoices).success, false);
});
test("rubric gives empty/wrong/keyword/typo/synonym answers their actual grade", () => {
  const task = { ...fusionFixture().experience!.tasks[0], required: [["magasság", "magassága"], ["merőleges"]], sample: "A magasság merőleges az alapra, mert így mérjük a távolságot.", minWords: 2, needsSentence: true };
  assert.equal(evaluateOpenAnswer("", task).score, 0);
  assert.equal(evaluateOpenAnswer("kék bicikli", task).score, 0);
  assert.equal(evaluateOpenAnswer("magasság merőleges", task).score, .5);
  assert.equal(evaluateOpenAnswer(task.sample, task).score, 1);
  assert.equal(evaluateOpenAnswer("A magassag meröleges az alapra, mert így mérjük a távolságot.", task).score, 1);
  assert.equal(evaluateOpenAnswer("A magasság nem merőleges az alapra, mert így mérjük a távolságot.", task).score, .5);
  assert.equal(evaluateOpenAnswer("40 cm²", fusionFixture().experience!.tasks[0]).score, 0);
  const inflected = { ...task, required: [["egységesít"], ["alap"]], sample: "Az alaphoz egységesítjük a mértékegységet, mert így számolhatunk." };
  assert.equal(evaluateOpenAnswer(inflected.sample, inflected).score, 1);
  assert.equal(evaluateOpenAnswer("alap egységesít", inflected).score, .5);
  assert.equal(evaluateOpenAnswer("kalap a fejeden", inflected).score, 0);
});
test("bindings must refer to teaching; each sample passes; real bank exported to games", () => {
  const lesson = fusionFixture();
  lesson.experience!.tasks[0].coversConceptIds = ["invented"];
  assert.match(experienceProblems(lesson).join(" "), /nem tanítja/);
  assert.equal(exportQuizItemsFromChecks(fusionFixture(), "block-craft-quiz").length, 75);
});
test("numeric grading keeps sign and decimal precision; oral practice is always sampled", () => {
  const task = { ...fusionFixture().experience!.tasks[0], required: [["4.5"]], sample: "4.5 cm²" };
  assert.equal(evaluateOpenAnswer("4,5 cm²", task).score, 1);
  for (const answer of ["-4.5", "−4,5", "4 5", "45"]) assert.equal(evaluateOpenAnswer(answer, task).score, 0, answer);
  assert.equal(normalizeAnswer("+4,5"), "4.5");
  const bank = fusionFixture().experience!.tasks;
  for (const random of [() => 0, () => .5, () => .9999]) {
    const ids = sampleTaskIds(bank, 15, random);
    assert.equal(new Set(ids).size, 15);
    assert.ok(bank.filter(t => ids.includes(t.id) && t.mode === "oral").length >= 2);
  }
});
test("sampling has no duplicates; half points and grade thresholds are exact; themes vary", () => {
  assert.equal(new Set(sampleIds(fusionFixture().experience!.quiz, 25)).size, 25);
  assert.deepEqual(scoreSummary(13.5, 15), { points: 13.5, total: 15, percent: 90, grade: 5, label: "Jeles" });
  assert.equal(scoreSummary(0, 0).percent, 0);
  assert.ok(new Set(Array.from({ length: 20 }, (_, i) => experienceTheme(`Téma ${i}`))).size >= 4);
});
test("builder uses one coverage packet for a small source, retains evidence and resumes without paid repeats", async () => {
  const lesson = standardFusionFixture(); const e = lesson.experience!;
  let calls = 0; let checkpoint: ExperienceCheckpoint | undefined;
  const parts = [{ methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] }];
  const concepts = [{ localId: "area", term: "Terület", definition: "A szorzat fele", quote: "T = a · m / 2", examWeight: "core" as const }];
  const actual = await buildLessonExperience(lesson, concepts, { call: async (system) => { assert.ok(system.includes(concepts[0].quote)); assert.ok(system.includes(concepts[0].definition)); return parts[calls++]; }, save: async cp => { checkpoint = structuredClone(cp); } });
  // Spec 2026-10-04-bank-tartalek-es-elojel: a csomag a tartalékos darabszámmal fogadható el; Tételgyár T1 (D1): a tartalék 130%, a konstansból.
  assert.equal(calls, 1); assert.equal(actual.tasks.length, LESSON_BANK_SIZES.tasks + LESSON_BANK_RESERVE.tasks);
  assert.equal(actual.quiz.length, LESSON_BANK_SIZES.quiz + LESSON_BANK_RESERVE.quiz); assert.equal(actual.quiz[1].options.length, 4);
  await buildLessonExperience(lesson, concepts, { checkpoint, call: async () => { throw new Error("cache miss"); } });
  const reused = await buildLessonExperience(lesson, concepts, { previous: actual, call: async () => { throw new Error("unchanged packet rewritten"); } });
  assert.deepEqual(reused.quiz, actual.quiz);
});

test("initial bank prompt explains all required groups and freely chosen examples before a lektor repair", async () => {
  const lesson = standardFusionFixture(); const packet = lesson.experience!;
  let received = "";
  await buildLessonExperience(lesson, [{ localId: "area", examWeight: "core" }], {
    call: async (_system, user) => { received = user; return packet; },
  });
  assert.match(received, /csoportok között ÉS/);
  assert.match(received, /csoporton belül VAGY/);
  assert.match(received, /tetszőleges.*péld/);
});

test("compact bank enforces every taught concept, intent, oral/written mode and valid four-choice index", () => {
  const lesson = compactFusionFixture();
  assert.deepEqual(experienceProblems(lesson), []);
  const missingIntent = structuredClone(lesson.experience!); missingIntent.quiz[1].intent = "recall";
  assert.equal(experienceSchema.safeParse(missingIntent).success, false);
  const missingOral = structuredClone(lesson.experience!); missingOral.tasks[0].mode = "written";
  assert.equal(experienceSchema.safeParse(missingOral).success, false);
  const invalidIndex = structuredClone(lesson.experience!); invalidIndex.quiz[0].correctIndex = 3;
  assert.equal(experienceSchema.safeParse(invalidIndex).success, false);
  const incompletePlan = structuredClone(lesson); incompletePlan.sections[0].blocks.push({ kind: "explain", text: "A kerület az oldalak összege.", depth: "core", readAloud: false, coversConceptIds: ["perimeter"] });
  assert.match(experienceProblems(incompletePlan).join(" "), /összes fogalmat/);
});
test("bad bank gets a targeted retry then fails closed", async () => {
  let calls = 0;
  const attempts: number[] = [];
  // Mérve (4. mérés, run a9a4f683): 3 csomag tartalékra/mentőkörre ment, de a bukott kísérletek oka csak
  // ujjlenyomatként maradt meg — a hívó a szöveges okot is megkapja (a runner WARN-nal naplózza).
  const failures: Array<{ sectionIndex: number; attempt: number; reason: string }> = [];
  await assert.rejects(buildLessonExperience(fusionFixture(), [], { call: async (_system, user, attempt) => { attempts.push(attempt); if (++calls === 2) assert.match(user, /előző válasz hibái/); return {}; },
    onAttemptFailure: (sectionIndex, attempt, reason) => failures.push({ sectionIndex, attempt, reason }) }), /javító kör után/);
  assert.deepEqual(failures.map(f => [f.sectionIndex, f.attempt]), [[0, 0], [0, 1], [0, 2], [0, PACKET_ATTEMPTS]]);
  assert.ok(failures.every(f => f.reason.length > 0), "minden bukott kísérletnek van szöveges oka");
  // Spec 2026-09-19: initial + two repairs per packet on the cheap model, then ONE rescue attempt
  // (the caller routes attempt === PACKET_ATTEMPTS to the strong model), then fail closed.
  assert.equal(calls, PACKET_ATTEMPTS + PACKET_RESCUE_ATTEMPTS);
  assert.deepEqual(attempts, [0, 1, 2, PACKET_ATTEMPTS]);
});

test("mért hiba 2026-09-19 (run 45233b4b): a szolgáltatói/hossz-hiba bukott kísérlet, nem a futás vége", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const attempts: number[] = [];
  const result = await buildLessonExperience(lesson, [], { call: async (_s, user, attempt) => {
    attempts.push(attempt);
    if (attempt === 0) throw new RetryableBankCallError("a válasz elérte a hosszkorlátot; csonka eredmény nem használható");
    assert.match(user, /A modellhívás hibázott: .*hosszkorlát/);
    return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  } });
  assert.deepEqual(attempts, [0, 1]);
  assert.equal(result.tasks.length, e.tasks.length);
  // Every attempt fails on model output → fail closed with the last cause attached.
  await assert.rejects(buildLessonExperience(lesson, [], { call: async () => { throw new RetryableBankCallError("csonka"); } }),
    (err: unknown) => err instanceof Error && /javító kör után/.test(err.message) && err.cause instanceof RetryableBankCallError);
  // A provider outage is NOT retried: it propagates unchanged (explicit bank resume handles it).
  let calls = 0;
  await assert.rejects(buildLessonExperience(lesson, [], { call: async () => { calls++; throw new Error("[xAI] Request timed out"); } }), /Request timed out/);
  assert.equal(calls, 1);
});

test("mérve run 5 (quiz.62): a correctIndex és a magyarázat számbeli ellentmondása kódból bukik, a lektor előtt", () => {
  const base = { id: "q1", sectionIndex: 0, coversConceptIds: ["c"], question: "Mennyi 30+3·6–12:4?", options: ["43", "45", "48"], feedbackPerOption: ["Nem: előbb szorzás és osztás.", "Helyes: 30+18–3 = 45.", "Nem."] };
  assert.deepEqual(quizCorrectIndexProblems([{ ...base, correctIndex: 1 }]), [], "helyes jelölés");
  const wrong = quizCorrectIndexProblems([{ ...base, correctIndex: 0, feedbackPerOption: ["Helyes: 30+18–3 = 45.", "Nem.", "Nem."] }]);
  assert.equal(wrong.length, 1); assert.match(wrong[0], /43 opciót jelöli.*45/);
  assert.deepEqual(quizCorrectIndexProblems([{ ...base, options: ["szorzás", "osztás", "összeadás"], correctIndex: 0, feedbackPerOption: ["Helyes, 45.", "Nem", "Nem"] }]), [], "szöveges opcióknál nincs ítélet");
  assert.deepEqual(quizCorrectIndexProblems([{ ...base, correctIndex: 0, feedbackPerOption: ["Helyes: a végeredmény 43, mert 30+18–3 lépésben 45 helyett…", "Nem.", "Nem."] }]), [], "ha a saját számát is említi, nincs ellentmondás");
  // Mérve run 7 (job 1d5ee08b): egy HIBÁS opció indoklása jogosan nevezi meg a helyes értéket
  // („27 helyett 10") — ez NEM ellentmondás; a minden-opciós szabály hamis pozitívval ölte meg a csomagot.
  assert.deepEqual(quizCorrectIndexProblems([{ ...base, options: ["27", "10", "45"], correctIndex: 1, feedbackPerOption: ["Nem: 27 helyett a helyes 10, mert előbb osztunk.", "Helyes: 10.", "Nem: 45 túl sok, a helyes 10."] }]), []);
});

test("biztonsági szelep (regresszió 94a5ccf9): aritmetikai gyanú egyedül nem ölheti meg a csomagot — az utolsó kísérletnél figyelmeztetéssel átmegy", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const suspicious = { methods: e.methods, tasks: e.tasks.map((t, i) => (i === 0 ? { ...t, q: t.q + " Egy tanuló ezt írta: 5 + 5 = 11." } : t)), quiz: e.quiz, glossary: [] };
  const attempts: number[] = []; const warnings: string[] = [];
  const result = await buildLessonExperience(lesson, [], { call: async (_s, user, attempt) => { attempts.push(attempt); if (attempt > 0) assert.match(user, /hibás számítás/); return suspicious; }, onToolFix: (tool, fixes) => { if (tool === "arithmetic-claims") warnings.push(...fixes); } });
  assert.deepEqual(attempts, [0, 1, 2, 3], "javító körök után az utolsó kísérlet átengedi");
  assert.equal(result.tasks.length, e.tasks.length);
  assert.ok(warnings.some(w => /átengedve.*5 \+ 5 = 11/.test(w)), warnings.join(" | "));
});

test("spec 2026-09-19: párhuzamos csomagépítés — egyszerre készülő csomagok, ütköző (ismétlődő) kérdésnél soros újraépítés", async () => {
  const base = standardFusionFixture(), e = base.experience!;
  const lesson = lessonSchema.parse({ ...base, experience: undefined, sections: [base.sections[0], { ...base.sections[0], heading: "Második fejezet ugyanarról" }] });
  const units = planLessonBank(lesson).units;
  assert.equal(units.length, 2, "két egység");
  let inFlight = 0, maxInFlight = 0; const calls: number[] = [];
  const packetFor = (sectionIndex: number, suffix: string) => ({
    methods: e.methods.map(m => ({ ...m, sectionIndex, title: m.title + suffix, prompt: m.prompt + suffix })),
    tasks: e.tasks.map(t => ({ ...t, sectionIndex, q: t.q + suffix })),
    quiz: e.quiz.map(q => ({ ...q, sectionIndex, question: q.question + suffix })),
    glossary: [],
  });
  const result = await buildLessonExperience(lesson, [], { concurrency: 3, call: async (_system, user) => {
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(r => setTimeout(r, 5));
    const sectionIndex = Number(/sectionIndex=(\d+)/.exec(user)![1]);
    calls.push(sectionIndex);
    inFlight--;
    // First pass: both units answer with the SAME questions (they cannot see each other) → conflict.
    // The sequential rebuild of unit 1 sees "Korábbi kérdések" and answers with distinct ones.
    const rebuild = calls.filter(s => s === sectionIndex).length > 1;
    return packetFor(sectionIndex, rebuild ? " (második változat)" : "");
  } });
  assert.equal(maxInFlight, 2, "a két egység egyszerre épült");
  assert.deepEqual(calls, [0, 1, 1], "az ütköző második csomag sorosan újraépült");
  assert.equal(result.tasks.length, e.tasks.length * 2);
  assert.equal(new Set(result.quiz.map(q => q.question)).size, result.quiz.length, "nincs ismétlődő kérdés");
});

test("élő mérés 2026-09-24 (run 9c0169b7): az ismétlődő kérdés hibája megnevezi a tételt, így a javító kör célzottan cserél", async () => {
  const base = standardFusionFixture(), e = base.experience!;
  const lesson = lessonSchema.parse({ ...base, experience: undefined, sections: [base.sections[0], { ...base.sections[0], heading: "Második fejezet ugyanarról" }] });
  const packetFor = (sectionIndex: number, suffix: string) => ({
    methods: e.methods.map(m => ({ ...m, sectionIndex, title: m.title + suffix, prompt: m.prompt + suffix })),
    tasks: e.tasks.map(t => ({ ...t, sectionIndex, q: t.q + suffix })),
    quiz: e.quiz.map((q, n) => ({ ...q, sectionIndex, question: n === 0 ? q.question : q.question + suffix })),
    glossary: [],
  });
  const prompts: string[] = [];
  const result = await buildLessonExperience(lesson, [], { call: async (_system, user) => {
    const sectionIndex = Number(/sectionIndex=(\d+)/.exec(user)![1]);
    if (sectionIndex === 0) return packetFor(0, "");
    prompts.push(user);
    // The second packet repeats the first packet's quiz[0] question; once told WHICH item, it replaces only that one.
    if (prompts.length === 1) return packetFor(1, " (B)");
    const named = user.includes(`Ismétlődő kérdés egy korábbi csomaggal: ${e.quiz[0].id} („`);
    return named ? { quiz: [{ ...packetFor(1, " (B)").quiz[0], question: e.quiz[0].question + " (új változat)" }] } : packetFor(1, " (B)");
  } });
  // Spec 2026-10-05-bank-determinisztikus-normalizalas: a tartalékon belüli ismétlődést a kód veszi ki — nincs javítókör.
  assert.equal(prompts.length, 1, "nincs modell-javítókör");
  assert.equal(new Set(result.quiz.map(q => q.question)).size, result.quiz.length, "nincs ismétlődő kérdés");
});

test("spec 2026-09-19: a mentőkör (attempt === PACKET_ATTEMPTS) érvényes csomagja elfogadott", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const attempts: number[] = [];
  const result = await buildLessonExperience(lesson, [], { call: async (_s, _u, attempt) => { attempts.push(attempt); return attempt < PACKET_ATTEMPTS ? {} : { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] }; } });
  assert.deepEqual(attempts, [0, 1, 2, 3]);
  assert.equal(result.tasks.length, e.tasks.length);
});

test("spec 2026-09-19: a harmadik kísérletre érvényes csomag elkészül, a második bukása nem állítja meg", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async () => ++calls < 3 ? {} : { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] } });
  assert.equal(calls, 3);
  assert.equal(result.tasks.length, e.tasks.length);
  assert.equal(result.quiz.length, e.quiz.length);
});

test("one repaired task preserves every previously generated method, task and quiz", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const first = { methods: e.methods, tasks: structuredClone(e.tasks), quiz: e.quiz, glossary: [] };
  // Production failure: one sample needed a rubric repair, the model returned only that task.
  first.tasks[0].sample = "Az alap és a magasság szorzata.";
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async (_system, user) => {
    if (++calls === 1) return first;
    assert.match(user, /JAVÍTÁSI MÓD/);
    assert.match(user, /mintaválasz nem teljes pont/);
    return { methods: [], tasks: [e.tasks[0]], quiz: [], glossary: [] };
  } });
  assert.equal(calls, 2);
  assert.deepEqual(result.methods.map(m => m.prompt), e.methods.map(m => m.prompt));
  assert.deepEqual(result.tasks.map(t => t.q), e.tasks.map(t => t.q));
  assert.deepEqual(result.quiz.map(q => q.question), e.quiz.map(q => q.question));
  assert.deepEqual(experienceProblems(lesson, result), []);
});

test("bank patch rejects unknown/duplicate IDs, keeps absent banks and does not mutate the base", () => {
  const e = compactFusionFixture().experience!;
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: e.glossary };
  const before = structuredClone(original);
  const replacement = { ...e.tasks[0], q: "Új, pontosított kérdés" };
  const merged = applyBankPacketRepair(original, { tasks: [replacement] });
  assert.equal(merged.tasks[0].q, replacement.q);
  assert.deepEqual(merged.methods, original.methods); assert.deepEqual(merged.quiz, original.quiz);
  assert.deepEqual(merged.glossary, original.glossary); assert.deepEqual(original, before);
  assert.throws(() => applyBankPacketRepair(original, { tasks: [{ ...replacement, id: "unknown" }] }), /létező/);
  assert.throws(() => applyBankPacketRepair(original, { tasks: [replacement, replacement] }), /egyedi/);
  assert.throws(() => applyBankPacketRepair(original, { tasks: [{ ...replacement, id: "unknown" }] }), /kapott: unknown/, "a hibaüzenet megnevezi a kapott azonosítót");
});

// Mérve (regressziós futás 8909db64, 9. fejezet): a lektor 3 valódi hibát jelölt, a javító válasz
// quiz-azonosítója négy kísérleten át nem egyezett — a futás meghalt. A kifogásolt tételre a
// torzított azonosító is feloldható: index-utótag szerint, vagy ha a bank kifogásolt tételei
// egyértelműen párosíthatók a nem ismert azonosítójú javításokkal.
test("bank patch resolves a mangled ID onto the reviewed item; ambiguity still rejects", () => {
  const e = compactFusionFixture().experience!;
  const original = { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: e.glossary };
  const reviewed = new Set([e.quiz[1].id, e.tasks[0].id]);
  const fixedQuiz = { ...e.quiz[1], question: "Javított kérdés?" };
  const fixedTask = { ...e.tasks[0], q: "Javított feladat" };
  // index-utótag: ugyanaz a sorszám, más előtag (a modell a hash-t torzította)
  const suffix = e.quiz[1].id.slice(e.quiz[1].id.lastIndexOf("-"));
  let merged = applyBankPacketRepair(original, { quiz: [{ ...fixedQuiz, id: `q-torz${suffix}` }] }, reviewed);
  assert.equal(merged.quiz[1].question, "Javított kérdés?"); assert.equal(merged.quiz[1].id, e.quiz[1].id);
  // egyértelmű párosítás: a bank egyetlen kifogásolt tétele ↔ az egyetlen ismeretlen azonosítójú javítás
  merged = applyBankPacketRepair(original, { quiz: [{ ...fixedQuiz, id: "quiz.69" }], tasks: [{ ...fixedTask, id: "experience.tasks.40" }] }, reviewed);
  assert.equal(merged.quiz[1].question, "Javított kérdés?"); assert.equal(merged.tasks[0].q, "Javított feladat");
  assert.deepEqual(merged.quiz.map(q => q.id), e.quiz.map(q => q.id), "az azonosítók a csomag eredeti azonosítói maradnak");
  // kétértelmű: két ismeretlen javítás egyetlen kifogásolt tételre → elutasítás, a kapott azonosítókkal
  assert.throws(() => applyBankPacketRepair(original, { quiz: [{ ...fixedQuiz, id: "x1" }, { ...fixedQuiz, id: "x2" }] }, reviewed), /kapott: x1, x2/);
  // kifogásolt lista nélkül (formai újraépítés) az ismeretlen azonosító továbbra is hiba
  assert.throws(() => applyBankPacketRepair(original, { quiz: [{ ...fixedQuiz, id: "quiz.69" }] }), /létező/);
});

test("language task repair preserves the taught glossary when the repair sends an empty list", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  lesson.subject = "angol";
  // Spec 2026-10-21-nyelvlecke-kiejtes: nyelvleckén a csomag szószedete legalább 4 elem (a kiejtésgyakorló alapja).
  const glossary = [
    { word: "water", translation: "víz", partOfSpeech: "főnév", example: "Plants need water.", exampleTranslation: "A növényeknek vízre van szükségük." },
    { word: "light", translation: "fény", partOfSpeech: "főnév", example: "Plants need light.", exampleTranslation: "A növényeknek fényre van szükségük." },
    { word: "leaf", translation: "levél", partOfSpeech: "főnév", example: "The leaf is green.", exampleTranslation: "A levél zöld." },
    { word: "root", translation: "gyökér", partOfSpeech: "főnév", example: "The root drinks water.", exampleTranslation: "A gyökér vizet iszik." },
  ];
  const tasks = structuredClone(e.tasks); tasks[0].sample = "Az alap és a magasság szorzata.";
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async () => ++calls === 1
    ? { methods: e.methods, tasks, quiz: e.quiz, glossary }
    : { methods: [], tasks: [e.tasks[0]], quiz: [], glossary: [] } });
  assert.equal(calls, 2); assert.equal(result.language, "en-GB");
  assert.deepEqual(result.glossary.map(({ sourceHash: _hash, ...entry }) => entry), glossary);
  const revised = [{ ...glossary[0], translation: "a víz" }];
  assert.deepEqual(applyBankPacketRepair({ methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary }, { glossary: revised }).glossary, revised);
});

test("a complete sentence needs no off-rubric filler and adding bonus terms cannot reduce its score", () => {
  const task = { ...fusionFixture().experience!.tasks[0], required: [["takarólevelek"], ["porzót", "porzó"], ["termőt", "termő"], ["védik", "védi"]],
    bonus: [["kívülről", "kívül"]], minWords: 4, needsSentence: true,
    sample: "A takarólevelek kívülről védik a porzót és a termőt." };
  assert.deepEqual(missingAnswerConcepts(task.sample, task), []);
  assert.equal(evaluateOpenAnswer(task.sample, { ...task, bonus: [] }).score, 1);
  assert.equal(evaluateOpenAnswer(task.sample, task).score, 1);
  assert.equal(evaluateOpenAnswer("A porzót és a termőt kívülről védik a takarólevelek.", task).score, 1);
  assert.equal(evaluateOpenAnswer("takarólevelek porzót termőt védik kívülről", task).score, 0.5);
  assert.equal(evaluateOpenAnswer("A takarólevelek a porzót védik.", task).score, 0.5);
  assert.equal(evaluateOpenAnswer("A takarólevelek nem védik a porzót és a termőt.", task).score, 0.5);
  assert.equal(evaluateOpenAnswer("", task).score, 0);
});

test("rubric repair preserves every required group and base form, including reordered overlapping groups", () => {
  const e = compactFusionFixture().experience!;
  const task = { ...e.tasks[0], required: [["gyökér"], ["mag"]] };
  const original = { methods: e.methods, tasks: [task], quiz: e.quiz, glossary: [] };
  for (const required of [[["gyökér"]], [["gyökér"], ["magra"]], [["gyökér", "mag", "magra"]]]) {
    assert.throws(() => applyBankPacketRepair(original, { tasks: [{ ...task, required }] }), /kötelező csoport/);
  }
  const required = [["mag", "magra"], ["gyökér", "gyökérre"]];
  assert.deepEqual(applyBankPacketRepair(original, { tasks: [{ ...task, required }] }).tasks[0].required, required);
  const overlapping = { ...task, required: [["víz"], ["víz", "vízre"]] };
  const swapped = [["víz", "vízre", "vízből"], ["víz"]];
  assert.deepEqual(applyBankPacketRepair({ ...original, tasks: [overlapping] }, { tasks: [{ ...overlapping, required: swapped }] }).tasks[0].required, swapped);
});

test("rubric repair names the exact missing short-word group and preserves the grading rule", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const task = { ...e.tasks[0], required: [["gyökér"], ["mag"]], bonus: [], minWords: 2, needsSentence: false,
    sample: "A növény gyökérre és magra tagolódik." };
  assert.equal(evaluateOpenAnswer(task.sample, task).score, 0.5);
  assert.deepEqual(missingAnswerConcepts(task.sample, task), [["mag"]]);
  assert.deepEqual(missingAnswerConcepts("GYÖKÉR és MAG", task), []);
  const corrected = { ...task, required: [["gyökér"], ["mag", "magra"]] };
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async (_system, _user) => {
    if (++calls === 1) return { methods: e.methods, tasks: [task, ...e.tasks.slice(1)], quiz: e.quiz, glossary: [] };
    return { tasks: [corrected] };
  } });
  // Spec 2026-10-05-bank-determinisztikus-normalizalas: a ragozott „magra” alakot a kód pótolja — nincs modell-javítókör.
  assert.equal(calls, 1); assert.equal(evaluateOpenAnswer(task.sample, result.tasks[0]).score, 1);
  assert.equal(evaluateOpenAnswer("gyökér", result.tasks[0]).score, 0);
  assert.equal(evaluateOpenAnswer(task.sample, task).score, 0.5);
  assert.deepEqual(experienceProblems(lesson, result), []);
});

test("spec 2026-10-05: ha a minta a fogalmat valóban nem tartalmazza, a javítókör a hiányzó csoportot nevezi meg", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const task = { ...e.tasks[0], required: [["gyökér"], ["mag"]], bonus: [], minWords: 2, needsSentence: false,
    sample: "A növény gyökérre és levelekre tagolódik." };
  const corrected = { ...task, sample: "A növény gyökérre és magra tagolódik.", required: [["gyökér"], ["mag", "magra"]] };
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async (_system, user) => {
    if (++calls === 1) return { methods: e.methods, tasks: [task, ...e.tasks.slice(1)], quiz: e.quiz, glossary: [] };
    assert.match(user, /fel nem ismert kötelező szinonimacsoportok: \[\["mag"\]\]/);
    assert.match(user, /ne töröld a hiányzó fogalmat/);
    return { tasks: [corrected] };
  } });
  assert.equal(calls, 2); assert.equal(evaluateOpenAnswer(result.tasks[0].sample, result.tasks[0]).score, 1);
});

test("a partial repair still fails closed on invalid concept, answer or unchanged sample", async () => {
  const lesson = compactFusionFixture(), e = lesson.experience!;
  for (const repair of [
    { tasks: [] },
    { tasks: [{ ...e.tasks[0], coversConceptIds: ["unknown"] }] },
    { tasks: [e.tasks[0]], quiz: [{ ...e.quiz[0], correctIndex: 9 }] },
  ]) {
    let calls = 0, saves = 0;
    const tasks = structuredClone(e.tasks); tasks[0].sample = "Az alap és a magasság szorzata.";
    await assert.rejects(buildLessonExperience(lesson, [], {
      call: async () => ++calls === 1 ? { methods: e.methods, tasks, quiz: e.quiz, glossary: [] } : repair,
      save: async () => { saves++; },
    }), /javító kör után/);
    // Spec 2026-09-19: cheap-model attempts + one rescue attempt, all failing closed.
    assert.equal(calls, PACKET_ATTEMPTS + PACKET_RESCUE_ATTEMPTS); assert.equal(saves, 0);
  }
});

test("incomplete first packet requires a full replacement with actual counts in retry", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async (_system, user) => {
    if (++calls === 1) return { methods: [], tasks: [], quiz: [], glossary: [] };
    assert.match(user, /methods=0, tasks=0, quiz=0/); assert.match(user, /TELJES csomagot/);
    assert.doesNotMatch(user, /JAVÍTÁSI MÓD/);
    return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  } });
  assert.equal(calls, 2); assert.deepEqual(experienceProblems(lesson, result), []);
});

test("programming classroom zero uses the older learner round rather than the first-grade limit", () => {
  const lesson = compactFusionFixture();
  const explain = lesson.sections[0].blocks.find(b => b.kind === "explain")!;
  if (explain.kind === "explain") explain.coversConceptIds = ["a", "b", "c", "d", "e", "f"];
  const early = planLessonBank({ ...lesson, classroom: 2 }, lesson.experience!.version);
  const programming = planLessonBank({ ...lesson, classroom: 0 }, lesson.experience!.version);
  assert.equal(early.taskRound, 3); assert.equal(early.quizRound, 5);
  assert.equal(programming.taskRound, 5); assert.equal(programming.quizRound, 10);
});

test("repair regenerates only the changed section and preserves other packet IDs", async () => {
  const lesson = standardFusionFixture();
  const second = structuredClone(lesson.sections[0]); second.heading = "Második összefüggés";
  second.blocks.forEach(b => { if ("coversConceptIds" in b) b.coversConceptIds = ["height"]; });
  lesson.sections.push(second);
  const packets = [0, 1].map(sectionIndex => {
    const e = structuredClone(standardFusionFixture().experience!);
    for (const i of [...e.methods, ...e.tasks, ...e.quiz]) { i.sectionIndex = sectionIndex; i.coversConceptIds = [sectionIndex ? "height" : "area"]; }
    if (sectionIndex) { e.methods.forEach(m => { if (m.kind === "gate") m.prompt = `A magasság alkalmazása: ${m.prompt}`; }); e.tasks.forEach(t => { t.q = `Második fejezet: ${t.q}`; }); e.quiz.forEach(q => { q.question = `Második fejezet: ${q.question}`; }); }
    return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  });
  let calls = 0;
  const first = await buildLessonExperience(lesson, [], { call: async () => structuredClone(packets[calls++]) });
  assert.equal(calls, 2);
  const changed = structuredClone(lesson); changed.sections[1].heading = "Javított második összefüggés";
  calls = 0;
  const repaired = await buildLessonExperience(changed, [], { previous: first, call: async () => { calls++; return structuredClone(packets[1]); } });
  assert.equal(calls, 1);
  assert.deepEqual(repaired.quiz.filter(q => q.sectionIndex === 0), first.quiz.filter(q => q.sectionIndex === 0));
  assert.notEqual(repaired.quiz.find(q => q.sectionIndex === 1)!.id, first.quiz.find(q => q.sectionIndex === 1)!.id);
});

test("reviewed bank indices resolve before rewriting; unknown targets are global and admin-only notes excluded", () => {
  const lesson = compactFusionFixture();
  const feedback = resolveBankReview(lesson, [
    { kind: "language", blockPath: "experience.tasks.0.sample", message: "Javítsd a mondat alanyát." },
    { kind: "source_conflict", blockPath: "experience.quiz[1]", message: "Téves megoldás." },
    { kind: "language", blockPath: "experience.tasks.999", message: "Hibás hivatkozás." },
    { kind: "age", message: "Túl nehéz megfogalmazás." },
    { kind: "language", blockPath: "sections.0.blocks.1", message: "Tanítási hiba." },
    { kind: "source_conflict", subkind: "book_probably_wrong", blockPath: "experience.tasks.0", message: "Csak az adminnak." },
  ]);
  assert.equal(feedback.length, 4);
  assert.deepEqual(feedback[0].conceptIds, ["area"]);
  assert.deepEqual(feedback[1].previousItem, lesson.experience!.quiz[1]);
  assert.equal(feedback[2].conceptIds, undefined); assert.equal(feedback[3].conceptIds, undefined);
});

test("short sample repair receives actual and required word counts without lowering the threshold", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const short = { ...e.tasks[0], sample: "Az alap és a magasság szorzatának fele.", minWords: 10 };
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async (_system, user) => {
    if (++calls === 1) return { methods: e.methods, tasks: [short, ...e.tasks.slice(1)], quiz: e.quiz, glossary: [] };
    assert.match(user, /A minta szószáma: 7; minWords: 10/);
    return { tasks: [{ ...short, sample: "A háromszög területe az alap és a hozzá tartozó magasság szorzatának fele." }] };
  } });
  assert.equal(calls, 2); assert.equal(result.tasks[0].minWords, 10);
  assert.equal(evaluateOpenAnswer(result.tasks[0].sample, result.tasks[0]).score, 1);
});

test("bank review invalidates only its packet, resumes the repair and never revives the rejected base", async () => {
  const lesson = standardFusionFixture();
  const second = structuredClone(lesson.sections[0]); second.heading = "Második összefüggés";
  second.blocks.forEach(b => { if ("coversConceptIds" in b) b.coversConceptIds = ["height"]; });
  lesson.sections.push(second);
  const packets = [0, 1].map(sectionIndex => {
    const e = structuredClone(standardFusionFixture().experience!);
    for (const i of [...e.methods, ...e.tasks, ...e.quiz]) { i.sectionIndex = sectionIndex; i.coversConceptIds = [sectionIndex ? "height" : "area"]; }
    if (sectionIndex) { e.methods.forEach(m => { if (m.kind === "gate") m.prompt = `A magasság alkalmazása: ${m.prompt}`; }); e.tasks.forEach(t => { t.q = `Második fejezet: ${t.q}`; }); e.quiz.forEach(q => { q.question = `Második fejezet: ${q.question}`; }); }
    return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  });
  let calls = 0, checkpoint: ExperienceCheckpoint | undefined;
  const save = async (cp: ExperienceCheckpoint) => { checkpoint = structuredClone(cp); };
  const first = await buildLessonExperience(lesson, [], { call: async () => structuredClone(packets[calls++]), save });
  lesson.experience = first;
  const target = first.tasks.findIndex(t => t.sectionIndex === 1);
  const reviewFeedback = resolveBankReview(lesson, [{ kind: "source_conflict", subkind: "contradicts_source", blockPath: `experience.tasks.${target}`, message: "A kérdés több példát enged, a rubrika csak egyet fogad el." }]);
  calls = 0;
  const repaired = await buildLessonExperience(lesson, [], { checkpoint, reviewFeedback, save, call: async (system, user) => {
    calls++; assert.match(system, /rubrika csak egyet fogad el/); assert.match(system, /previousItem/); assert.match(user, /LEKTORI JAVÍTÁS/);
    return { tasks: [{ ...first.tasks[target], q: "Pontosított második kérdés a területről" }] };
  } });
  assert.equal(calls, 1);
  assert.deepEqual(repaired.quiz.filter(q => q.sectionIndex === 0), first.quiz.filter(q => q.sectionIndex === 0));
  assert.notEqual(repaired.tasks[target].q, first.tasks[target].q);
  const neverCall = async () => { throw new Error("A javított csomag már elkészült."); };
  assert.deepEqual(await buildLessonExperience(lesson, [], { checkpoint, reviewFeedback, call: neverCall }), repaired);
  assert.deepEqual(await buildLessonExperience(lesson, [], { checkpoint, call: neverCall }), repaired);
  const nextFeedback = resolveBankReview({ ...lesson, experience: repaired }, [{ kind: "language", blockPath: `experience.tasks.${target + 1}`, message: "A másik feladat nyelvi javítása." }]);
  const next = await buildLessonExperience(lesson, [], { checkpoint, reviewFeedback: nextFeedback, save, call: async () => ({ tasks: [{ ...repaired.tasks[target + 1], q: "Másik feladat, pontosított megfogalmazással" }] }) });
  assert.equal(next.tasks[target].q, repaired.tasks[target].q, "korábbi lektori javítás a következő célzott javításban is megmarad");
  assert.equal(next.tasks[target + 1].q, "Másik feladat, pontosított megfogalmazással");
  assert.deepEqual(await buildLessonExperience(lesson, [], { checkpoint, call: neverCall }), next);
  calls = 0;
  await buildLessonExperience(lesson, [], { checkpoint, reviewFeedback: [{ ...reviewFeedback[0], conceptIds: ["removed"] }], call: async system => {
    assert.match(system, /rubrika csak egyet fogad el/); return structuredClone(packets[calls++]);
  } });
  assert.equal(calls, 2, "feloldhatatlan fogalomhivatkozás nem veszhet el");
});

test("content review may fix the criticized rubric but cannot rewrite unrelated items or glossary", () => {
  const e = compactFusionFixture().experience!;
  const allowed = new Set([e.tasks[0].id]);
  const corrected = { ...e.tasks[0], q: "Egyértelmű kérdés", required: [["helyes"]] };
  assert.deepEqual(applyBankPacketRepair(e, { tasks: [corrected] }, allowed).tasks[0], corrected);
  // Dokumentált szerződésváltozás (docs/specs/2026-10-15-ujraindulas-utani-folytatas.md, E5): a nem kért átírás figyelmen kívül marad
  // (nem dobás) — a szándék változatlan: a nem érintett tétel és a szószedet nem íródik át.
  const ignored: string[] = [];
  assert.equal(applyBankPacketRepair(e, { tasks: [{ ...e.tasks[1], q: "Nem kért átírás" }] }, allowed, undefined, undefined, (m) => ignored.push(m)).tasks[1].q, e.tasks[1].q);
  assert.match(ignored.join(), /nem érintett/);
  assert.deepEqual(applyBankPacketRepair(e, { glossary: [{ word: "a", translation: "egy", partOfSpeech: "névelő", example: "A cat", exampleTranslation: "Egy macska" }] }, allowed, undefined, undefined, (m) => ignored.push(m)).glossary, e.glossary);
  assert.match(ignored.join(), /szószedet/);
});

/* Spec 2026-09-19 — the connective heuristic cannot sink a packet whose sample is otherwise a full-mark answer. */
test("spec 2026-09-19: minden csoportot tartalmazó, kötőszó nélküli mintaválasznál a needsSentence lekerül, a csomag elkészül", async () => {
  const lesson = standardFusionFixture(), e = lesson.experience!;
  const tasks = structuredClone(e.tasks);
  tasks[0] = { ...tasks[0], required: [["magasság", "magassága"], ["merőleges"]], bonus: [], minWords: 2, needsSentence: true, sample: "Magasság merőleges alapra." };
  assert.notEqual(evaluateOpenAnswer(tasks[0].sample, tasks[0]).score, 1, "kötőszó nélkül a heurisztika részpontot ad");
  let calls = 0;
  const result = await buildLessonExperience(lesson, [], { call: async () => { calls++; return { methods: e.methods, tasks, quiz: e.quiz, glossary: [] }; } });
  assert.equal(calls, 1, "nincs javító kör a heurisztika miatt");
  assert.equal(result.tasks[0].needsSentence, false);
  assert.equal(evaluateOpenAnswer(result.tasks[0].sample, result.tasks[0]).score, 1);
  assert.equal(result.tasks[1].needsSentence, e.tasks[1].needsSentence, "a többi feladat érintetlen");
});

test("élő futás 67a05970 (2026-09-24): közös fogalmú fejezeteknél a kifogás csak a tételt tartalmazó csomaghoz megy — célzott javítás, nincs teljes újraépítés", async () => {
  // Mérve: 9 kifogás után 91 tétel épült újra, mert a kifogás fogalom szerint minden olyan csomaghoz eljutott,
  // amely ugyanazt a fogalmat tanítja; ott a tétel ismeretlen, a célzott mód kiesett, a csomag teljesen újraépült.
  const lesson = standardFusionFixture();
  const second = structuredClone(lesson.sections[0]); second.heading = "Második összefüggés ugyanarról";
  lesson.sections.push(second);
  const packets = [0, 1].map(sectionIndex => {
    const e = structuredClone(standardFusionFixture().experience!);
    for (const i of [...e.methods, ...e.tasks, ...e.quiz]) { i.sectionIndex = sectionIndex; i.coversConceptIds = ["area"]; }
    if (sectionIndex) { e.methods.forEach(m => { if (m.kind === "gate") m.prompt = `Második fejezet: ${m.prompt}`; }); e.tasks.forEach(t => { t.q = `Második fejezet: ${t.q}`; }); e.quiz.forEach(q => { q.question = `Második fejezet: ${q.question}`; }); }
    return { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] };
  });
  let calls = 0, checkpoint: ExperienceCheckpoint | undefined;
  const save = async (cp: ExperienceCheckpoint) => { checkpoint = structuredClone(cp); };
  const first = await buildLessonExperience(lesson, [], { call: async () => structuredClone(packets[calls++]), save });
  assert.equal(calls, 2);
  lesson.experience = first;
  const target = first.quiz.findIndex(q => q.sectionIndex === 1);
  const reviewFeedback = resolveBankReview(lesson, [{ kind: "source_conflict", subkind: "contradicts_source", blockPath: `experience.quiz[${target}]`, message: "Bank-ellenőr: két igaz opció." }]);
  assert.deepEqual(reviewFeedback[0].conceptIds, ["area"], "a kifogás fogalma mindkét fejezetben tanított");
  calls = 0;
  const users: string[] = [];
  const repaired = await buildLessonExperience(lesson, [], { checkpoint, reviewFeedback, save, call: async (_system, user) => {
    calls++; users.push(user);
    return { quiz: [{ ...first.quiz[target], question: "Második fejezet: pontosított kérdés" }] };
  } });
  assert.equal(calls, 1, "csak a tételt tartalmazó csomag kap modellhívást");
  assert.match(users[0], /TARTALMI LEKTORI JAVÍTÁS: csak ezek az ID-k módosíthatók/, "célzott javítómód, nem teljes csomag");
  const strip = (items: Array<{ id: string; sourceHash?: string }>) => items.map(({ id: _id, sourceHash: _h, ...rest }) => rest);
  assert.deepEqual(strip(repaired.quiz.filter(q => q.sectionIndex === 0)), strip(first.quiz.filter(q => q.sectionIndex === 0)), "a másik fejezet tételei változatlanok");
  assert.deepEqual(strip(repaired.tasks), strip(first.tasks), "a nem kifogásolt feladatok változatlanok");
  assert.equal(repaired.quiz.filter(q => q.question !== first.quiz[repaired.quiz.indexOf(q)]?.question).length, 1, "pontosan egy tétel változott");
});
