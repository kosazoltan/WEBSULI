import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { adventNow } from "../shared/advent/calendar";
import { ADVENT_GIFT_POINTS, ADVENT_POINTS_PER_DOOR, adventGiftEarned, adventPoints } from "../shared/advent/points";
import type { DoorRecord } from "../shared/advent/rules";
import { buildAdventState } from "../server/advent/routes";
import type { AdventRow } from "../server/advent/store";

/**
 * ADVENT-PONT (docs/specs/2026-12-01-advent-pont.md P3, P5): every solved door is worth 10 points (a repaired one too), the points of
 * every round of the season add up, and the server computes them from the stored attempts.
 */
const at = (correct: boolean) => ({ questionId: "q", pick: 0, correct, at: "2026-12-05T10:00:00Z" });
const door = (...results: boolean[]): DoorRecord => ({ attempts: results.map(at) });

// Round 1: first-try solved, repaired, still repairable, failed for good. Round 2: one solved door.
const doors: AdventRow["doors"] = {
  1: { 1: door(true), 2: door(false, true), 3: door(false), 4: door(false, false, false) },
  2: { 1: door(true) },
};

test("ADVENT-PONT: 10 points per solved door, 100 points for the gift", () => {
  assert.equal(ADVENT_POINTS_PER_DOOR, 10);
  assert.equal(ADVENT_GIFT_POINTS, 100);
});

test("ADVENT-PONT: points count every solved door of every round; repairable and failed doors give none", () => {
  assert.equal(adventPoints(doors, 2), 30);
  assert.equal(adventPoints({}, 2), 0);
  // A repaired door is worth the same as a first-try one (no first-try bonus).
  assert.equal(adventPoints({ 1: { 5: door(false, false, true) } }, 2), 10);
});

test("ADVENT-PONT: the gift is earned at exactly 100 points (10 solved doors)", () => {
  assert.equal(adventGiftEarned(90), false);
  assert.equal(adventGiftEarned(100), true);
  assert.equal(adventGiftEarned(240), true);
  const ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, door(true)]));
  assert.equal(adventGiftEarned(adventPoints({ 1: ten }, 2)), true);
});

test("ADVENT-PONT: the server state carries the points computed from the stored row (not from the client)", () => {
  const row: AdventRow = {
    id: "r", season: 2026, subjectKind: "device", subjectId: "D", grade: 5, round: 2, plan: {}, doors,
    finishedAt: null, passedAt: null, mailedTo: [], createdAt: new Date(0), updatedAt: new Date(0),
  };
  const resolution = { subject: { kind: "device" as const, id: "D", grade: null, firstName: null }, pairing: "none" as const };
  const now = adventNow(new Date("2026-12-05T10:00:00Z"));
  assert.equal(buildAdventState(now, resolution, row).points, 30);
  assert.equal(buildAdventState(now, resolution, null).points, 0);
});

test("ADVENT-PONT review (#752): the busy guard runs before the solved-door praise branch (no praise view on top of a pending /open)", () => {
  const source = readFileSync(fileURLToPath(new URL("../client/src/pages/AdventCalendar.tsx", import.meta.url)), "utf8");
  const onDoor = source.slice(source.indexOf("const onDoor = "), source.indexOf("const answer = async"));
  const busy = onDoor.indexOf("if (busy)");
  const praise = onDoor.indexOf('door.state === "solved"');
  assert.ok(busy > 0 && praise > 0, "both branches exist in onDoor");
  assert.ok(busy < praise, "the busy guard comes before the praise branch");
});
