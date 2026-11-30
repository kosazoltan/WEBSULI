import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLessonExperience } from "../server/studio/experience-builder";
import { standardFusionFixture } from "../shared/fixtures/lesson-fusion";
import {
  classifyQuizItem, finalPracticeReport, isPracticeQuotaOverOnly, isPracticeQuotaProblem, practiceQuotaFindings, practiceQuotaLine,
  practiceQuotaProblems, practiceQuotaRepairIssues,
} from "../shared/practice-policy";
import { estimateAfterFix, replayQuotaPolicy, type CostFixture } from "../scripts/measure/gyak-kvota-koltseg.mts";

// GYAK-KVOTA-FELSO-JELZES (docs/specs/2026-11-30-gyak-kvota-felso-jelzes.md, tulajdonosi döntés 2026-11-30):
// (1) a felső határ (75%) túllépése 85%-ig nem blokkoló jelzés, 85% fölött egy célzott kör; az alsó (60%) határ blokkoló marad;
// (2) a felidéző címkéjű (intent="recall") kérdés nem alkalmazás pusztán a benne lévő szám / dátum / idézet miatt.

const recall = (question: string, options: string[] = ["a", "b", "c"], format?: string) => ({ intent: "recall", question, options, ...(format ? { format } : {}) });

// Élő leckék (D:/tmp/s10/live-lessons.json, 11-24…11-29) recall-címkéjű kvízkérdései, amelyeket a #715 osztályozó alkalmazásnak számolt.
const LIVE_MISCLASSIFIED = [
  recall("Melyik évben történt a chilei földrengés?", ["1960", "2004", "2010", "2011"]),
  recall("Ki mondta: „Párizs megér egy misét.”?", ["XV. Lajos", "IV. Henrik", "Teller Ede"]),
  recall("Hol pusztított a 2004-es cunami?", ["Haitin", "Szumátránál", "Chilében"]),
  recall("Mekkora megadott érték tartozik a chilei földrengéshez?", ["9,0", "9,5", "7,0"]),
  recall("Hány sziklevele van a kétszikűeknek, és milyen a gyökérzetük?", ["1 sziklevél, mellékgyökér-rendszer", "2 sziklevél, mellékgyökér-rendszer", "2 sziklevél, főgyökérzet"]),
  recall("Találós kérdés: sejtjeimben sok zöld színtest van, a levélben dolgozom, és fotoszintézist végzek. Ki vagyok?", ["Raktározó alapszövet", "Táplálékkészítő alapszövet", "Víztartó alapszövet"]),
  recall("A magyar ábécé ___ betűből áll.", ["26", "36", "44", "40"], "fillGap"),
  recall("Melyik állítás hamis a belső magra?", ["Vas–nikkel gömb.", "5100–6371 km mélységben van.", "Kb. 5000–6000 °C-os."]),
  recall("Mi a CuSO4·5H2O köznapi neve?", ["rézgálic", "mészkő", "gipsz"]),
  recall("Melyik szó hiányzik? A szeizmográf … dobra rajzolt vonalakkal rögzíti a rezgéseket.", ["álló", "forgó", "bronz"]),
  recall("Ha □ − b = c, akkor a hiányzó kisebbítendő: □ = ___.", ["b + c", "c − b", "b − c"], "fillGap"),
];

test("élő félreosztályozás: a recall-címkéjű, konkrét adatos / idézetes / leíró kérdés felidézés (fogalmi)", () => {
  for (const q of LIVE_MISCLASSIFIED) assert.equal(classifyQuizItem(q).kind, "fogalmi", q.question);
});

test("a recall-címkéjű, de valódi használat (számol, dönt, átalakít, kiegészít, új példán azonosít) alkalmazás marad", () => {
  const live = [
    recall("Hogyan választod el: tan-ul-ó vagy ta-nu-ló?", ["tan-ul-ó", "ta-nu-ló", "tanu-ló"]),
    recall("Az asszony helyes elválasztása: ___", ["asz-szony", "as-szony", "assz-ony"], "fillGap"),
    recall("„Nagyon ___ , ezért felvette a kabátját.” — melyik szó illik a helyére?", ["fázott", "evett", "futott"]),
    recall("Melyik példa társalgási fordulat a felsoroltak közül?", ["őszintén szólva", "sokkal másabb", "hogy vagy?"]),
    // A tesztlecke (shared/fixtures/lesson-fusion.ts) recall-címkéjű számolása: a kérdés adja az adatokat.
    recall("A háromszög alapja 4 cm, magassága 2 cm. Mekkora a területe?", ["4 cm²", "8 cm²", "5 cm²"]),
    recall("Mennyi 12 + 8?", ["20", "18", "22"]),
    // Review #720 (Codex): alakválasztás új mondatban — címkétől függetlenül alkalmazás.
    recall("Egészítsd ki az új mondatot: Tegnap Anna ___ a boltba.", ["ment", "megy", "menni"], "fillGap"),
    recall("Tegnap Anna ___ a boltba.", ["ment", "megy", "menni"], "fillGap"),
    // Review #720 (Vercel): a leírt változás következménye alkalmazás.
    recall("Az alap marad, a magasság a kétszeresére nő. Hogyan változik a terület?", ["Nem változik", "Kétszeres lesz", "A felére csökken"]),
  ];
  for (const q of live) assert.equal(classifyQuizItem(q).kind, "alkalmazas", q.question);
  // Az önálló (helyzet nélküli) „Hogyan változik …?” és a tanult szólás kiegészítése felidézés marad.
  assert.equal(classifyQuizItem(recall("Hogyan változik lefelé haladva a hőmérséklet, a nyomás és a sűrűség?")).kind, "fogalmi");
  assert.equal(classifyQuizItem(recall("Egészítsd ki a szóláshasonlatot: Hallgat, ___ a sír.", ["mint", "akár", "ahogy"], "fillGap")).kind, "fogalmi");
});

