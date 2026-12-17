/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): deterministic layout of the set (Venn) figure.
 *
 * Measured defect (live audit, 2026-12-07): the old renderer drew every label at a fixed point in a 360-unit view box, without
 * wrapping — set names centred 140 units apart at 15 px bold, the universe text and the "none" count on the same baseline. Any set
 * name longer than ~16 characters ran into the other one and out of the frame; a long universe ran over the "none" count.
 *
 * This layout never places two labels on the same spot:
 * - set names sit OUTSIDE the circles, in their own column (A left, B right, C under its circle), wrapped to the column width;
 *   the font shrinks one step (19 → 17) before the band grows taller — never below 17 (≈ 13.9 px on a 360 px phone);
 * - region values are centred in their region and wrapped to its width; a value that still does not fit is replaced by a numbered
 *   marker and listed under the figure (`legend`);
 * - the universe text is wrapped to the bottom band and leaves room for the "none" count on its first line.
 * The view box grows downwards with the text instead of letting text overflow. Widths are estimated with a conservative
 * per-character model (the bold Lexend lesson font is the widest one in use); the E2E spec measures the real glyph boxes.
 */

import { textWidth, wrapText } from "./label-text";

export type VennRegionKey = "A" | "B" | "C" | "AB" | "AC" | "BC" | "ABC" | "none";
export type VennInput = { sets: string[]; regions?: Partial<Record<VennRegionKey, number | string>>; universe?: string };
export type VennText = { key: string; role: "set" | "region" | "universe" | "none"; lines: string[]; x: number; y: number; size: number; bold: boolean; anchor: "start" | "middle" | "end"; lineHeight: number };
export type VennLayout = { width: number; height: number; circles: { x: number; y: number; r: number }[]; texts: VennText[]; legend: { marker: string; key: VennRegionKey; value: string }[] };
export type Box = { l: number; t: number; r: number; b: number };

export const VENN_WIDTH = 360;
export const VENN_MIN_FONT = 17;
const EDGE = 14;
const LINE = 1.25;
const MARKERS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧"];

/** The box of a laid-out text in view-box units (ascent ≈ 0.8 em above the baseline, descent ≈ 0.25 em below). */
export function textBox(t: VennText): Box {
  const w = Math.max(...t.lines.map((l) => textWidth(l, t.size, t.bold)));
  const l = t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - w : t.x - w / 2;
  return { l, r: l + w, t: t.y - t.size * 0.8, b: t.y + (t.lines.length - 1) * t.lineHeight + t.size * 0.25 };
}

function fitLabel(text: string, max: number, maxLines: number, bold: boolean, sizes: number[]): { lines: string[]; size: number } {
  for (const size of sizes) {
    const lines = wrapText(text, max, size, bold);
    if (lines.length <= maxLines) return { lines, size };
  }
  const size = sizes[sizes.length - 1];
  return { lines: wrapText(text, max, size, bold), size };
}

const MEMBERS: Record<Exclude<VennRegionKey, "none">, number[]> = { A: [0], B: [1], C: [2], AB: [0, 1], AC: [0, 2], BC: [1, 2], ABC: [0, 1, 2] };

/** Which circles contain the point. */
export function membership(circles: VennLayout["circles"], x: number, y: number): number[] {
  return circles.map((c, i) => (Math.hypot(x - c.x, y - c.y) < c.r ? i : -1)).filter((i) => i >= 0);
}

/** True if the whole box lies in the region `key` (inside its circles, outside the others), keeping `gap` from every outline. */
export function boxInRegion(circles: VennLayout["circles"], box: Box, key: VennRegionKey, gap = 2): boolean {
  const inside = key === "none" ? [] : MEMBERS[key].filter((i) => i < circles.length);
  const pts: [number, number][] = [];
  for (let i = 0; i <= 4; i++) for (const y of [box.t, (box.t + box.b) / 2, box.b]) pts.push([box.l + ((box.r - box.l) * i) / 4, y]);
  return pts.every(([x, y]) => circles.every((c, i) => {
    const d = Math.hypot(x - c.x, y - c.y);
    return inside.includes(i) ? d <= c.r - gap : d >= c.r + gap;
  }));
}

