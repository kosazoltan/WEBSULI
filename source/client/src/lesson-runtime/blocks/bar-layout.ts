/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): deterministic label layout of the bar chart.
 *
 * Measured defect (live audit, 2026-12-07): the old renderer wrote each category label centred under its bar, split into at most
 * two lines at 10 characters, whatever the slot width — with 5–10 bars the slot is 32–63 units, so „Neptunusz”, „Australopithecus”
 * or „10 × 10” ran into the neighbouring labels (26 published charts) and out of the frame.
 *
 * Now every label is wrapped (whole words only) to its own slot: 16 → 15 units (≈ 12 px on a 360 px phone), at most two lines.
 * If ANY label still does not fit, all bars get a number under them and the names are listed under the chart (`legend`), so the
 * chart reads the same way for every bar. A value that does not fit above its bar moves to the legend line as well.
 */
import { textWidth, wrapText } from "./label-text";

export type BarInput = { label: string; value: number }[];
export type BarLayout = {
  width: number; height: number; left: number; slot: number; barWidth: number; axisY: number; top: number;
  labels: { lines: string[]; size: number; lineHeight: number; y: number }[];
  valueSize: number;
  numbered: boolean;
  valuesInLegend: boolean;
};

export const BAR_WIDTH = 340;
export const BAR_MIN_FONT = 15;
const SIDE = 12, TOP = 30, PLOT = 154;

export const formatBarValue = (v: number) => `${Math.round(v * 100) / 100}`.replace(".", ",");

/** Whole-word wrap: null if a single word is wider than `max` (it would have to be broken). */
function wordWrap(text: string, max: number, size: number): string[] | null {
  const lines = wrapText(text, max, size, false);
  return lines.some((l) => l.endsWith("-") && !text.includes(l)) ? null : lines;
}

export function layoutBarChart(bars: BarInput): BarLayout {
  const n = bars.length;
  const slot = (BAR_WIDTH - 2 * SIDE) / n;
  const barWidth = Math.min(56, slot * 0.62);
  // Values above the bars: 16 → 15 units; if one still does not fit its slot, every value goes to the legend.
  const valueSize = bars.some((b) => textWidth(formatBarValue(b.value), 16, true) > slot - 2) ? BAR_MIN_FONT : 16;
  const valuesInLegend = bars.some((b) => textWidth(formatBarValue(b.value), valueSize, true) > slot - 2);
  let labels: BarLayout["labels"] | null = null;
  if (!valuesInLegend) for (const size of [16, BAR_MIN_FONT]) {
    const wrapped = bars.map((b) => wordWrap(b.label, slot - 6, size));
    if (wrapped.every((w) => w && w.length <= 2)) {
      labels = wrapped.map((lines) => ({ lines: lines!, size, lineHeight: size * 1.2, y: 0 }));
      break;
    }
  }
  const numbered = labels === null;
  if (!labels) labels = bars.map((_, i) => ({ lines: [String(i + 1)], size: 15, lineHeight: 18, y: 0 }));
  const axisY = TOP + PLOT;
  const lines = Math.max(...labels.map((l) => l.lines.length));
  for (const l of labels) l.y = axisY + 10 + l.size * 0.8;
  const height = Math.ceil(axisY + 10 + (lines - 1) * labels[0].lineHeight + labels[0].size + 8);
  return { width: BAR_WIDTH, height, left: SIDE, slot, barWidth, axisY, top: TOP, labels, valueSize, numbered, valuesInLegend };
}