test("alkalmazó (intent=apply) és címke nélküli kérdés besorolása nem romlik; megadott esetről döntés alkalmazás", () => {
  const apply = (question: string) => ({ intent: "apply", question, options: ["a", "b", "c"] });
  assert.equal(classifyQuizItem(apply("Melyik mondatban helyes a vessző használata: „A kutya ugat.”?")).kind, "alkalmazas");
  assert.equal(classifyQuizItem(apply("Az alap marad, a magasság a kétszeresére nő. Hogyan változik a terület?")).kind, "alkalmazas");
  // Élő apply-kérdések, amelyeket a #715 osztályozó „bizonytalan”-nak hagyott (nem számított): döntés / következtetés egy esetről.
  assert.equal(classifyQuizItem(apply("Ha a gyökérszőr sejtplazmája töményebb oldottanyag-koncentrációjú, mint a talajoldat, akkor mi igaz?")).kind, "alkalmazas");
  assert.equal(classifyQuizItem(apply("Ha egy kivágott fatörzsön sok évgyűrű látszik, mire következtethetsz?")).kind, "alkalmazas");
  assert.equal(classifyQuizItem(apply("A liliomfélék egyszikűek. Hány tagú virágszerkezetet vársz egy liliomféle virágában?")).kind, "alkalmazas");
  // A tényfelidézés alkalmazó címkével sem lesz alkalmazás.
  assert.equal(classifyQuizItem(apply("Melyik állítás hamis a bőrszövetre?")).kind, "fogalmi");
  // A felidéző címkéjű „Ha …” szabály-kérdés felidézés marad.
  assert.equal(classifyQuizItem(recall("Ha egy műveletsorban csak szorzás és osztás szerepel, milyen sorrendben számolunk?")).kind, "fogalmi");
});

// n tételes kvíz `a` alkalmazással, 2 fogalom (fogalmanként felidéző + alkalmazó címke).
const quizOf = (n: number, a: number) => Array.from({ length: n }, (_, i) => i < a
  ? { id: `a${i}`, intent: "apply", question: `Melyik mondatban helyes a(z) ${i}. alak: „A kutya ugat.”?`, options: ["a", "b", "c"], coversConceptIds: [i % 2 ? "c1" : "c2"] }
  : { id: `r${i}`, intent: "recall", question: `Mit jelent a(z) ${i}. fogalom?`, options: ["a", "b", "c"], coversConceptIds: [i % 2 ? "c1" : "c2"] });

test("felső határ: 75–85% nem blokkoló jelzés (nincs javító kör), 85% fölött blokkoló; az alsó határ blokkoló marad", () => {
  // 10 tétel, 2 fogalom: sáv 6–7 (pár-maximum 8). 8/10 = 80% → jelzés; 9/10 = 90% → blokkoló.
  const mid = { quiz: quizOf(10, 8), tasks: [] };
  assert.deepEqual(practiceQuotaProblems(mid, 2), [], "80%: nincs blokkoló kvóta-hiba");
  assert.deepEqual(practiceQuotaRepairIssues(mid, ["c1", "c2"]), [], "80%: nincs cserekérés");
  const notes = practiceQuotaFindings(mid, 2);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^quiz: 8\/10 alkalmazás \(80%\)/);
  assert.ok(!notes.some(isPracticeQuotaProblem), "a jelzés nem kvóta-hiba alakú (nem indít kört)");
  const high = { quiz: quizOf(10, 9), tasks: [] };
  const issues = practiceQuotaProblems(high, 2);
  assert.equal(issues.length, 1);
  assert.ok(isPracticeQuotaOverOnly(issues), "90%: a #715 szerinti egy célzott kör");
  assert.deepEqual(practiceQuotaFindings(high, 2), []);
  assert.ok(practiceQuotaRepairIssues(high, ["c1", "c2"]).length > 0);
  const low = { quiz: quizOf(10, 5), tasks: [] };
  assert.match(practiceQuotaProblems(low, 2).join(), /legalább 6 kell/, "50%: az alsó határ blokkoló");
  // Egész határ: 17/20 = 85% pontosan → még jelzés (a lebegőpontos 0,85·20 = 16,99… nem csúszhat alá).
  const edge = { quiz: [], tasks: Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, q: i < 17 ? `Számold ki: ${i} + 2 = ?` : "Mondd el a szabályt!", sample: i < 17 ? "3" : "szabály" })) };
  assert.deepEqual(practiceQuotaProblems(edge, 0), []);
  assert.equal(practiceQuotaFindings(edge, 0).length, 1);
});

