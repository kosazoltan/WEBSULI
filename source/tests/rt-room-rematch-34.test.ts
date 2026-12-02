import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ROOM_TIMING,
  createRoom,
  nextWakeMs,
  reduceRoom,
  type RoomConfig,
  type RoomEvent,
  type RoomState,
} from "../shared/duel/room-machine";
import { createQuestionProvider } from "../server/realtime/question-provider";

/*
 * M-1 (kanban #73, P-018): 3–4 fős szobában a visszavágó alatti kilépés ne ragassza be a maradókat
 * (terv: docs/specs/2026-12-01-parbaj-szoba-kilepes.md).
 */

const cfg: RoomConfig = { provider: createQuestionProvider() };
const T0 = 1_700_000_000_000;
const A = "PAaaaaaaaaa";
const B = "PBbbbbbbbbb";
const C = "PCccccccccc";

function ok(s: RoomState, ev: RoomEvent, at: number): RoomState {
  const r = reduceRoom(s, ev, at, cfg);
  assert.equal(r.error, undefined, `váratlan hiba: ${r.error} (${ev.type})`);
  return r.state;
}

/** Befejezett meccs a megadott vendégekkel (A a gazda). */
function finished(guests: string[]): { s: RoomState; t: number } {
  let s = createRoom({ code: "ABCDEF", gameId: "parbaj", mode: "duel", seed: "secret-seed", host: { playerId: A, nickname: "A", avatar: null, grade: 5 }, nowMs: T0 });
  for (const id of guests) {
    s = ok(s, { type: "join", playerId: id, nickname: id.slice(1, 2), avatar: null, grade: 5 }, T0 + 10);
    s = ok(s, { type: "ready", playerId: id, ready: true }, T0 + 20);
  }
  s = ok(s, { type: "start", playerId: A }, T0 + 100);
  let t = T0 + 100 + DEFAULT_ROOM_TIMING.countdownMs;
  s = ok(s, { type: "tick" }, t);
  for (let i = 0; i < 200 && s.phase !== "finished"; i++) {
    t = Math.max(t + 1, nextWakeMs(s, cfg)!);
    s = ok(s, { type: "tick" }, t);
  }
  assert.equal(s.phase, "finished");
  return { s, t };
}

describe("3 fős szoba: kilépés a visszavágó-kérés alatt (#73)", () => {
  it("nem kérő kilép → a kérés él, a maradó elfogadása visszaszámlálást indít", () => {
    let { s, t } = finished([B, C]);
    s = ok(s, { type: "rematch", playerId: A }, t + 10);
    assert.equal(s.rematch?.status, "pending");
    s = ok(s, { type: "leave", playerId: C }, t + 20);
    assert.equal(s.rematch?.status, "pending", "a 2 maradó kérése él");
    s = ok(s, { type: "ready", playerId: B, ready: true }, t + 30);
    assert.equal(s.phase, "countdown", "B elfogadása indít");
  });

  it("a már elfogadó B mellett a még nem válaszoló C kilép → azonnal indul", () => {
    let { s, t } = finished([B, C]);
    s = ok(s, { type: "rematch", playerId: A }, t + 10);
    s = ok(s, { type: "ready", playerId: B, ready: true }, t + 20);
    assert.equal(s.phase, "lobby", "C még nem fogadott el");
    s = ok(s, { type: "leave", playerId: C }, t + 30);
    assert.equal(s.phase, "countdown", "a maradók mind elfogadták");
  });

  it("a kérő kilép → „lejárt”, a maradók újra kérhetnek", () => {
    let { s, t } = finished([B, C]);
    s = ok(s, { type: "rematch", playerId: A }, t + 10);
    s = ok(s, { type: "leave", playerId: A }, t + 20);
    assert.equal(s.rematch?.status, "expired");
    s = ok(s, { type: "rematch", playerId: B }, t + 30);
    assert.equal(s.rematch?.status, "pending");
    assert.equal(s.rematch?.by, B);
    s = ok(s, { type: "ready", playerId: C, ready: true }, t + 40);
    assert.equal(s.phase, "countdown");
  });

  it("kirúgás a visszavágó alatt (gazda) ugyanígy: a kérés él", () => {
    let { s, t } = finished([B, C]);
    s = ok(s, { type: "rematch", playerId: B }, t + 10);
    s = ok(s, { type: "kick", playerId: A, target: C }, t + 20);
    assert.equal(s.rematch?.status, "pending");
    s = ok(s, { type: "ready", playerId: A, ready: true }, t + 30);
    assert.equal(s.phase, "countdown");
  });
});

describe("2 fős szoba: változatlan", () => {
  it("a másik fél kilép a kérés alatt → „left”", () => {
    let { s, t } = finished([B]);
    s = ok(s, { type: "rematch", playerId: A }, t + 10);
    s = ok(s, { type: "leave", playerId: B }, t + 20);
    assert.equal(s.rematch?.status, "left");
  });
});

describe("3 fős szoba: lejárt kérés a türelmi idő végén (#73, review)", () => {
  it("C kapcsolata t=0-kor megszakad, a kérés lejár; a t=60 s-os kiesés nem indít a lejárt kérésből", () => {
    let { s, t } = finished([B, C]);
    s = ok(s, { type: "disconnect", playerId: C }, t);
    s = ok(s, { type: "rematch", playerId: A }, t + 15_000);
    s = ok(s, { type: "ready", playerId: B, ready: true }, t + 16_000);
    assert.equal(s.phase, "lobby", "C még nem fogadott el");
    s = ok(s, { type: "tick" }, t + DEFAULT_ROOM_TIMING.reconnectGraceMs);
    assert.equal(s.phase, "lobby", "lejárt kérésből nem indulhat visszaszámlálás");
    assert.equal(s.rematch?.status, "expired");
  });

  it("C a határidőn belül esik ki → a maradók elfogadott kérése indul", () => {
    let { s, t } = finished([B, C]);
    s = ok(s, { type: "disconnect", playerId: C }, t);
    s = ok(s, { type: "rematch", playerId: A }, t + 30_000);
    s = ok(s, { type: "ready", playerId: B, ready: true }, t + 31_000);
    s = ok(s, { type: "tick" }, t + DEFAULT_ROOM_TIMING.reconnectGraceMs);
    assert.equal(s.phase, "countdown", "a még élő kérés indul");
  });
});
