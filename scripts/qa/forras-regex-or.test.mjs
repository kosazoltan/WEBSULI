// S9 (docs/specs/2026-12-07-forras-regex-tesztek.md): the source-regex test guard — a test that reads code and matches a regex
// on its TEXT needs a written reason (`forras-regex-indok:`) or a place on the shrink-only baseline.
// forras-regex-indok: the guard's own fixtures carry source-regex test text as plain data (no product file is read).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify, scan } from './forras-regex-or.mjs';

const SRC_REGEX = `import { readFileSync } from "node:fs";
const s = readFileSync(new URL("../client/src/components/X.tsx", import.meta.url), "utf8");
assert.match(s, /className="x"/);
`;

test('classify: reading a code file + a regex assertion on its text = source-regex test', () => {
  assert.equal(classify(SRC_REGEX).sourceRegex, true);
  assert.equal(classify(SRC_REGEX).indok, null);
  assert.equal(classify(SRC_REGEX.replace('X.tsx', 'x.css')).sourceRegex, true);
  assert.equal(classify(`const t = readFileSync(join(root, "scripts", "run-e2e-tests.ts"), "utf8");\nassert.doesNotMatch(t, /x/);`).sourceRegex, true);
});

test('classify: behaviour tests, JSON/markdown fixtures and plain equality on a read file are NOT source-regex tests', () => {
  assert.equal(classify(`import { f } from "../server/x";\nassert.match(f(), /ok/);`).sourceRegex, false, 'no file read');
  assert.equal(classify(`const j = readFileSync("tests/fixtures/a.json", "utf8");\nassert.match(j, /x/);`).sourceRegex, false, 'json fixture');
  assert.equal(classify(`const d = readFileSync("docs/specs/a.md", "utf8");\nassert.match(d, /x/);`).sourceRegex, false, 'markdown');
  assert.equal(classify(`const s = readFileSync("../client/src/a.tsx", "utf8");\nassert.equal(s.length > 0, true);`).sourceRegex, false, 'no regex assertion');
});

test('classify: a `forras-regex-indok:` comment with at least 20 characters is the written reason; a short one is not', () => {
  assert.equal(classify(`// forras-regex-indok: CSS value, no browser in a unit test\n${SRC_REGEX}`).indok, 'CSS value, no browser in a unit test');
  assert.equal(classify(`// forras-regex-indok: mert\n${SRC_REGEX}`).indok, null);
});

function fixtureRepo(files) {
  const d = mkdtempSync(join(tmpdir(), 'forras-regex-'));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(join(d, p, '..'), { recursive: true });
    writeFileSync(join(d, p), text);
  }
  return d;
}

test('scan: a new source-regex test without reason → violation; with reason or on the baseline → allowed', () => {
  const d = fixtureRepo({
    'source/tests/uj.test.ts': SRC_REGEX,
    'source/tests/indokolt.test.ts': `// forras-regex-indok: CSS value, no browser in a unit test\n${SRC_REGEX}`,
    'source/tests/regi.test.ts': SRC_REGEX,
    'source/tests/viselkedes.test.ts': 'import { f } from "../server/f";\nassert.equal(f(), 1);\n',
    'scripts/qa/x.test.mjs': SRC_REGEX,
  });
  try {
    const r = scan({ root: d, baseline: ['source/tests/regi.test.ts'] });
    assert.deepEqual(r.violations.map((v) => v.file), ['scripts/qa/x.test.mjs', 'source/tests/uj.test.ts']);
    assert.deepEqual(r.allowed.map((v) => v.file).sort(), ['source/tests/indokolt.test.ts', 'source/tests/regi.test.ts']);
    assert.deepEqual(r.stale, []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('scan: the baseline only shrinks — an entry that is no longer flagged (rewritten) or deleted is a stale violation', () => {
  const d = fixtureRepo({ 'source/tests/atirt.test.ts': 'import { f } from "../server/f";\nassert.equal(f(), 1);\n' });
  try {
    const r = scan({ root: d, baseline: ['source/tests/atirt.test.ts', 'source/tests/torolt.test.ts'] });
    assert.deepEqual(r.stale, ['source/tests/atirt.test.ts', 'source/tests/torolt.test.ts']);
    assert.equal(r.ok, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('real repo: e2e-mode.test.ts (K20 (g), pgtakaritas 12-06) and home-cards-modern.test.ts game grid are behaviour tests now', () => {
  const r = scan({});
  const flagged = new Set([...r.violations, ...r.allowed].map((v) => v.file));
  assert.equal(flagged.has('source/tests/e2e-mode.test.ts'), false, 'e2e-mode.test.ts still matches source text');
  assert.equal(r.ok, true, `violations: ${r.violations.map((v) => v.file).join(', ')} | stale: ${r.stale.join(', ')}`);
});