test("a kiadott lecke minőségi jelzése a 75% feletti bankról megmarad (practice_high)", () => {
  const r = finalPracticeReport({ quiz: quizOf(10, 8), tasks: [] });
  assert.ok(r?.notes.some((n) => n.reason === "practice_high"));
});

test("a szerződéssor a pontos alkalmazás-kritériumot és a 85%-os határt mondja ki", () => {
  const line = practiceQuotaLine(12, 2, 8);
  assert.match(line, /számol, dönt, átalakít, kiegészít/);
  assert.match(line, /intent="recall"\) kérdés konkrét adattal, idézettel is felidézés marad/);
  assert.match(line, /85% fölött javító kör, alatta csak jelzés/);
  assert.doesNotMatch(line, /szám, idézet vagy leírt helyzet már alkalmazásnak számít/);
});

async function withQuota<T>(fn: () => Promise<T>): Promise<T> {
  const prev = process.env.STUDIO_PRACTICE_QUOTA;
  process.env.STUDIO_PRACTICE_QUOTA = "on";
  try { return await fn(); } finally { if (prev === undefined) delete process.env.STUDIO_PRACTICE_QUOTA; else process.env.STUDIO_PRACTICE_QUOTA = prev; }
}

test("gyártás: a 75–85%-os csomag egy hívással átmegy, javító kör nélkül, a jelzés a telemetriába (practice-quota-high) kerül", async () => {
  const lesson = standardFusionFixture();
  const e = structuredClone(lesson.experience!);
  // A tesztlecke teljes méretű csomagja 80% körüli alkalmazással: a kvízben 20/98, a feladatokban 10/59 tétel fogalmi felidézés.
  const quiz = e.quiz.map((q, i) => (i >= 2 && i <= 20 ? { ...q, question: `Mi a háromszög területének ${i}. tanult jellemzője?` } : q));
  const tasks = e.tasks.map((t, i) => (i >= 1 && i <= 9 ? { ...t, q: `Miért kell a(z) ${i}. esetben is az alaphoz tartozó magasságot használni?` } : t));
  const packet = { methods: e.methods, tasks, quiz, glossary: [] };
  assert.deepEqual(practiceQuotaProblems(packet, 1), [], "a fixtúra nem blokkoló");
  assert.equal(practiceQuotaFindings(packet, 1).length, 2, "mindkét bank a 75% felett, 85% alatt");
  const prompts: string[] = [];
  const tools: Array<[string, string[]]> = [];
  await withQuota(() => buildLessonExperience(lesson, [], {
    memory: "M",
    call: async (_s, user) => { prompts.push(user); return structuredClone(packet); },
    answerKeys: async () => new Map(),
    onToolFix: (tool, f) => { tools.push([tool, f]); },
  }));
  assert.equal(prompts.length, 1, `hívások: ${prompts.length} — a 75–85% nem indíthat javító kört`);
  const high = tools.filter(([t]) => t === "practice-quota-high").flatMap(([, f]) => f);
  assert.ok(high.length > 0 && high.every((f) => /nem blokkoló jelzés/.test(f)), JSON.stringify(tools).slice(0, 400));
});

const fixture = JSON.parse(readFileSync(new URL("../scripts/measure/fixtures/gyak-kvota-koltseg.json", import.meta.url), "utf8")) as CostFixture;

test("élő visszajátszás (11-27…11-29): a felső-jelzés szabállyal 89 kör elmarad, 85 célzott, 13 változatlan", () => {
  const post = replayQuotaPolicy(fixture.failures.filter((f) => f.at >= "2026-11-27"), "jelzes");
  assert.deepEqual(post.counts, { elmarad: 89, celzott: 85, valtozatlan: 13 });
});

test("becsült lecke-medián: 13,0 → 10,6–10,9 USD (#715: 11,2–11,5); a pontos kritérium pesszimista többlete mellett ≤ 11,4", () => {
  for (const share of [0.3, 0.5]) {
    const old = estimateAfterFix(fixture, { since: "2026-11-27", targetedOutputShare: share });
    const e = estimateAfterFix(fixture, { since: "2026-11-27", targetedOutputShare: share, policy: "jelzes" });
    const p = estimateAfterFix(fixture, { since: "2026-11-27", targetedOutputShare: share, policy: "jelzes", reclassification: true });
    assert.ok(e.after < old.after, `${e.after} < ${old.after}`);
    assert.ok(e.after >= 10.5 && e.after <= 11.0, `after ${e.after}`);
    assert.ok(p.after > e.after && p.after <= 11.4, `pesszimista ${p.after}`);
  }
});
