/**
 * Advent calendar — points and the small gift (docs/specs/2026-12-01-advent-pont.md P3, P5). Pure module: no clock, DOM or database.
 * Every solved door is worth 10 points (a repaired door too — no first-try bonus); the solved doors of EVERY round of the season add
 * up, so asking for a new round never takes points away. The server computes the value from the stored attempts.
 */
import { ADVENT_DOORS, doorState, type DoorRecord } from "./rules";

export const ADVENT_POINTS_PER_DOOR = 10;
/** At this many points (10 solved doors) the learner gets the "Adventi csillag" gift. */
export const ADVENT_GIFT_POINTS = 100;

export function adventPoints(doorsByRound: Readonly<Record<number, Readonly<Record<number, DoorRecord | undefined>> | undefined>>, maxRepairs: number): number {
  let solved = 0;
  for (const records of Object.values(doorsByRound)) {
    if (!records) continue;
    for (let day = 1; day <= ADVENT_DOORS; day++) {
      const attempts = records[day]?.attempts ?? [];
      if (attempts.length > 0 && doorState({ unlocked: true, attempts, maxRepairs }) === "solved") solved++;
    }
  }
  return solved * ADVENT_POINTS_PER_DOOR;
}

export function adventGiftEarned(points: number): boolean {
  return points >= ADVENT_GIFT_POINTS;
}

/** True only when this answer moved the learner across the gift line (the one moment the surprise may play by itself). */
export function adventGiftJustEarned(before: number, after: number): boolean {
  return !adventGiftEarned(before) && adventGiftEarned(after);
}
