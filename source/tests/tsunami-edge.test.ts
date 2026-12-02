import assert from "node:assert/strict";
import { test } from "node:test";

import { X_EDGE_MAX, X_EDGE_MIN, edgeLimitPct } from "../client/src/lib/tsunami/edge";
import { createWaterCore } from "../client/src/lib/tsunami/water";

test("#197: narrow portrait stage — the bound keeps the drawn body (anchor ± extent) inside the stage", () => {
  const w = 390;
  const ext = { l: 38, r: 44 };
  const k = 22 / 21.5;
  const { min, max } = edgeLimitPct(w, ext.l, ext.r, k);
  assert.ok(min > X_EDGE_MIN, `min ${min} > 8`);
  assert.ok(max < X_EDGE_MAX, `max ${max} < 92`);
  const sx = (fx: number) => w / 2 + (fx / 100 - 0.5) * w * k;
  assert.ok(sx(min) - ext.l >= 3.99, `left edge ${sx(min) - ext.l}`);
  assert.ok(sx(max) + ext.r <= w - 3.99, `right edge ${sx(max) + ext.r}`);
});

test("#197: wide stage keeps the base 8–92 % bounds; bad input falls back to them", () => {
  assert.deepEqual(edgeLimitPct(844, 30, 30, 1), { min: X_EDGE_MIN, max: X_EDGE_MAX });
  assert.deepEqual(edgeLimitPct(0, 30, 30), { min: X_EDGE_MIN, max: X_EDGE_MAX });
  assert.deepEqual(edgeLimitPct(390, Number.NaN, 30), { min: X_EDGE_MIN, max: X_EDGE_MAX });
  assert.deepEqual(edgeLimitPct(40, 30, 30), { min: 50, max: 50 });
});

test("#197: the core honours setXBounds and never leaves the base 8–92 % range", () => {
  const core = createWaterCore({ seed: 1, difficulty: "easy" });
  core.input.holdWater = true;
  core.setXBounds(15, 85);
  core.input.move = -1;
  for (let i = 0; i < 200; i++) core.step(16);
  assert.ok(core.state().x >= 15 - 1e-9, `left ${core.state().x}`);
  core.input.move = 1;
  for (let i = 0; i < 300; i++) core.step(16);
  assert.ok(core.state().x <= 85 + 1e-9, `right ${core.state().x}`);
  core.setXBounds(-50, 150);
  core.input.move = 1;
  for (let i = 0; i < 300; i++) core.step(16);
  assert.ok(core.state().x <= X_EDGE_MAX + 1e-9);
});
