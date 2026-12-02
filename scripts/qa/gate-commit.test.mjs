// GH-COST-GUARD G1 guard (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { forbiddenInDiff, oversized, lockfileProblems, commitMsgProblem, lintStagedPlan } = await import('./gate-commit.mjs');

// Fixture strings are assembled so the repo's own forbidden-pattern scan does not flag this test file.
const dot = (a, b) => `${a}.${b}`;
const diff = (file, lines) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,1 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;

test('G1.5: focused / skipped tests, debugger and unjustified suppressions are blocked in added lines', () => {
  const hits = forbiddenInDiff(diff('source/tests/a.spec.ts', [
    `${dot('test', 'only')}('x', () => {});`, `${dot('describe', 'only')}('y', () => {});`, `${dot('it', 'only')}('z')`, "fit('a')", "fdescribe('b')",
    `${dot('test', 'skip')}('c')`, `${'x'}it('d')`, '  debugger;', '// @ts-ignore', '/* eslint-disable no-console */',
  ]));
  assert.deepEqual(hits.map((h) => h.rule), ['only', 'only', 'only', 'focused', 'focused', 'skip', 'skip', 'debugger', 'ts-ignore', 'eslint-disable']);
});

test('G1.5: justified suppressions, ordinary words and non-code files pass', () => {
  assert.deepEqual(forbiddenInDiff(diff('source/server/a.ts', [
    '// @ts-ignore -- the vendor type is wrong (issue #12)', '// eslint-disable-next-line no-console -- CLI output',
    'const profit = benefit(1);', "const msg = 'debugger';",
  ])), []);
  assert.deepEqual(forbiddenInDiff(diff('docs/a.md', [`${dot('test', 'only')}(`])), []);
});

test('G1.6: added files over 5 MB are blocked', () => {
  assert.deepEqual(oversized([{ path: 'a.bin', size: 5 * 1024 * 1024 + 1 }, { path: 'b.txt', size: 10 }]).map((f) => f.path), ['a.bin']);
});

test('G1.7: package.json change needs its lockfile change (when that lockfile exists)', () => {
  const exists = (p) => p === 'source/package-lock.json';
  assert.equal(lockfileProblems(['source/package.json'], exists).length, 1);
  assert.equal(lockfileProblems(['source/package.json', 'source/package-lock.json'], exists).length, 0);
  assert.equal(lockfileProblems(['package.json'], exists).length, 0, 'root has no lockfile');
});

test('G1.8: conventional commit prefix', () => {
  assert.equal(commitMsgProblem('fix(ci): something'), null);
  assert.equal(commitMsgProblem('docs: terv'), null);
  assert.equal(commitMsgProblem("Merge branch 'x'"), null);
  assert.ok(commitMsgProblem('updated stuff'));
  assert.ok(commitMsgProblem('feature: x'));
});

test('G1.2: staged lint plan — enforced scope strict, other source files on the ratchet, non-source ignored', () => {
  const p = lintStagedPlan(['source/server/a.ts', 'source/client/src/b.tsx', 'source/tests/c.test.ts', 'scripts/qa/x.mjs', 'docs/a.md']);
  assert.deepEqual(p.strict, ['server/a.ts', 'client/src/b.tsx']);
  assert.deepEqual(p.ratchet, ['tests/c.test.ts']);
});
