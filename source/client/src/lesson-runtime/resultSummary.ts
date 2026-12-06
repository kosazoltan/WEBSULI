/**
 * MOBIL-EREDMENY-UTJA (docs/specs/2026-12-06-mobil-eredmeny-utja.md): readable practice result instead of the raw JSON download —
 * right / partial / wrong counts, a short per-chapter breakdown and the ids to review. Pure module (unit-tested).
 */
export type ResultItemState = "right" | "partial" | "wrong";
export type ResultItem = { id: string; sectionIndex: number; state: ResultItemState };
export type ResultChapter = { index: number; heading: string; right: number; total: number };
export type ResultSummary = { right: number; partial: number; wrong: number; total: number; chapters: ResultChapter[]; mistakeIds: string[] };

export function summarizeResult(items: readonly ResultItem[], headings: readonly string[]): ResultSummary {
  const chapters = new Map<number, ResultChapter>();
  for (const item of items) {
    const chapter = chapters.get(item.sectionIndex) ?? { index: item.sectionIndex, heading: headings[item.sectionIndex] ?? `${item.sectionIndex + 1}. fejezet`, right: 0, total: 0 };
    chapter.total += 1;
    if (item.state === "right") chapter.right += 1;
    chapters.set(item.sectionIndex, chapter);
  }
  const count = (state: ResultItemState) => items.filter(item => item.state === state).length;
  return {
    right: count("right"), partial: count("partial"), wrong: count("wrong"), total: items.length,
    chapters: [...chapters.values()].sort((a, b) => a.index - b.index),
    mistakeIds: items.filter(item => item.state !== "right").map(item => item.id),
  };
}

/** One plain line for a child: "3 jó · 1 részben jó · 2 rossz válasz" (empty partial / wrong buckets are left out). */
export function summaryCounts({ right, partial, wrong }: Pick<ResultSummary, "right" | "partial" | "wrong">): string {
  return [`${right} jó`, partial ? `${partial} részben jó` : "", wrong ? `${wrong} rossz` : ""].filter(Boolean).join(" · ") + " válasz";
}
