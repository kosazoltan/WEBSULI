import { test } from "node:test";
import assert from "node:assert/strict";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import { buildLessonExperience } from "../server/studio/experience-builder";
import {
  classifyOpenTask, classifyQuizItem, isPracticeQuotaOverOnly, practiceQuota, practiceQuotaLine, practiceQuotaProblems,
  practiceQuotaRepairIssues, targetedQuotaIssues,
} from "../shared/practice-policy";

// GYAK-KVOTA-KOLTSEG (docs/specs/2026-11-30-gyak-kvota-koltseg.md): a kvóta-hiba célzott tételcserét kap teljes újragyártás helyett,
// a csak felső határ túllépése legfeljebb egy célzott kört.
const recall = (id: string, c: string, intent = "recall") => ({ id, intent, question: `Mit jelent a(z) ${c} fogalma?`, options: ["a", "b", "c", "d"], coversConceptIds: [c] });
const apply = (id: string, c: string, intent = "apply") => ({ id, intent, question: `Melyik mondatban helyes a(z) ${c} használata: „A kutya ugat.”?`, options: ["a", "b", "c", "d"], coversConceptIds: [c] });
const idsOf = (issues: string[]) => issues.map((s) => s.slice(0, s.indexOf(": ")));

test("sáv feletti kvíz: a célig felesleges alkalmazó tétel felidézési cserét kap, előbb a felidéző címkéjű; fogalmanként marad alkalmazó", () => {
  // 10 tétel, 2 fogalom: 1 felidéző + 9 alkalmazó (ebből 3 recall címkéjű) → max 7, cél 7 → 2 csere.
  const quiz = [recall("r0", "c1"), apply("x0", "c1", "recall"), apply("x1", "c2", "recall"), apply("x2", "c2", "recall"),
    apply("a0", "c1"), apply("a1", "c2"), apply("a2", "c1"), apply("a3", "c2"), apply("a4", "c1"), apply("a5", "c2")];
  const band = practiceQuota(quiz.length, 2, 0).quiz;
  const have = quiz.filter((q) => classifyQuizItem(q).kind === "alkalmazas").length;
  assert.ok(have > band.max, "a fixtúra a sáv felett van");
  const issues = practiceQuotaRepairIssues({ quiz, tasks: [] }, ["c1", "c2"]);
  assert.equal(issues.length, have - band.goal);
  assert.deepEqual(idsOf(issues), ["x0", "x1"], "előbb a recall címkéjű, de konkrét adatos kérdés");
  assert.ok(issues.every((s) => /fogalmi felidézés/.test(s)));
});

test("sáv feletti nyílt bank: a feladatok közül a célig felesleges alkalmazó kap cserét, fogalmanként egy alkalmazó marad", () => {
  const task = (id: string, c: string) => ({ id, q: `Számold ki: 4 + ${id.length} = ?`, sample: "5", coversConceptIds: [c] });
  const tasks = Array.from({ length: 8 }, (_, i) => task(`t${i}`, i < 7 ? "c1" : "c2"));
  assert.ok(tasks.every((t) => classifyOpenTask(t).kind === "alkalmazas"));
  const band = practiceQuota(0, 0, tasks.length).tasks;
  const issues = practiceQuotaRepairIssues({ quiz: [], tasks }, ["c1", "c2"]);
  assert.equal(issues.length, tasks.length - band.goal);
  assert.ok(!idsOf(issues).includes("t7"), "a c2 egyetlen alkalmazó feladata marad");
});

test("sávon belüli bank: nincs csere; sáv alatti bank: a P7C szerinti célzott csere (fogalmi → alkalmazó)", () => {
  const ok = [recall("r0", "c1"), recall("r1", "c2"), apply("a0", "c1"), apply("a1", "c2"), apply("a2", "c1"), apply("a3", "c2")];
  assert.deepEqual(practiceQuotaRepairIssues({ quiz: ok, tasks: [] }, ["c1", "c2"]), []);
  const low = [...Array.from({ length: 8 }, (_, i) => recall(`r${i}`, i % 2 ? "c1" : "c2")), apply("a0", "c1"), apply("a1", "c2")];
  const issues = practiceQuotaRepairIssues({ quiz: low, tasks: [] }, ["c1", "c2"]);
  assert.ok(issues.length > 0 && issues.every((s) => /alkalmazó tétellé/.test(s)));
});

