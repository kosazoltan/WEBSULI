import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * SEC-04b-1 (docs/specs/2026-12-02-sec-04b-ws-override.md): engine.io-client pins `ws ~8.21.0`, which kept a second,
 * vulnerable `ws` copy (pong memory-exhaustion DoS, fixed in 8.23.0) in the tree. An npm override lifts it.
 */
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
  packages: Record<string, { version?: string }>;
};
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  overrides?: Record<string, unknown>;
};
const parse = (v: string) => v.split("-")[0].split(".").map(Number);
function atLeast(version: string, floor: string): boolean {
  const [a, b] = [parse(version), parse(floor)];
  for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

test("SEC-04b-1: the ws that engine.io-client resolves (nested copy, else the hoisted one) is >= 8.23.1", () => {
  // engine.io / socket.io-adapter copies are lifted by SEC-04 (#776, npm audit fix); this slice owns the client's copy.
  for (const p of ["node_modules/engine.io-client/node_modules/ws", "node_modules/ws"]) {
    const info = lock.packages[p];
    if (!info) continue;
    assert.ok(info.version && atLeast(info.version, "8.23.1"), `${p}@${info.version} < 8.23.1`);
    if (p.includes("engine.io-client")) return;
  }
  assert.ok(lock.packages["node_modules/ws"], "ws is missing from the lockfile");
});

test("SEC-04b-1: package.json overrides engine.io-client's ws range", () => {
  const entry = pkg.overrides?.["engine.io-client"] as Record<string, string> | undefined;
  assert.equal(entry?.ws, "^8.23.1");
});
