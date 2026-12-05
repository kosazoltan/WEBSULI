import test from "node:test";
import assert from "node:assert/strict";
import * as sv from "../shared/source-visuals";
import { DECISION_TREE_MAX_DEPTH } from "../shared/lesson-visual-params";
import type { SourceDecisionNode } from "../shared/source-visuals";

/* docs/specs/2026-12-02-foterv-d3-fa-3-szint.md (FOTERV-D3): the source inventory's decision tree is at most 3 levels deep (the
   lesson renderer's limit); a deeper, otherwise well-formed tree is split deterministically into several ≤3-level trees. */

const base = { sourceFile: "lap.pdf", page: 2, role: "Szófaj eldöntése.", conceptIds: ["c1"] };
const ctx = { fileNames: ["lap.pdf"], conceptIds: new Set(["c1"]) };
const leaf = (text: string): SourceDecisionNode => ({ text });
const depthOf = (n: SourceDecisionNode): number => 1 + Math.max(0, ...(n.branches ?? []).map((b) => depthOf(b.node)));
type TreeData = { root: SourceDecisionNode; continues?: string; continuedIn?: string[] };

/** 4 levels: root → (A → (A1 → [x, y]) | A2) | B. Only A1 (a level-3 node) has branches below level 3. */
const fourLevels: SourceDecisionNode = {
  text: "Mit jelöl a szó?",
  branches: [
    { label: "dolgot", node: { text: "Élőlényt?", branches: [
      { label: "igen", node: { text: "Embert?", branches: [{ label: "igen", node: leaf("személynév") }, { label: "nem", node: leaf("állatnév") }] } },
      { label: "nem", node: leaf("tárgynév") },
    ] } },
    { label: "cselekvést", node: leaf("ige") },
  ],
};

test("D3 R1: the source tree limit equals the renderer limit (3)", () => {
  assert.equal(sv.SOURCE_VISUAL_TREE_DEPTH, 3);
  assert.equal(sv.SOURCE_VISUAL_TREE_DEPTH, DECISION_TREE_MAX_DEPTH);
  assert.equal(sv.sourceVisualSchema.safeParse({ ...base, id: "t1", kind: "decisionTree", data: { root: fourLevels } }).success, false);
  assert.match(sv.SOURCE_VISUALS_CONTRACT, /legfeljebb 3 szint/);
  assert.match(sv.SOURCE_VISUALS_CONTRACT_IMAGES, /legfeljebb 3 szint/);
});

test("D3 R2/R3: a 4-level tree becomes two ≤3-level trees with a cross-reference", () => {
  const out = sv.sanitizeSourceVisuals([{ ...base, id: "t1", title: "Szófajok", kind: "decisionTree", data: { root: fourLevels } }], ctx);
  assert.deepEqual(out.dropped, []);
  assert.deepEqual(out.visuals.map((v) => v.id), ["t1", "t1-1"]);
  const [parent, child] = out.visuals.map((v) => (v.kind === "decisionTree" ? (v.data as TreeData) : assert.fail("kind")));
  for (const t of [parent, child]) assert.ok(depthOf(t.root) <= 3);
  // The cut node stays in the parent as a leaf with its text unchanged; its subtree is the child tree's root.
  assert.deepEqual(parent.root.branches?.[0].node.branches?.[0].node, leaf("Embert?"));
  assert.deepEqual(child.root, fourLevels.branches?.[0].node.branches?.[0].node);
  assert.deepEqual(parent.continuedIn, ["t1-1"]);
  assert.equal(child.continues, "t1");
  assert.equal(parent.continues, undefined);
  const second = out.visuals[1];
  assert.equal(second.title, "Embert? (folytatás)");
  assert.equal(second.page, 2);
  assert.deepEqual(second.conceptIds, ["c1"]);
});

test("D3 R2: a 5-level chain is split repeatedly until every tree is ≤3 levels; the split is deterministic", () => {
  const chain = (depth: number): SourceDecisionNode => (depth <= 1 ? leaf("vége") : { text: `kérdés ${depth}`, branches: [{ label: "igen", node: chain(depth - 1) }, { label: "nem", node: leaf(`kilép ${depth}`) }] });
  const run = () => sv.sanitizeSourceVisuals([{ ...base, id: "lanc", kind: "decisionTree", data: { root: chain(5) } }], ctx);
  const out = run();
  assert.deepEqual(out.dropped, []);
  for (const v of out.visuals) assert.ok(v.kind === "decisionTree" && depthOf((v.data as TreeData).root) <= 3, v.id);
  assert.deepEqual(out.visuals.map((v) => v.id), ["lanc", "lanc-1"]);
  assert.deepEqual(JSON.stringify(run()), JSON.stringify(out));
  // A ≤3-level tree is untouched (no cross-reference fields).
  const flat = sv.sanitizeSourceVisuals([{ ...base, id: "t3", kind: "decisionTree", data: { root: chain(3) } }], ctx);
  assert.deepEqual(flat.visuals.map((v) => v.id), ["t3"]);
  assert.deepEqual(Object.keys(flat.visuals[0].data as object), ["root"]);
});

test("D3 R2: split ids stay within the 12-character id rule", () => {
  const out = sv.sanitizeSourceVisuals([{ ...base, id: "abcdefghijkl", kind: "decisionTree", data: { root: fourLevels } }], ctx);
  assert.deepEqual(out.dropped, []);
  assert.deepEqual(out.visuals.map((v) => v.id), ["abcdefghijkl", "abcdefghij-1"]);
});

test("D3 R4: loading a stored map splits an old 4-level tree instead of dropping it", () => {
  const stored = [{ name: "lap.pdf", visuals: [{ ...base, id: "t1", kind: "decisionTree", data: { root: fourLevels } }] }];
  const loaded = sv.visualsOfSourceFiles(stored);
  assert.deepEqual(loaded.map((v) => v.id), ["t1", "t1-1"]);
});

test("D3 R5: the inventory schema version is bumped", () => {
  assert.equal(sv.SOURCE_VISUALS_SCHEMA_VERSION, 3);
});
