import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { FreeList, SlotPool } from "../client/src/lib/spaceAsteroid/instancePool";

/**
 * G-15a POOL (kanban #85 K.4/4–5): rocks live in InstancedMesh slots, bullets come from a free list.
 * The allocators are pure; the wiring guard checks the page no longer builds a rock mesh per spawn.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const page = readFileSync(join(root, "client/src/pages/SpaceAsteroidQuiz.tsx"), "utf8");
const code = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

test("SlotPool: acquire is idempotent and dense; full pool refuses", () => {
  const p = new SlotPool(3);
  assert.equal(p.acquire(10), 0);
  assert.equal(p.acquire(11), 1);
  assert.equal(p.acquire(10), 0, "same id keeps its slot");
  assert.equal(p.acquire(12), 2);
  assert.equal(p.acquire(13), null, "capacity reached");
  assert.equal(p.count, 3);
  assert.deepEqual([...p.ids()], [10, 11, 12]);
});

test("SlotPool: release swaps the last slot into the hole (count stays dense)", () => {
  const p = new SlotPool(4);
  for (const id of [1, 2, 3, 4]) p.acquire(id);
  const moved = p.release(2);
  assert.deepEqual(moved, { id: 4, from: 3, to: 1 });
  assert.equal(p.count, 3);
  assert.equal(p.slotOf(4), 1);
  assert.equal(p.slotOf(2), undefined);
  assert.deepEqual([...p.ids()], [1, 4, 3]);
  assert.equal(p.release(3), null, "releasing the last slot moves nothing");
  assert.equal(p.release(99), null, "unknown id is a no-op");
  assert.equal(p.count, 2);
  assert.equal(p.acquire(5), 2, "freed capacity is reused");
});

test("FreeList: reuses released objects before creating new ones", () => {
  let made = 0;
  const fl = new FreeList(() => ({ n: ++made }));
  const a = fl.take();
  const b = fl.take();
  assert.equal(fl.created, 2);
  fl.give(a);
  assert.equal(fl.available, 1);
  assert.equal(fl.take(), a, "released object comes back");
  assert.equal(fl.created, 2, "no new object while the free list had one");
  fl.give(b);
  fl.give(b);
  assert.equal(fl.available, 1, "double give is ignored");
});

test("wiring: the page renders rocks through the instanced pool, not a per-spawn rock mesh", () => {
  assert.match(code, /new RockInstances\(/, "the scene owns a RockInstances pool");
  const perSpawn = code.match(/buildRockMesh\(/g) ?? [];
  assert.ok(perSpawn.length === 0, `no per-spawn rock mesh build (found ${perSpawn.length} buildRockMesh calls)`);
  assert.doesNotMatch(code, /bulletMeshById\.forEach\([\s\S]{0,200}bulletsRef\.current\.some\(/, "dead-bullet scan is O(n), not some() per mesh");
  assert.match(code, /bulletPool\.(take|give)\(/, "bullets come from the free list");
});
