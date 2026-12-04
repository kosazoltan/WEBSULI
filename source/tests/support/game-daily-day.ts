import { getTodaysPick, type DailyGameId } from "../../client/src/lib/dailyChallenge";

/**
 * E2E-GWP-ASTEROID: the daily challenge (`getTodaysPick`, FNV-1a of the local date) adds a `daily_1` badge to the winner's
 * result screen on the game's own day — the result layout is calendar-dependent. Tests pin the browser clock to the game's
 * daily-challenge day so they are deterministic AND measure the longest (daily-badge) content.
 */
export function dailyChallengeDay(gameId: DailyGameId, from = "2026-12-01"): string {
  const start = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < 366; i += 1) {
    const day = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    if (getTodaysPick(day).game === gameId) return day;
  }
  throw new Error(`no daily-challenge day for ${gameId}`);
}

/** Local noon of the game's daily-challenge day (noon: far from midnight in any time zone the test browser may use). */
export function dailyChallengeNoon(gameId: DailyGameId): Date {
  return new Date(`${dailyChallengeDay(gameId)}T12:00:00`);
}
