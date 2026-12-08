import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as layer from "../client/src/game-engine/mobile/modalLayer";

/*
 * G-7 (#74) review: while the pause menu holds the game frames, the frame clock must not count the pause as play time
 * (Brain Rot / Szökőár measured a 16 → 266 ms jump right after "Folytatás"), and a viewport resize during the pause must
 * not clear the frozen frame (the deferred resize runs right before the next real frame).
 */

let clock = 0;
let queue: FrameRequestCallback[] = [];
Object.defineProperty(globalThis, "performance", { value: { now: () => clock }, configurable: true, writable: true });
(globalThis as unknown as { requestAnimationFrame: (cb: FrameRequestCallback) => number }).requestAnimationFrame = (cb) => {
  queue.push(cb);
  return queue.length;
};
(globalThis as unknown as { cancelAnimationFrame: (id: number) => void }).cancelAnimationFrame = () => {};

/** Runs every queued animation frame at time `t` (the clock moves there first). */
function flush(t: number): void {
  clock = t;
  const run = queue;
  queue = [];
  for (const cb of run) cb(t);
}

describe("pause-held game frames (G-7 review)", () => {
  it("the first frame after a 5 s pause sees a normal frame gap, not the pause", () => {
    const dts: number[] = [];
    let last: number | null = null;
    const loop = (t: number) => {
      dts.push(last === null ? 0 : t - last);
      last = t;
      layer.requestGameFrame(loop);
    };
    layer.requestGameFrame(loop);
    flush(1_000);
    flush(1_016);
    clock = 1_020;
    layer.setPauseMenuOpen(true);
    flush(1_032); // the frame requested at 1016 still runs (pause opened after it was scheduled)
    assert.equal(queue.length, 0, "while paused, nothing is scheduled");
    clock = 6_020;
    layer.setPauseMenuOpen(false);
    flush(6_036);
    const resumed = dts[dts.length - 1];
    assert.ok(resumed <= 50, `the resumed frame gap is ${resumed} ms (the 5 s pause leaked into play time)`);
    flush(6_052);
    assert.equal(dts[dts.length - 1], 16, "later frames keep the normal cadence");
  });

  it("a frame queued before the pause that fires during it (background tab) never makes game time run backwards", () => {
    const times: number[] = [];
    const loop = (t: number) => {
      times.push(t);
      layer.requestGameFrame(loop);
    };
    queue = [];
    layer.requestGameFrame(loop);
    flush(20_000);
    clock = 20_010;
    layer.setPauseMenuOpen(true);
    flush(29_000); // the tab comes back while still paused: the frame queued before the pause fires now
    clock = 30_000;
    layer.setPauseMenuOpen(false);
    flush(30_016);
    flush(30_032);
    for (let i = 1; i < times.length; i++) {
      assert.ok(times[i]! >= times[i - 1]!, `game time went backwards: ${times.join(", ")}`);
    }
    assert.ok(times[times.length - 1]! - times[times.length - 2]! <= 50, `normal cadence after resume: ${times.join(", ")}`);
  });

  it("a resize during the pause is deferred until the frames flow again, once", () => {
    let resized = 0;
    const onResize = () => {
      resized += 1;
    };
    layer.runWhenFramesFlow(onResize);
    assert.equal(resized, 1, "without a pause it runs at once");
    layer.setPauseMenuOpen(true);
    layer.runWhenFramesFlow(onResize);
    layer.runWhenFramesFlow(onResize);
    assert.equal(resized, 1, "during the pause the frozen frame is kept (no resize)");
    layer.setPauseMenuOpen(false);
    assert.equal(resized, 2, "after the pause the deferred resize runs once");
  });
});
