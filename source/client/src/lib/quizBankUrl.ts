/**
 * Question bank S2 (plan `docs/specs/2026-12-02-kerdesbank-s2.md`): the game pages request the server's classroom variant
 * (`?classroom=N`, 0–12 — kanban #101 S1). Anything else (no grade, NaN, fraction, out of range) gets the parameterless full
 * bank: the server answers 400 for an invalid value.
 */
export function quizBankUrl(gameId: string, grade: number | null | undefined): string {
  const base = `/api/games/quiz-bank/${encodeURIComponent(gameId)}`;
  return typeof grade === "number" && Number.isInteger(grade) && grade >= 0 && grade <= 12 ? `${base}?classroom=${grade}` : base;
}
