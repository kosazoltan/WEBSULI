import assert from "node:assert/strict";
import test from "node:test";

import { HOME_FILTER_SESSION_KEY, parseHomeFilter, restorableHomeFilter } from "../client/src/lib/home-filter-session";

// docs/specs/2026-12-06-mobil-szuro-megorzes.md
test("a kulcs lapszintű és beszédes", () => {
  assert.equal(HOME_FILTER_SESSION_KEY, "websuli:home-filter");
});

test("érvényes alakok: évfolyam, „Mind” (null) és csoport", () => {
  assert.deepEqual(parseHomeFilter(JSON.stringify({ classroom: 9, track: null })), { classroom: 9, track: null });
  assert.deepEqual(parseHomeFilter(JSON.stringify({ classroom: null, track: null })), { classroom: null, track: null });
  assert.deepEqual(parseHomeFilter(JSON.stringify({ classroom: null, track: "gimi6" })), { classroom: null, track: "gimi6" });
  assert.deepEqual(parseHomeFilter(JSON.stringify({ classroom: 0, track: null })), { classroom: 0, track: null });
});

test("sérült vagy idegen tartalom: nincs visszaállítás", () => {
  for (const raw of [null, undefined, "", "nem json", "5", "null", "[]", JSON.stringify({ classroom: "9", track: null }),
    JSON.stringify({ classroom: 2.5, track: null }), JSON.stringify({ classroom: -1, track: null }),
    JSON.stringify({ classroom: 9, track: 7 }), JSON.stringify({ classroom: 9 }), JSON.stringify({ track: null })]) {
    assert.equal(parseHomeFilter(raw), null, String(raw));
  }
});

test("csak létező évfolyam / csoport állítható vissza", () => {
  const has = (g: number) => g === 5 || g === 9;
  const hasTrack = (t: string) => t === "gimi6";
  assert.deepEqual(restorableHomeFilter({ classroom: 9, track: null }, has, hasTrack), { classroom: 9, track: null });
  assert.equal(restorableHomeFilter({ classroom: 3, track: null }, has, hasTrack), null);
  assert.deepEqual(restorableHomeFilter({ classroom: null, track: null }, has, hasTrack), { classroom: null, track: null });
  assert.deepEqual(restorableHomeFilter({ classroom: null, track: "gimi6" }, has, hasTrack), { classroom: null, track: "gimi6" });
  assert.equal(restorableHomeFilter({ classroom: null, track: "ismeretlen" }, has, hasTrack), null);
  assert.equal(restorableHomeFilter(null, has, hasTrack), null);
});
