import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { huArticle, huElative, huOutOf } from "../shared/hu-number";

// docs/specs/2026-12-06-mobil-szam-nevelo.md — élő lelet: „15 feladat a 58-ből”, „25 kérdés a 98-ből”.
const CASES: Array<[number, string]> = [
  [0, "a 0-ból"], [1, "az 1-ből"], [2, "a 2-ből"], [3, "a 3-ból"], [4, "a 4-ből"], [5, "az 5-ből"], [6, "a 6-ból"], [7, "a 7-ből"],
  [8, "a 8-ból"], [9, "a 9-ből"], [10, "a 10-ből"], [13, "a 13-ból"], [20, "a 20-ból"], [25, "a 25-ből"], [30, "a 30-ból"],
  [40, "a 40-ből"], [50, "az 50-ből"], [54, "az 54-ből"], [56, "az 56-ból"], [58, "az 58-ból"], [59, "az 59-ből"], [60, "a 60-ból"],
  [70, "a 70-ből"], [80, "a 80-ból"], [90, "a 90-ből"], [97, "a 97-ből"], [98, "a 98-ból"], [100, "a 100-ból"], [104, "a 104-ből"],
  [120, "a 120-ból"], [500, "az 500-ból"], [555, "az 555-ből"], [1000, "az 1000-ből"], [1500, "az 1500-ból"], [2000, "a 2000-ből"],
  [5000, "az 5000-ből"], [100000, "a 100000-ből"], [1000000, "az 1000000-ból"], [2000000, "a 2000000-ból"],
];

test("névelő és rag a kiejtett alak szerint", () => {
  for (const [n, expected] of CASES) assert.equal(huOutOf(n), expected, String(n));
});

test("a részfüggvények egymással összhangban", () => {
  for (const [n, expected] of CASES) {
    const [article, rest] = expected.split(" ");
    assert.equal(huArticle(n), article, `névelő ${n}`);
    assert.equal(huElative(n), rest.split("-")[1], `rag ${n}`);
  }
});

test("hibás bemenet nem dob: egészre kerekít, előjel nélkül", () => {
  assert.equal(huOutOf(58.7), "az 58-ból");
  assert.equal(huOutOf(Number.NaN), "a 0-ból");
});

// Forrásőr: a tanulói felületek nem írnak fix névelőt + ragot számjegyes érték elé.
const SURFACES = [
  "client/src/lesson-runtime/LessonExperienceView.tsx",
  "client/src/lesson-runtime/clips/Clip2Player.tsx",
  "client/src/lesson-runtime/clips/code/CodeClipPlayer.tsx",
  "client/src/lesson-runtime/blocks/try-cards.tsx",
];
test("a tanulói felületek a közös függvényt használják", () => {
  for (const file of SURFACES) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /\ba(?:\(z\))? \$?\{[^}]+\}-b[óő]l/, `${file}: fix „a {…}-ből” minta`);
    assert.match(src, /huOutOf\(/, `${file}: huOutOf használata`);
  }
});
