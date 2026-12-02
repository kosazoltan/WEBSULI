import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * SEC-04b-4 (docs/specs/2026-12-02-sec-04b-zod4.md): zod < 4.6.6 can exhaust memory while validating oversized
 * constrained collections; zod validates public API input, so every copy in the tree must be on the fixed 4.x line.
 */
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
  packages: Record<string, { version?: string }>;
};
// Strip prerelease (-x) and build metadata (+x) before the numeric compare (review #797).
const parse = (v: string) => v.split(/[-+]/)[0].split(".").map(Number);
function atLeast(version: string, floor: string): boolean {
  const [a, b] = [parse(version), parse(floor)];
  for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

test("SEC-04b-4: every zod copy in the lockfile is >= 4.6.7", () => {
  const copies = Object.entries(lock.packages).filter(([p]) => p === "node_modules/zod" || p.endsWith("/node_modules/zod"));
  assert.ok(copies.length > 0, "zod is missing from the lockfile");
  for (const [p, info] of copies) assert.ok(info.version && atLeast(info.version, "4.6.7"), `${p}@${info.version} < 4.6.7`);
});
