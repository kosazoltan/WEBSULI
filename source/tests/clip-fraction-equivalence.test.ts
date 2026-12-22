import { test } from "node:test";
import assert from "node:assert/strict";
import { codeClipSystemPrompt, teachingVisualProblems } from "../server/lesson-clips-code";
import { codeClipDraftSchema, type CodeVisual } from "../shared/clip-scene";

// A jóváhagyott hatodikos minta. A mistake.wrong szándékosan hamis.
const sample = codeClipDraftSchema.parse({
  title: "Miért ugyanannyi a kétharmad és a négyhatod?",
  steps: [
    {role: "hook", say: "Ha minden szeletet kettévágunk, több lesz a sütemény?", visual: {kind: "title", text: "Több lesz a sütemény?"}},
    {role: "terms", say: "Az egész három egyenlő részből áll. Kettőt kijelöltünk. Ez kétharmad.", visual: {kind: "fraction", num: 2, den: 3, label: "Kétharmad"}},
    {role: "rule", say: "Bővítéskor a számlálót és a nevezőt is ugyanazzal a pozitív egész számmal szorozzuk.", visual: {kind: "formula", parts: [{t: "2 × 2", note: "számláló"}, {t: "3 × 2", note: "nevező"}]}},
    {role: "why", say: "Minden harmadot kettévágunk. A kijelölt terület határa közben a helyén marad.", visual: {kind: "fraction", num: 4, den: 6, label: "Négyhatod"}},
    {role: "proof", say: "A hat egyenlő részből négy színes. A két tört értéke megegyezik.", visual: {kind: "equation", lines: ["2 × 2 = 4", "3 × 2 = 6"], result: "2/3 = 4/6"}},
    {role: "example", say: "Hol van a négyhatod a számegyenesen? Pontosan ott, ahol a kétharmad.", visual: {kind: "numberLine", from: 0, to: 1, marks: [{value: 0.6666666666666666, label: "2/3 = 4/6"}]}},
    {role: "mistake", say: "Ha csak a nevezőt duplázod, kéthatodot kapsz. A számlálót is duplázd meg!", visual: {kind: "mistake", wrong: "2/3 = 2/6", right: "2/3 = 4/6", why: "Mindkettőt szorozd!"}},
    {role: "recap", say: "A felosztás finomabb lett, az érték ugyanaz maradt. Hogyan bővítenéd az egykettedet?", visual: {kind: "recap", bullets: ["Számláló és nevező ugyanazzal szorozva", "A tört értéke változatlan"]}},
  ],
});
const source = "Törtek bővítése. 2 × 2 = 4, 3 × 2 = 6, ezért 2/3 = 4/6.";

function problems(visual: CodeVisual) {
  const role = visual.kind === "mistake" ? "mistake" : visual.kind === "numberLine" ? "example" : "proof";
  return teachingVisualProblems({ ...sample, steps: sample.steps.map(s => s.role === role ? { ...s, visual } : s) }, source);
}

test("A hatodikos minta elfogadható, a hibás eredmény viszont javítandó", () => {
  assert.deepEqual(teachingVisualProblems(sample, source), []);
  const proof = sample.steps.find(s => s.role === "proof")!.visual;
  assert.ok(proof.kind === "equation");
  assert.match(problems({ ...proof, result: "2/3 = 2/6" }).join(" "), /2\/3 = 2\/6/);
});

test("Az összes tag pontos értéke és a nevezők is számítanak", () => {
  for (const line of ["2/3 = 4/6 = 5/9", "2/3=1/3=4/6", "0/0 = 0/0", "1/2 = 1/0", "9007199254740992/1=9007199254740993/1"]) {
    assert.ok(problems({ kind: "equation", lines: ["2 × 2 = 4", line] }).some(e => e.includes(line)), line);
  }
  for (const line of ["2 / 3 = 4/6 = 6/9", "−1/2 = 2/-4", "0/1 = 0/3", "x/3 = 2/6", "2/3 = 2/6 + 1/3", "Dátum: 2/3 = 2/6?", "2/3 = 2/6 = x"]) {
    assert.deepEqual(problems({ kind: "equation", lines: ["2 × 2 = 4", line] }), [], line);
  }
});

test("A képlet, a számegyenes felirata és a helyes javítás is ellenőrzött", () => {
  const bad = "2/3 = 2/6";
  const visuals: CodeVisual[] = [
    { kind: "formula", parts: [{ t: "2 × 2 = 4" }, { t: bad }] },
    { kind: "numberLine", from: 0, to: 1, marks: [{ value: 2/3, label: bad }] },
    { kind: "mistake", wrong: "2/3 = 1/6", right: bad },
  ];
  for (const visual of visuals) assert.ok(problems(visual).some(e => e.includes(bad)), visual.kind);
});

test("A forráshoz kötött bővítési útmutató minden családhoz eljut", () => {
  for (const family of ["play", "studio", "cinema"] as const) {
    assert.equal(codeClipSystemPrompt(family, null, "A történet szereplői"), codeClipSystemPrompt(family));
    assert.match(codeClipSystemPrompt(family, null, source), /törtek bővítését.*fraction.*numberLine/);
  }
});
