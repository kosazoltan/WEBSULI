// FELADAT#269 őrteszt: az ESLint-konfiguráció szabály-döntései (docs/specs/2026-11-29-eslint-figyelmeztetesek.md).
// A CLI-szkriptekben és tesztekben a konzol a kimenet (no-console ki), a szerverben és a kliensben a no-console
// figyelmeztetés marad (ott a CI 0 figyelmeztetést enged); a sima JS-fájlok ismerik a futtatókörnyezet globálisait.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ESLint } from "eslint";

const sourceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const eslint = new ESLint({ cwd: sourceDir });

type RuleEntry = number | string | [number | string, ...unknown[]];
const severity = (entry: RuleEntry | undefined): number => {
  const raw = Array.isArray(entry) ? entry[0] : entry;
  if (raw === undefined) return 0;
  if (typeof raw === "number") return raw;
  return ({ off: 0, warn: 1, error: 2 } as Record<string, number>)[raw] ?? 0;
};

async function ruleSeverity(file: string, rule: string): Promise<number> {
  const config = await eslint.calculateConfigForFile(file);
  return severity(config?.rules?.[rule] as RuleEntry | undefined);
}

async function globalsOf(file: string): Promise<Record<string, unknown>> {
  const config = await eslint.calculateConfigForFile(file);
  return (config?.languageOptions?.globals ?? {}) as Record<string, unknown>;
}

test("no-console: a szerverben és a kliensben figyelmeztetés marad", async () => {
  assert.equal(await ruleSeverity("server/index.ts", "no-console"), 1);
  assert.equal(await ruleSeverity("client/src/App.tsx", "no-console"), 1);
});

test("no-console: a CLI-szkriptekben és a tesztekben ki van kapcsolva", async () => {
  assert.equal(await ruleSeverity("scripts/measure/x.mts", "no-console"), 0);
  assert.equal(await ruleSeverity("scripts/x.ts", "no-console"), 0);
  assert.equal(await ruleSeverity("tests/x.test.ts", "no-console"), 0);
});

test("a Node-os sima JS-szkriptek ismerik a Node-globálisokat", async () => {
  for (const file of ["scripts/check-native-arch.mjs", "build-server.js", "tests/support/x.mjs"]) {
    const globals = await globalsOf(file);
    for (const name of ["process", "console", "URL", "Buffer"]) {
      assert.ok(name in globals, `${file}: hiányzó globális ${name}`);
    }
  }
});

test("a service worker ismeri a service-worker-globálisokat", async () => {
  const globals = await globalsOf("client/public/service-worker.js");
  for (const name of ["self", "caches", "clients", "fetch", "Response", "URL"]) {
    assert.ok(name in globals, `hiányzó globális ${name}`);
  }
  assert.ok(!("process" in globals), "a service workerben nincs process");
});
