/**
 * Szökőár — a figura vízszintes korlátja a kirajzolt teste szerint (kanban #197, terv:
 * docs/specs/2026-12-02-szokoar-figura-szel.md).
 *
 * Tiszta modul: a mag rögzített 8–92 %-os korlátja álló nézetben (360–390 px széles játéktér) kevés — a figura (deszkával)
 * kirajzolt fél szélessége nagyobb, mint 8 %, így a szélen részben kilóg. Ez a függvény a kirajzolt kiterjedésből és a talppont
 * vetítéséből adja meg azt a legszélső helyet (%), amelynél a teste még a képen belül marad.
 */

/** The core's base bounds (%): the sim and tests run with these; the drawn body can only narrow them. */
export const X_EDGE_MIN = 8;
export const X_EDGE_MAX = 92;
/** Margin from the screen edge (px). */
export const X_EDGE_PAD_PX = 4;

/**
 * @param widthPx stage width (px)
 * @param extLeftPx drawn body extent left of the anchor (px)
 * @param extRightPx drawn body extent right of the anchor (px)
 * @param depthScale projection scale of the anchor relative to the z = 0 plane (3D: CAM_DIST / (CAM_DIST - PLAYER_Z); flat: 1)
 */
export function edgeLimitPct(widthPx: number, extLeftPx: number, extRightPx: number, depthScale = 1, padPx = X_EDGE_PAD_PX): { min: number; max: number } {
  if (!(widthPx > 0) || !Number.isFinite(extLeftPx) || !Number.isFinite(extRightPx) || !(depthScale > 0)) return { min: X_EDGE_MIN, max: X_EDGE_MAX };
  const span = widthPx * depthScale;
  const min = Math.max(X_EDGE_MIN, (0.5 - (widthPx / 2 - Math.max(0, extLeftPx) - padPx) / span) * 100);
  const max = Math.min(X_EDGE_MAX, (0.5 + (widthPx / 2 - Math.max(0, extRightPx) - padPx) / span) * 100);
  if (min > max) return { min: 50, max: 50 };
  return { min, max };
}