export function layoutVenn(p: VennInput): VennLayout {
  const three = p.sets.length >= 3;
  const texts: VennText[] = [];
  const legend: VennLayout["legend"] = [];
  const mid = VENN_WIDTH / 2;
  const colW = mid - EDGE - 8;
  // Set names A and B: a column each, above the circles.
  const heads = [0, 1].map((i) => fitLabel(p.sets[i], colW, 3, true, [19, VENN_MIN_FONT]));
  const top = EDGE + 6;
  const bandH = Math.max(...heads.map((h) => (h.lines.length - 1) * h.size * LINE + h.size)) + 4;
  const r = three ? 70 : 85;
  const cy = top + bandH + 10 + r;
  const centres = three ? [{ x: 140, y: cy }, { x: 220, y: cy }, { x: 180, y: cy + 65 }] : [{ x: 135, y: cy }, { x: 225, y: cy }];
  const circles = centres.map((c) => ({ ...c, r }));
  heads.forEach((h, i) => {
    const w = Math.max(...h.lines.map((l) => textWidth(l, h.size, true)));
    const lo = i === 0 ? EDGE : mid + 8, hi = i === 0 ? mid - 8 : VENN_WIDTH - EDGE;
    const x = Math.min(Math.max(circles[i].x, lo + w / 2), hi - w / 2);
    const firstBase = top + h.size * 0.8 + (bandH - 4 - ((h.lines.length - 1) * h.size * LINE + h.size));
    texts.push({ key: `set${i}`, role: "set", lines: h.lines, x, y: firstBase, size: h.size, bold: true, anchor: "middle", lineHeight: h.size * LINE });
  });
  let bottom = Math.max(...circles.map((c) => c.y + c.r)) + 10;
  if (three) {
    const h = fitLabel(p.sets[2], VENN_WIDTH - 2 * EDGE, 3, true, [19, VENN_MIN_FONT]);
    const base = bottom + h.size * 0.8;
    texts.push({ key: "set2", role: "set", lines: h.lines, x: mid, y: base, size: h.size, bold: true, anchor: "middle", lineHeight: h.size * LINE });
    bottom = base + (h.lines.length - 1) * h.size * LINE + h.size * 0.25 + 8;
  }
  // Region values: centred in the region, wrapped to its width, else a numbered marker + legend line.
  const spots: Partial<Record<Exclude<VennRegionKey, "none">, { x: number; y: number; w: number }>> = three
    ? { A: { x: 112, y: cy - 18, w: 44 }, B: { x: 248, y: cy - 18, w: 44 }, C: { x: 180, y: cy + 100, w: 60 }, AB: { x: 180, y: cy - 30, w: 26 }, AC: { x: 141, y: cy + 48, w: 26 }, BC: { x: 219, y: cy + 48, w: 26 }, ABC: { x: 180, y: cy + 22, w: 30 } }
    : { A: { x: 95, y: cy, w: 78 }, B: { x: 265, y: cy, w: 78 }, AB: { x: 180, y: cy, w: 70 } };
  let none: VennText | null = null;
  for (const [key, raw] of Object.entries(p.regions ?? {}) as [VennRegionKey, number | string][]) {
    const value = String(raw);
    if (key === "none") { none = { key, role: "none", lines: [value], x: VENN_WIDTH - EDGE, y: 0, size: VENN_MIN_FONT, bold: true, anchor: "end", lineHeight: VENN_MIN_FONT * LINE }; continue; }
    const spot = spots[key];
    if (!spot || (key.includes("C") && !three)) continue;
    const numeric = typeof raw === "number" || /^[\d\s≤≥<>=~+−-]{1,6}$/.test(value);
    const size = VENN_MIN_FONT;
    const lines = numeric ? [value] : wrapText(value, spot.w, size, true);
    const lh = size * LINE;
    const t: VennText = { key, role: "region", lines, x: spot.x, y: spot.y - ((lines.length - 1) * lh) / 2 + size * 0.3, size, bold: true, anchor: "middle", lineHeight: lh };
    if (boxInRegion(circles, textBox(t), key)) texts.push(t);
    else {
      const marker = MARKERS[legend.length] ?? "*";
      legend.push({ marker, key, value });
      texts.push({ ...t, lines: [marker], size: 17, y: spot.y + 17 * 0.3, lineHeight: 17 * LINE });
    }
  }
  // Give the outside region its own row if it would crowd the universe label.
  const available = VENN_WIDTH - 2 * EDGE;
  const separate = none && textWidth(none.lines[0], none.size, true) > available / 3;
  const reserved = none && !separate ? textWidth(none.lines[0], none.size, true) + 12 : 0;
  const size = VENN_MIN_FONT;
  const base = bottom + size * 0.8;
  if (p.universe) {
    const lines = wrapText(p.universe, available - reserved, size, false);
    texts.push({ key: "universe", role: "universe", lines, x: EDGE, y: base, size, bold: false, anchor: "start", lineHeight: size * LINE });
    bottom += lines.length * size * LINE;
  }
  if (none) {
    const lines = wrapText(none.lines[0], available, none.size, true);
    const y = separate ? bottom + size * 0.8 : base;
    texts.push({ ...none, lines, y });
    bottom = Math.max(bottom, y + (lines.length - 1) * none.lineHeight + size * 0.45);
  }
  if (p.universe || none) bottom += 8;
  return { width: VENN_WIDTH, height: Math.ceil(bottom + 6), circles, texts, legend };
}
