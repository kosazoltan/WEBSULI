# FLAKE-BLOCK-CRAFT-REAL-TOUCH — Kockavadász: the player never starts on a tree canopy

## Problem (measured 2026-12-13)

- `block-craft-real-touch.spec.ts` (real touch, no test hook) failed 2/2 in the nightly full E2E on main `cef35463` and in the
  e2eextradocs chain; alone, on an exclusive slot, too. With a fixed date: 12-11 → 2/2 PASS, 12-13 → 2/2 FAIL (same code).
- The world is a daily seed (`seedFrom(gameId, dayKey())`, world = `seedFrom(id, seed, "world", run, level)`). A node model of the
  start (`findVoxelSpawn` + `pickStartLook` with the page's `groundStartTarget` filter) shows: on 12-13, run 1 (the first run
  after Start) the player spawns ON A TREE CANOPY (y = 11, LEAVES under the feet); every nearby hit is a leaf, the start-look filter
  excludes leaves, so the crosshair points at nothing: the child taps „Bányász” and nothing happens (the E24 live bug again).
  December run 0: the 25th, 26th, 29th, 30th have the same canopy spawn.

## Root cause

`findVoxelSpawn` takes the first spiral column whose top block is ANY solid block — LEAVES and LOG included.

## Design

`findVoxelSpawn` only accepts a column whose standing block is ground (not LEAVES / LOG); the fallback stays as before.

## Non-goals

- No change to world generation, tree placement, the start-look filter (`groundStartTarget`) or the rune-ore placement.
- No change to other games' spawn logic.

## Edge cases

- A skipped column (canopy / trunk / surface mob on top) falls through to the next spiral column; the spiral radius stays 12.
- A column topped by a creeper / zombie / skeleton / spider is skipped too (a mob is `vSolid`, never a standing surface).
- If no column qualifies, the old fallback position is returned unchanged.
- The start look is checked after `startLevel` has placed the rune ore (the page's order), and the final hit must pass the same
  filter as the page (ground target, not leaves, not above the eye, not rune ore).

## Acceptance (EARS)

- [ ] WHEN a Kockavadász world of any day of Dec 2026 – Jan 2027 × runs 0–3 × the 5 levels is generated, THE spawn SHALL stand on
      ground (not LEAVES / LOG / a mob).
- [ ] WHEN the start look is picked after `startLevel`, THE raycast hit within 3.2 SHALL be mineable and pass the page's ground
      filter and not be rune ore.
- [ ] IF no spiral column qualifies, THEN `findVoxelSpawn` SHALL return the unchanged fallback position.
- [ ] `block-craft-real-touch.spec.ts` passes locally on today's date.
