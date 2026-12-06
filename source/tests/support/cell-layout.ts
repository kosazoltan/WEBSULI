/**
 * WORD-GRID-E2E-LASSU (docs/specs/2026-12-06-word-grid-e2e-lassu.md): layout checks for the 360 px word-grid E2E.
 *
 * The test used to call one Playwright `expect` per cell and per cell PAIR: 196 word-search cells + 60 crossword cells gave
 * 21,392 expect calls, measured at 8.1 s of pure step bookkeeping on an idle machine (9.0 s with tracing) and 30–50 s under the
 * 3-worker heavy E2E load, while the same comparison as a plain loop takes ~1 ms. These helpers return every offending cell /
 * pair so the test asserts each list with ONE expect — same conditions, same tolerance, a fuller failure message.
 */
export type CellBox = { x: number; y: number; r: number; b: number };

/** Sub-pixel rounding tolerance used by the review #616 layout checks. */
export const CELL_TOLERANCE_PX = 0.5;

/** Cells whose horizontal extent leaves the block by more than the tolerance, as `"<index>: <left>–<right>"`. */
export function cellsOutside(boxes: readonly CellBox[], outer: { x: number; width: number }): string[] {
  const left = outer.x - CELL_TOLERANCE_PX, right = outer.x + outer.width + CELL_TOLERANCE_PX;
  return boxes.flatMap((c, i) => (c.x >= left && c.r <= right ? [] : [`${i}: ${c.x}–${c.r}`]));
}

/** Every cell pair that overlaps by more than the tolerance on BOTH axes, as `"<i> és <j>"` (i < j, in index order). */
export function overlappingPairs(boxes: readonly CellBox[]): string[] {
  const pairs: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const overlap = Math.min(a.r, b.r) - Math.max(a.x, b.x) > CELL_TOLERANCE_PX && Math.min(a.b, b.b) - Math.max(a.y, b.y) > CELL_TOLERANCE_PX;
      if (overlap) pairs.push(`${i} és ${j}`);
    }
  }
  return pairs;
}
