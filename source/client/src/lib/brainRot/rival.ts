/**
 * J5b-1 — the rival thief (plan `docs/specs/2026-12-02-j5b1-brainrot-rivalis.md`, R1–R6).
 *
 * Pure module (no DOM, no randomness): the rival walks in a straight line to the nearest FREE creature, slides along the
 * arena walls (its position is clamped into the arena), and its tempo follows the difficulty band by ±20%. After a steal it
 * carries the creature away for `RIVAL_CARRY_MS` (no hunting), which caps the steal rate from above. The caller (the core)
 * deactivates the returned creature and emits the event.
 */

/** Base tempo (u/s) at band 0.5 — well below the hunter (`PLAYER_SPEED` 1.05 u/s): the child can always outrun it. */
export const RIVAL_SPEED = 0.2;
/** ±20% tempo span over the band (plan J5b 2.). */
export const RIVAL_TEMPO_SPAN = 0.2;
/** Reach (u) added to the creature radius. */
export const RIVAL_REACH = 0.05;
export const RIVAL_RADIUS = 0.07;
/** After a steal the rival carries its prey away for this long (world ms) and does not hunt. */
export const RIVAL_CARRY_MS = 22_500; // A 90 mp-es alapmenet negyede.
/** The rival enters after the tutorial stretch (world ms). */
export const RIVAL_START_MS = 5000;
/**
 * J5b-2: a steal within this distance (u) of the hunter opens a steal-back duel. The source plan's "≤ 3 units" would be the
 * whole board in today's unit (u = the shorter board side); measured with the sim (`docs/specs/2026-12-02-j5b2-brainrot-visszalopas-vegrehajtas.md`).
 */
export const STEAL_BACK_RANGE = 0.4;
/** J5b-2: the world slow-motion factor while a steal-back duel question is open (plan J5b 3.: `slowMo: 0.35`). */
export const STEAL_BACK_SLOW_MO = 0.35;

/** J5b-2: is the hunter close enough to the rival to duel for the creature it has just stolen? */
export function inStealBackRange(rv: Rival, px: number, py: number): boolean {
  return Math.hypot(rv.x - px, rv.y - py) <= STEAL_BACK_RANGE;
}

export type RivalPrey = { active: boolean; state: string; x: number; y: number; r: number };

export type Rival = {
  x: number;
  y: number;
  r: number;
  /** Creatures stolen so far (free steals + escapes from a wrong cage). */
  caught: number;
  /** Remaining carry pause (world ms). */
  carryMs: number;
};

/** The rival starts in the lower-left corner (the hunter starts at the centre, the question card is at the top). */
export function createRival(arenaW: number, arenaH: number): Rival {
  return { x: Math.max(RIVAL_RADIUS, arenaW * 0.15), y: Math.max(RIVAL_RADIUS, arenaH * 0.92 - RIVAL_RADIUS), r: RIVAL_RADIUS, caught: 0, carryMs: 0 };
}

/** Tempo (u/s) for a difficulty band 0..1 (clamped; invalid band → the middle). */
export function rivalTempo(band: number): number {
  const b = Number.isFinite(band) ? Math.min(1, Math.max(0, band)) : 0.5;
  return RIVAL_SPEED * (1 - RIVAL_TEMPO_SPAN + 2 * RIVAL_TEMPO_SPAN * b);
}

/** The nearest active, free creature (null: none). */
export function pickRivalTarget<T extends RivalPrey>(rv: Rival, creatures: readonly T[]): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const c of creatures) {
    if (!c.active || c.state !== "free") continue;
    const d = Math.hypot(c.x - rv.x, c.y - rv.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * One rival step (world time). Returns the creature it reached this step (now stolen: `caught` incremented, carry pause
 * started) or null. Deterministic: depends only on its inputs.
 */
export function stepRival<T extends RivalPrey>(rv: Rival, creatures: readonly T[], dtMs: number, band: number, arenaW: number, arenaH: number, canSteal = true): T | null {
  if (!(dtMs > 0)) return null;
  if (rv.carryMs > 0) {
    rv.carryMs = Math.max(0, rv.carryMs - dtMs);
    if (rv.carryMs > 0) return null;
  }
  const target = pickRivalTarget(rv, creatures);
  if (!target) return null;
  const dx = target.x - rv.x;
  const dy = target.y - rv.y;
  const d = Math.hypot(dx, dy);
  const reach = RIVAL_REACH + target.r;
  if (d > reach) {
    const stepLen = Math.min(d, rivalTempo(band) * (dtMs / 1000));
    // Straight line; clamping into the arena makes it slide along a wall instead of leaving.
    rv.x = Math.min(arenaW - rv.r, Math.max(rv.r, rv.x + (dx / d) * stepLen));
    rv.y = Math.min(arenaH - rv.r, Math.max(rv.r, rv.y + (dy / d) * stepLen));
    if (Math.hypot(target.x - rv.x, target.y - rv.y) > reach) return null;
  }
  // Keep pursuing while the hunter is busy. Recheck the nearest free prey next step instead of reserving it.
  if (!canSteal) return null;
  rv.caught += 1;
  rv.carryMs = RIVAL_CARRY_MS;
  return target;
}
