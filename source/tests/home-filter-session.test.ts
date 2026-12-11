import assert from "node:assert/strict";
import test from "node:test";

import { readFileSync } from "node:fs";
import { HOME_FILTER_SESSION_KEY, homeFilterTabId, parseHomeFilter, restorableHomeFilter, revalidatedHomeFilter } from "../client/src/lib/home-filter-session";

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

/* Review-kör #877 (Codex, Vercel, Sourcery). */

test("#877: a mentett szűrő a lapé — másolt sessionStorage (opener / új lap) idegen lap-azonosítóval nem áll vissza", () => {
  const raw = JSON.stringify({ classroom: 9, track: null, tab: "a1" });
  assert.deepEqual(parseHomeFilter(raw, "a1"), { classroom: 9, track: null });
  assert.equal(parseHomeFilter(raw, "b2"), null);
  assert.equal(parseHomeFilter(JSON.stringify({ classroom: 9, track: null }), "a1"), null, "lap-azonosító nélküli (régi) érték sem");
  const win = { name: "" };
  const id = homeFilterTabId(win);
  assert.match(win.name, new RegExp(id));
  assert.equal(homeFilterTabId(win), id, "ugyanabban a lapban stabil");
  assert.notEqual(homeFilterTabId({ name: "" }), id, "új lap (üres window.name) új azonosítót kap");
  assert.equal(homeFilterTabId({ name: "lecke" }), "lecke", "nevesített ablak neve az azonosító, nem írjuk át");
});

test("#877: frissült lista után a már nem létező csoport / évfolyam szűrője a helyes alapra áll vissza", () => {
  const has = (g: number) => g === 5 || g === 9;
  const assigned = (t: string) => t === "gimi6";
  assert.equal(revalidatedHomeFilter({ classroom: 9, track: null }, has, assigned, 5), null);
  assert.equal(revalidatedHomeFilter({ classroom: null, track: "gimi6" }, has, assigned, 5), null, "a hozzárendelt (üres) csoport marad");
  assert.deepEqual(revalidatedHomeFilter({ classroom: null, track: "torolt" }, has, assigned, 5), { classroom: 5, track: null });
  assert.deepEqual(revalidatedHomeFilter({ classroom: 3, track: null }, has, assigned, 5), { classroom: null, track: null });
});

test("#877: a komponens a szálak szerint köti be (admin, évfolyamváltás, betöltés közbeni váltás, hozzárendelt csoport, mentés)", () => {
  const list = readFileSync(new URL("../client/src/components/UserFileList.tsx", import.meta.url), "utf8");
  assert.match(list, /appliedGrade\.current = "admin";\s*setSelectedClassroom\(null\);\s*setSelectedTrack\(null\);/, "admin: a csoportszűrő is törlődik");
  assert.match(list, /firstApply && learnerGrade === gradeAtMount\.current \? restoredFilter\(\) : null/, "betöltés közbeni évfolyamváltás után nincs elavult visszaállítás");
  assert.match(list, /\/\/ Review #877: új évfolyam[^\n]*\n\s*setSelectedTrack\(null\);/, "évfolyamváltás a csoportot is törli");
  assert.match(list, /const trackAvailable = \(track: string\) => hasTrackFiles\(track\) \|\| myTracks\.includes\(track\) \|\| minePending;/);
  assert.match(list, /restorableHomeFilter\(savedFilter\.current, \(g\) => hasGrade\(g\), trackAvailable\)/);
  assert.match(list, /revalidatedHomeFilter\(/);
  assert.match(list, /if \(files\.length === 0 \|\| isAdmin\) return;\s*writeHomeFilter\(/, "admin nem írja felül a tanuló mentett szűrőjét");
});
