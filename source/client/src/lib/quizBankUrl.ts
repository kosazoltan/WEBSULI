/**
 * Question bank S2 (plan `docs/specs/2026-12-02-kerdesbank-s2.md`): the game pages request the server's classroom variant
 * (`?classroom=N`, 0–12 — kanban #101 S1). Anything else (no grade, NaN, fraction, out of range) gets the parameterless full
 * bank: the server answers 400 for an invalid value.
 */
export function quizBankUrl(gameId: string, grade: number | null | undefined): string {
  const base = `/api/games/quiz-bank/${encodeURIComponent(gameId)}`;
  return typeof grade === "number" && Number.isInteger(grade) && grade >= 0 && grade <= 12 ? `${base}?classroom=${grade}` : base;
}

/**
 * Question bank fetcher for the game pages' React Query `queryFn` (review PRRT_kwDOQlQ6gc6-i8QR). A non-ok response THROWS:
 * returning an empty bank instead would be cached as fresh, successful data for the pages' 10-minute `staleTime`, so a
 * transient 500/429 would hide the recovered server's bank. On error `data` stays `undefined` and the page keeps its existing
 * fallback (material quizzes + the static bank); a query without data refetches on the next mount. `signal` lets React Query
 * abort a superseded download (e.g. the full bank started before the classroom grade was known).
 */
export async function fetchQuizBank<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { credentials: "include", signal });
  if (!res.ok) throw new Error(`quiz bank ${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}
