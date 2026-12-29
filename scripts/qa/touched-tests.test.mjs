import assert from "node:assert/strict";
import test from "node:test";
import { touchedTests, needsTypecheck } from "./touched-tests.mjs";

const tests = {
  "a.test.ts": 'fs.readFileSync("server/routes.ts", "utf8")',
  "b.test.ts": 'import { x } from "../shared/legal";',
  "c.test.ts": 'import Card from "@/components/FileCard";',
  "d.test.ts": 'import { y } from "../server/other-routes"; // server/routes.ts csak említve',
  "e.test.ts": "semmi köze",
};

test("a forrást olvasó, az importáló és a maga módosult teszt érintett; a puszta említés és a hasonló név nem", () => {
  assert.deepEqual(touchedTests(["source/server/routes.ts"], tests), ["a.test.ts"]);
  assert.deepEqual(touchedTests(["source/shared/legal.ts", "source/client/src/components/FileCard.tsx"], tests), ["b.test.ts", "c.test.ts"]);
  assert.deepEqual(touchedTests(["source/tests/e.test.ts"], tests), ["e.test.ts"]);
  assert.deepEqual(touchedTests(["source/server/kep.png"], tests), []);
});

test("C-121: TypeScript-változásnál típusellenőrzés is kell, másnál nem", () => {
  assert.deepEqual([["source/tests/a.test.ts"], ["source/client/src/a.tsx"], ["docs/a.md", "scripts/qa/a.mjs"], []].map(needsTypecheck), [true, true, false, false]);
});
