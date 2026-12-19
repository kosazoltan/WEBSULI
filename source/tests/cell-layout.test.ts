import assert from "node:assert/strict";
import { test } from "node:test";

import { CELL_TOLERANCE_PX, cellsOutside, overlappingPairs, type CellBox } from "./support/cell-layout";

/**
 * WORD-GRID-E2E-LASSU (docs/specs/2026-12-06-word-grid-e2e-lassu.md): the 360 px word-grid E2E collects the offending cells /
 * cell pairs with these helpers and asserts each list with ONE expect (instead of ~21k per-pair expects). These tests prove
 * the list-based check catches exactly what the old per-cell / per-pair expects caught (same 0.5 px tolerance).
 */
const grid = (n: number, cols: number, size = 20, gap = 2): CellBox[] =>
  Array.from({ length: n }, (_, k) => {
    const x = (k % cols) * (size + gap), y = Math.floor(k / cols) * (size + gap);
    return { x, y, r: x + size, b: y + size };
  });

test("cell-layout: the tolerance is the review #616 value (0.5 px)", () => {
  assert.equal(CELL_TOLERANCE_PX, 0.5);
});

test("cell-layout: a proper 14×14 grid inside the block has no outside cell and no overlapping pair", () => {
  const boxes = grid(196, 14);
  const outer = { x: 0, width: 14 * 22 - 2 };
  assert.deepEqual(cellsOutside(boxes, outer), []);
  assert.deepEqual(overlappingPairs(boxes), []);
});

test("cell-layout: a cell leaving the block by more than 0.5 px is reported (left and right), 0.5 px is tolerated", () => {
  const outer = { x: 10, width: 100 };
  const boxes: CellBox[] = [
    { x: 9.5, y: 0, r: 20, b: 10 }, // left edge exactly at the tolerance → ok
    { x: 9.4, y: 20, r: 20, b: 30 }, // 0.6 px left → outside
    { x: 100, y: 40, r: 110.5, b: 50 }, // right edge exactly at the tolerance → ok
    { x: 100, y: 60, r: 110.6, b: 70 }, // 0.6 px right → outside
  ];
  assert.deepEqual(cellsOutside(boxes, outer).map((s) => s.split(":")[0]), ["1", "3"]);
});

test("cell-layout: pairs overlapping by more than 0.5 px in BOTH axes are reported, 0.5 px or one-axis overlap is not", () => {
  const a: CellBox = { x: 0, y: 0, r: 10, b: 10 };
  assert.deepEqual(overlappingPairs([a, { x: 9.5, y: 0, r: 20, b: 10 }]), [], "0.5 px horizontal overlap is tolerated");
  assert.deepEqual(overlappingPairs([a, { x: 9.4, y: 9.4, r: 20, b: 20 }]), ["0 és 1"], "0.6 px in both axes overlaps");
  assert.deepEqual(overlappingPairs([a, { x: 5, y: 10, r: 15, b: 20 }]), [], "touching rows do not overlap");
  assert.deepEqual(overlappingPairs([a, { x: 5, y: 9.5, r: 15, b: 20 }]), [], "0.5 px vertical overlap is tolerated");
  assert.deepEqual(overlappingPairs([a, { x: 5, y: 9.4, r: 15, b: 20 }]), ["0 és 1"]);
});

test("cell-layout: every pair is compared — a cell duplicated deep in a 196-cell grid yields exactly its pairs", () => {
  const boxes = grid(196, 14);
  boxes.push({ ...boxes[150] }); // index 196 sits on top of cell 150
  boxes.push({ ...boxes[3], x: boxes[3].x + 5, r: boxes[3].r + 5 }); // index 197 straddles cells 3 and 4
  assert.deepEqual(overlappingPairs(boxes), ["3 és 197", "4 és 197", "150 és 196"]);
});
