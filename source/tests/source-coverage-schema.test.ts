import test from "node:test";
import assert from "node:assert/strict";
import { sourceCoverageGate } from "../server/studio/gates/source-coverage-gate";
import { sourceVisualSchema, type SourceVisual } from "../shared/source-visuals";
import { decisionTreeParamsSchema, sourceVisualProblems } from "../shared/lesson-visual-params";

/* P-028 SK1c (docs/specs/2026-12-02-p028-sk1c-kapu-semahelyes.md): a fedettségi kapu ugyanazt tekinti kirajzolhatónak, mint a
   lecke lejátszója (`sourceVisualProblems`) — a ki nem rajzolható forrásábra nem „megjelent”. */

const V = (item: Record<string, unknown>): SourceVisual => sourceVisualSchema.parse({ sourceFile: "a.pdf", page: 1, role: "r", conceptIds: [], ...item });
const A = (animKind: string, params: unknown, id: string) => ({ kind: "animate", animKind, params, caption: "Felirat", coversConceptIds: ["c"], sourceVisualId: id });
const judge = (visual: SourceVisual, blocks: object[]) => {
  const r = sourceCoverageGate({ sections: [{ blocks }] }, [visual], []);
  return { shown: r.metrics.shown === 1, why: r.items[0].reason ?? "" };
};

const rows = (n: number) => Array.from({ length: n }, (_, i) => [`sor ${i + 1}`, `érték ${i + 1}`]);
const table = (n: number) => V({ id: "t1", kind: "table", data: { headers: ["név", "érték"], rows: rows(n) } });

test("C1/C2: 21 soros tábla — a lejátszó nem rajzolja ki, a kapu sem számolja megjelentnek", () => {
  const block = A("table", { headers: ["név", "érték"], rows: rows(21) }, "t1");
  assert.ok(sourceVisualProblems(block), "előfeltétel: a lejátszó elrejti");
  const r = judge(table(21), [block]);
  assert.equal(r.shown, false);
  assert.match(r.why, /^a hivatkozó ábra paraméterei hibásak — a lecke nem rajzolja ki \(/);
});

test("C1: ismeretlen kulcs a táblán (rejtett sor) — nem megjelent; ugyanaz kulcs nélkül megjelent", () => {
  const params = { headers: ["név", "érték"], rows: rows(3) };
  assert.equal(judge(table(3), [A("table", { ...params, hidden: true }, "t1")]).shown, false);
  assert.equal(judge(table(3), [A("table", params, "t1")]).shown, true, "kontroll: érvényes tábla");
});

test("A levél ismeretlen mezője mezőhiba, csak a további elágazás mélységi hiba", () => {
  const branch = (node: object) => ({ text: "kérdés", branches: [
    { label: "igen", node }, { label: "nem", node: { text: "más" } },
  ] });
  const parseLeaf = (leaf: object) => decisionTreeParamsSchema.safeParse({ root: branch(branch(leaf)) });
  assert.ok(parseLeaf({ text: "levél" }).success);
  const extra = parseLeaf({ text: "levél", hidden: true });
  assert.ok(!extra.success);
  assert.equal(extra.error.issues[0].code, "unrecognized_keys");
  assert.match(extra.error.issues[0].message, /hidden/);
  assert.doesNotMatch(extra.error.issues[0].message, /legfeljebb 3 szint/);
  const tooDeep = parseLeaf(branch({ text: "mély" }));
  assert.ok(!tooDeep.success);
  assert.match(tooDeep.error.issues[0].message, /legfeljebb 3 szint/);
});

test("C1: 4 szintű döntési fa — a megjelenítő legfeljebb 3 szintet rajzol", () => {
  const leaf = (t: string) => ({ text: t });
  const deep = { text: "gyökér", branches: [{ label: "a", node: { text: "k1", branches: [{ label: "b", node: { text: "k2", branches: [{ label: "c", node: leaf("levél") }, { label: "d", node: leaf("más") }] } }, { label: "e", node: leaf("x") }] } }, { label: "f", node: leaf("y") }] };
  // FOTERV-D3 (docs/specs/2026-12-02-foterv-d3-fa-3-szint.md): the source inventory item itself is at most 3 levels (a deeper one
  // is split on load); only the lesson block can still carry the 4-level tree the player refuses to draw.
  const shallow = { text: "gyökér", branches: [{ label: "a", node: { text: "k1", branches: [{ label: "b", node: leaf("k2") }, { label: "e", node: leaf("x") }] } }, { label: "f", node: leaf("y") }] };
  assert.throws(() => V({ id: "d1", kind: "decisionTree", data: { root: deep } }), /legfeljebb 3 szint/, "előfeltétel: 4 szintű forrástétel nincs");
  const tree = V({ id: "d1", kind: "decisionTree", data: { root: shallow } });
  const block = A("decisionTree", { root: deep }, "d1");
  assert.ok(sourceVisualProblems(block), "előfeltétel: 4 szint a lejátszón hibás");
  assert.equal(judge(tree, [block]).shown, false);
});

test("C1: 9 pontos szabálydoboz — nem megjelent; 8 ponttal megjelent", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => `szabály ${i + 1}`);
  const box9 = V({ id: "r1", kind: "ruleBox", data: { tone: "rule", items: items(8) } });
  assert.equal(judge(box9, [A("ruleBox", { tone: "rule", items: [...items(8), "szabály 9"] }, "r1")]).shown, false);
  assert.equal(judge(box9, [A("ruleBox", { tone: "rule", items: items(8) }, "r1")]).shown, true);
});

test("C3: érvényes blokk mellett a hibás nem változtat; nem-ábra blokk változatlanul mérődik", () => {
  const ok = A("table", { headers: ["név", "érték"], rows: rows(3) }, "t1");
  const bad = A("table", { headers: ["név", "érték"], rows: rows(3), hidden: true }, "t1");
  assert.equal(judge(table(3), [bad, ok]).shown, true);
  const ex = V({ id: "x1", kind: "exercise", data: { instruction: "Számold ki: 3 + 4", items: [] } });
  assert.equal(judge(ex, [{ kind: "example", problem: "Számold ki: 3 + 4", steps: ["3 + 4 = 7"], coversConceptIds: ["c"], sourceVisualId: "x1" }]).shown, true);
});
