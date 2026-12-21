import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, seedFrom } from "../shared/game-rng";
import { BLOCK_CRAFT_GAME_ID, BLOCK_CRAFT_LEVELS, createRuneMine, genCfgFor } from "../client/src/lib/blockcraft/core";
import {
  CREEPER, LEAVES, LOG, PLAYER_EYE, RUNE_ORE, ZOMBIE, findVoxelSpawn, generateVoxelWorld, groundStartTarget, lookDirection,
  pickStartLook, raycastVoxel, vGet, vMineable, type VoxelHit,
} from "../client/src/lib/voxelcraft";

// FLAKE-BLOCK-CRAFT-REAL-TOUCH (docs/specs/2026-12-13-kockavadasz-spawn-lomb.md): the world is a daily seed; on some days the
// player spawned on a tree canopy, the start look (which skips leaves) found nothing and the child's taps mined nothing.
const days: string[] = [];
for (const [y, m, last] of [[2026, 12, 31], [2027, 1, 31]] as const) for (let d = 1; d <= last; d++) days.push(`${y}-${m}-${d}`);

test("every daily world: the spawn stands on ground (never on leaves / a trunk) and the start look hits a mineable block", () => {
  const bad: string[] = [];
  for (const day of days) {
    const seed = seedFrom(BLOCK_CRAFT_GAME_ID, day);
    for (let run = 0; run <= 3; run++) {
      for (let idx = 0; idx < BLOCK_CRAFT_LEVELS.length; idx++) {
        const world = generateVoxelWorld(genCfgFor(BLOCK_CRAFT_LEVELS[idx]!), createRng(seedFrom(BLOCK_CRAFT_GAME_ID, seed, "world", run, idx)).next);
        const spawn = findVoxelSpawn(world);
        const under = vGet(world, Math.floor(spawn.x), Math.floor(spawn.y) - 1, Math.floor(spawn.z));
        // the page's order: startLevel places the rune ore into the world BEFORE the start look is picked
        const baseYaw = Math.PI * 0.25;
        const facing = lookDirection(baseYaw, 0);
        createRuneMine({
          seed: seedFrom(seed, run), questions: () => null, minGapMs: 0, player: () => spawn, movePlayer: () => {},
        }).startLevel(world, idx, { x: facing.x, z: facing.z });
        // the page's start look: ground targets only (no leaves, nothing above the eye), never the rune ore
        const ground = groundStartTarget(spawn.y);
        const accept = (h: VoxelHit) => ground(h) && h.t !== RUNE_ORE;
        const look = pickStartLook(world, spawn, baseYaw, -0.5, 3.2, accept);
        const d = lookDirection(look.yaw, look.pitch);
        const hit = raycastVoxel(world, spawn.x, spawn.y + PLAYER_EYE, spawn.z, d.x, d.y, d.z, 3.2);
        if (under === LEAVES || under === LOG || under === CREEPER || under === ZOMBIE || !hit || !vMineable(hit.t) || !accept(hit)) {
          bad.push(`${day} run ${run} level ${idx + 1}: under=${under} target=${hit ? hit.t : "none"}`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], `${bad.length} bad starts, e.g. ${bad.slice(0, 5).join("; ")}`);
});
