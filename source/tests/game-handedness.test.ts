import test from "node:test";
import assert from "node:assert/strict";

import { GAME_HAND_KEY, isLookZone, readHand, writeHand } from "../client/src/game-engine/handedness";

/** JK-1 (docs/specs/2026-11-26-jatek-kezesseg.md): a közös kezesség-preferencia tárolója. */

function memoryStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
}

test("alapérték jobbkezes; csak a „left” / „right” érték számít", () => {
  assert.equal(readHand(memoryStorage()), "right");
  assert.equal(readHand(memoryStorage({ [GAME_HAND_KEY]: "left" })), "left");
  assert.equal(readHand(memoryStorage({ [GAME_HAND_KEY]: "right" })), "right");
  assert.equal(readHand(memoryStorage({ [GAME_HAND_KEY]: "bal" })), "right", "ismeretlen érték → alapérték");
  assert.equal(readHand(null), "right", "tároló nélkül alapérték");
});

test("a régi játékkulcs tartalék: csak ha a közös kulcs nincs beállítva", () => {
  const legacy = "websuli.brainrot.hand";
  assert.equal(readHand(memoryStorage({ [legacy]: "left" }), legacy), "left");
  assert.equal(readHand(memoryStorage({ [legacy]: "left", [GAME_HAND_KEY]: "right" }), legacy), "right", "a közös választás az újabb");
});

test("írás: a közös kulcsba és (ha van) a régi kulcsba is; tárolóhiba nem dob", () => {
  const s = memoryStorage();
  writeHand(s, "left", "websuli.brainrot.hand");
  assert.equal(s.data.get(GAME_HAND_KEY), "left");
  assert.equal(s.data.get("websuli.brainrot.hand"), "left");
  const broken = { getItem: () => { throw new Error("privát mód"); }, setItem: () => { throw new Error("megtelt"); } };
  assert.doesNotThrow(() => writeHand(broken, "left"));
  assert.equal(readHand(broken), "right");
});

/*
 * Review #745 (Codex, Vercel, Copilot): balkezes módban a joystick jobbra kerül, ezért a kétujjas körbenézés zónája is tükröződik —
 * a szabad bal hüvelykujj a vászon BAL 60%-án néz körbe, a jobb 40% a joystické.
 */
test("körbenézés-zóna: jobbkezesnél a jobb 60%, balkezesnél tükrözve a bal 60%", () => {
  const w = 390;
  assert.equal(isLookZone(78, w, "right"), false, "jobbkezes: a bal 40% a joystické");
  assert.equal(isLookZone(300, w, "right"), true, "jobbkezes: a jobb oldalon körbenéz");
  assert.equal(isLookZone(78, w, "left"), true, "balkezes: x=78 (bal oldal) körbenéz");
  assert.equal(isLookZone(300, w, "left"), false, "balkezes: a jobb 40% a joystické");
  assert.equal(isLookZone(w * 0.6, w, "left"), true, "balkezes: a határ (60%) még körbenéz");
  assert.equal(isLookZone(10, 0, "left"), true, "ismeretlen szélességnél mindig körbenéz");
});