test("targetedQuotaIssues: a csomagszintű kvóta-hiba helyére a tétel-szintű cserék kerülnek; más hiba marad", () => {
  const quiz = [recall("r0", "c1"), apply("x0", "c1", "recall"), apply("x1", "c2", "recall"), apply("x2", "c2", "recall"),
    apply("a0", "c1"), apply("a1", "c2"), apply("a2", "c1"), apply("a3", "c2"), apply("a4", "c1"), apply("a5", "c2")];
  const packet = { quiz, tasks: [] };
  const quota = practiceQuotaProblems(packet, 2);
  assert.equal(quota.length, 1);
  const out = targetedQuotaIssues([...quota, "a0: Ismétlődő kérdés"], packet, ["c1", "c2"]);
  assert.ok(!out.some((i) => quota.includes(i)), "a csomagszintű sor kikerül");
  assert.ok(out.includes("a0: Ismétlődő kérdés"));
  assert.deepEqual(idsOf(out.filter((i) => /fogalmi felidézés/.test(i))), ["x0", "x1"]);
  // Kijelölhetetlen bank (egyetlen fogalom egyetlen alkalmazó tétele): a csomagszintű hiba marad.
  const loneIssues = ["quiz: 2 tételből 2 igazolt alkalmazás; legfeljebb 1 lehet — a fejezet fogalmainak felidézésére is kell hely"];
  assert.deepEqual(targetedQuotaIssues(loneIssues, { quiz: [apply("a0", "c1")], tasks: [] }, ["c1"]), loneIssues);
});

test("isPracticeQuotaOverOnly: csak a felső határ túllépése", () => {
  const over = "tasks: 8 tételből 7 igazolt alkalmazás; legfeljebb 6 lehet — a fejezet fogalmainak felidézésére is kell hely";
  const under = "quiz: 10 tételből 2 igazolt alkalmazás; legalább 6 kell — cserélj fogalmi felidézést";
  assert.equal(isPracticeQuotaOverOnly([over]), true);
  assert.equal(isPracticeQuotaOverOnly([over, under]), false);
  assert.equal(isPracticeQuotaOverOnly([over, "q1: correctIndex hibás"]), false);
  assert.equal(isPracticeQuotaOverOnly([]), false);
});

test("a szerződéssor kimondja a fogalmi felidézések darabszámát és a pontos alkalmazás-kritériumot (GYAK-KVOTA-FELSO-JELZES)", () => {
  const line = practiceQuotaLine(12, 2, 8);
  const { quiz, tasks } = practiceQuota(12, 2, 8);
  assert.match(line, new RegExp(`legalább ${12 - quiz.max} kvízkérdés és ${8 - tasks.max} feladat tiszta fogalmi felidézés`));
  assert.match(line, /számol, dönt, átalakít, kiegészít/);
});

// Élő visszajátszás (Render-napló 2026-11-29 19:10–19:15, 6./7. fejezet): a modell háromszor egymás után ugyanazzal a sáv feletti
// csomaggal válaszolt, mindegyik teljes újragyártás volt. Most: 1 teljes + 1 célzott hívás, utána nyitott lelet.
function quotaLesson() {
  const lesson = standardFusionFixture();
  const e = structuredClone(standardFusionFixture().experience!);
  return { lesson, packet: { methods: e.methods, tasks: e.tasks, quiz: e.quiz, glossary: [] } };
}

async function withQuota<T>(fn: () => Promise<T>): Promise<T> {
  const prev = process.env.STUDIO_PRACTICE_QUOTA;
  process.env.STUDIO_PRACTICE_QUOTA = "on";
  try { return await fn(); } finally { if (prev === undefined) delete process.env.STUDIO_PRACTICE_QUOTA; else process.env.STUDIO_PRACTICE_QUOTA = prev; }
}

test("élő visszajátszás: tartósan sáv feletti csomag — 2. hívás célzott (JAVÍTÁSI MÓD), legfeljebb 2 hívás, a csomag átmegy", async () => {
  const { lesson, packet } = quotaLesson();
  assert.ok(practiceQuotaProblems(packet, 1).every((p) => /legfeljebb/.test(p)) && practiceQuotaProblems(packet, 1).length > 0, "a fixtúra sáv feletti");
  const prompts: string[] = [];
  const fixes: string[] = [];
  const keyed: string[][] = [];
  const result = await withQuota(() => buildLessonExperience(lesson, [], {
    memory: "M",
    call: async (_s, user) => {
      prompts.push(user);
      if (!/JAVÍTÁSI MÓD/u.test(user)) return structuredClone(packet);
      // A modell a kijelölt tételeket változatlanul adja vissza (nem tud javítani) — a kvóta-hiba marad.
      const allowed = new Set([...user.matchAll(/(?:^|; |JOGOSULTSÁG[^:]*: )([A-Za-z0-9_-]+): /gu)].map((m) => m[1]));
      return { methods: [], tasks: packet.tasks.filter((t) => allowed.has(t.id)), quiz: packet.quiz.filter((q) => allowed.has(q.id)), glossary: [] };
    },
    answerKeys: async (tasks) => { keyed.push(tasks.map((t) => t.id)); return new Map(); },
    onToolFix: (tool, f) => { if (tool === "practice-quota") fixes.push(...f); },
  }));
  assert.equal(prompts.length, 2, `hívások: ${prompts.length}`);
  assert.doesNotMatch(prompts[0], /JAVÍTÁSI MÓD/u);
  assert.match(prompts[1], /JAVÍTÁSI MÓD/u, "a kvóta-hiba célzott javítást kap, nem teljes újragyártást");
  assert.match(prompts[1], /fogalmi felidézés/u);
  assert.ok(fixes.some((f) => /nyitott lelet/.test(f)), "a felső határ túllépése nyitott leletként átmegy");
  assert.ok(result.quiz.length > 0 && result.tasks.length > 0);
  // A válaszkulcs-teszt tartalom szerint gyorsítótáras: az első kör az összes feladatot kapja, a célzott kör a változatlanul
  // visszaadott feladatokat már nem (új modellhívás nélkül).
  assert.equal(keyed[0].length, packet.tasks.length);
  assert.equal(keyed.slice(1).flat().length, 0, `célzott kör: ${keyed.slice(1).flat().length} feladat`);
});

