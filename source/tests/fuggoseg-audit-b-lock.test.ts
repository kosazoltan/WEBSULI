import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * FUGGOSEG-AUDIT-FRISSITES B (docs/specs/2026-12-03-fuggoseg-audit-b.md): the 2026-12-03 `npm audit` flagged these 17
 * packages high/critical; a non-major `npm audit fix` lifted every lockfile copy to a version npm no longer flags.
 * Lock floor: each copy must be at least the audited-clean version of its own major line, and a copy on an older major
 * line than every floor fails too. A later lock regeneration that drags an old copy back in fails here, not in production.
 */
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
  packages: Record<string, { version?: string }>;
};

type Version = [number, number, number];
const parse = (v: string): Version => {
  const [a = 0, b = 0, c = 0] = v.split("-")[0].split(".").map(Number);
  return [a, b, c];
};
const cmp = (x: Version, y: Version): number => {
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

/** Audited-clean floors per major line (npm audit 2026-12-03 on the fixed lock: none of these flagged). */
const FLOORS: Record<string, string[]> = {
  "body-parser": ["1.20.9"],
  "brace-expansion": ["1.1.22", "2.1.8", "5.1.2"],
  browserslist: ["4.29.6"],
  compression: ["1.8.2"],
  "cross-spawn": ["7.1.2"],
  "engine.io": ["6.6.13"],
  flatted: ["3.5.1"],
  "follow-redirects": ["1.16.3"],
  lodash: ["4.18.1"],
  minimatch: ["3.1.5", "5.1.9", "9.0.9", "11.0.10"],
  "path-to-regexp": ["0.1.13"],
  picomatch: ["2.3.2", "4.0.4"],
  "proxy-addr": ["2.0.8"],
  rollup: ["4.69.3"],
  "socket.io-adapter": ["2.5.9"],
  "source-map-js": ["1.3.0"],
  ws: ["8.23.1"],
};

const copies = (name: string) =>
  Object.entries(lock.packages).filter(([path]) => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`));

for (const [name, floors] of Object.entries(FLOORS)) {
  test(`FUGGOSEG-AUDIT-B: every lockfile copy of ${name} is at or above its audited-clean floor`, () => {
    const found = copies(name);
    assert.ok(found.length > 0, `${name} is missing from the lockfile — update this guard if it was removed on purpose`);
    const parsed = floors.map(parse);
    for (const [path, info] of found) {
      const version = info.version ?? "";
      assert.ok(version, `${path} has no version`);
      const v = parse(version);
      const sameMajor = parsed.find((f) => f[0] === v[0]);
      if (sameMajor) {
        assert.ok(cmp(v, sameMajor) >= 0, `${path}@${version} is below the floor ${sameMajor.join(".")}`);
      } else {
        assert.ok(parsed.every((f) => v[0] > f[0]), `${path}@${version} is on an older, unaudited major line`);
      }
    }
  });
}

/**
 * C4 / SEC-04b-5 (FUGGOSEG-BIZTONSAG 2026-12-03): nanoid < 3.3.8 (GHSA-mwcw-c2x4-8c55 and three later advisories) is only
 * brought in by hunspell-asm 4.0.2 (latest) and emscripten-wasm-loader, which call `require("nanoid")` as a function — the
 * nanoid 3+ API cannot be overridden in. Those packages serve one spelling test, so every vulnerable copy must stay dev-only
 * (outside `npm audit --omit=dev` and trivy's production tree).
 */
test("FUGGOSEG-AUDIT-B: every nanoid copy below 3.3.8 is dev-only", () => {
  const lockAll = lock as { packages: Record<string, { version?: string; dev?: boolean }> };
  const vulnerable = copies("nanoid").filter(([, info]) => cmp(parse(info.version ?? "0.0.0"), [3, 3, 8]) < 0);
  for (const [path] of vulnerable) {
    assert.equal(lockAll.packages[path]?.dev, true, `${path}@${lockAll.packages[path]?.version} reaches the production tree`);
  }
});