test("célzott kvóta-kör: a megváltozott feladat újra válaszkulcs-tesztet kap, a változatlan nem", async () => {
  const { lesson, packet } = quotaLesson();
  const keyed: string[][] = [];
  await withQuota(() => buildLessonExperience(lesson, [], {
    memory: "M",
    call: async (_s, user) => {
      if (!/JAVÍTÁSI MÓD/u.test(user)) return structuredClone(packet);
      const allowed = new Set([...user.matchAll(/(?:^|; |JOGOSULTSÁG[^:]*: )([A-Za-z0-9_-]+): /gu)].map((m) => m[1]));
      const changed = packet.tasks.filter((t) => allowed.has(t.id)).slice(0, 1).map((t) => ({ ...structuredClone(t), minWords: (t.minWords ?? 1) + 1 }));
      assert.equal(changed.length, 1, "van cserélhető feladat");
      return { methods: [], tasks: changed, quiz: [], glossary: [] };
    },
    answerKeys: async (tasks) => { keyed.push(tasks.map((t) => t.id)); return new Map(); },
  }));
  assert.equal(keyed[0].length, packet.tasks.length);
  assert.deepEqual(keyed.slice(1).map((k) => k.length), [1], "csak a megváltozott feladat");
});

test("review #715: a kvóta miatt felidézéssé alakított feladat új rubrikát kaphat (a régi kötelező csoport elhagyható)", async () => {
  const { lesson, packet } = quotaLesson();
  const prompts: string[] = [];
  let rewritten = "";
  const result = await withQuota(() => buildLessonExperience(lesson, [], {
    memory: "M",
    call: async (_s, user) => {
      prompts.push(user);
      if (!/JAVÍTÁSI MÓD/u.test(user)) return structuredClone(packet);
      const allowed = new Set([...user.matchAll(/(?:^|; |JOGOSULTSÁG[^:]*: )([A-Za-z0-9_-]+): /gu)].map((m) => m[1]));
      const target = packet.tasks.find((t) => allowed.has(t.id) && t.required.length)!;
      rewritten = target.id;
      return { methods: [], quiz: [], glossary: [], tasks: [{ ...structuredClone(target), q: "Mit jelent a háromszög területe?", required: [["alap"], ["magasság"]], bonus: [],
        sample: "Az alap és a magasság szorzatának fele.", minWords: 1, needsSentence: false, typedAnswers: undefined }] };
    },
  }));
  assert.ok(rewritten, "volt kijelölt feladat");
  assert.equal(prompts.length, 2, `hívások: ${prompts.length}`);
  assert.equal(result.tasks.find((t) => t.q === "Mit jelent a háromszög területe?")?.required.length, 2, "az új rubrika bekerült");
});

test("a célzott kvóta-kör a kijelölt tételeken kívül semmit nem cserél (a többi tétel tartalma változatlan)", async () => {
  const { lesson, packet } = quotaLesson();
  const prompts: string[] = [];
  const result = await withQuota(() => buildLessonExperience(lesson, [], {
    memory: "M",
    call: async (_s, user) => {
      prompts.push(user);
      if (!/JAVÍTÁSI MÓD/u.test(user)) return structuredClone(packet);
      // Rosszindulatú válasz: a modell egy NEM kijelölt (felidéző) kvízkérdést is átírna.
      const keep = packet.quiz.find((q) => classifyQuizItem(q).kind === "fogalmi")!;
      return { methods: [], tasks: [], quiz: [{ ...structuredClone(keep), question: "Átírt kérdés?" }], glossary: [] };
    },
  }));
  assert.ok(prompts.length <= 2);
  assert.ok(!result.quiz.some((q) => q.question === "Átírt kérdés?"), "jogosultságon kívüli csere nem kerül be");
});
