// CI docs-only guard (docs/specs/2026-12-02-ci-docs-only.md): doc-only PRs skip the heavy jobs, code never does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = join(root, 'scripts', 'qa', 'ci-changes.mjs');
const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const { isDocsOnlyPath, classify, guardTests } = await import('./ci-changes.mjs');

function jobBlock(id) {
  const lines = ci.split('\n');
  const start = lines.indexOf(`  ${id}:`);
  assert.ok(start >= 0, `job ${id} missing`);
  let end = start + 1;
  while (end < lines.length && !/^ {0,2}\S/.test(lines[end])) end += 1;
  return lines.slice(start + 1, end).join('\n') + '\n';
}

test('docs-only paths are the repo doc/metadata folders and root markdown', () => {
  for (const p of ['docs/specs/x.md', 'memory/index.qmd', 'kanban/board.md', 'vault/MOC.md', '.hermes/projekt/TRAP.md',
    '.hermes/skills/a/SKILL.md', 'AGENTS.md', 'README.md', '.hermes.md']) {
    assert.equal(isDocsOnlyPath(p), true, p);
  }
});

test('code paths are never docs-only (source/, scripts/, .github/, package*.json, .claude/, nested md)', () => {
  for (const p of ['source/README-LOCAL.md', 'source/server/x.ts', 'scripts/qa/x.mjs', 'scripts/README.md',
    '.github/workflows/ci.yml', 'package.json', 'source/package-lock.json', '.claude/settings.json',
    '.agents/skills/a/SKILL.md', 'shared/x.ts', 'render.yaml', '.gitattributes', 'docsx/a.md', 'memoryx']) {
    assert.equal(isDocsOnlyPath(p), false, p);
  }
});

test('classify: any code file -> code=true; only docs -> false; empty list fails open to true', () => {
  assert.equal(classify(['docs/a.md', 'memory/b.yaml']).code, false);
  assert.equal(classify(['docs/a.md', 'source/server/x.ts']).code, true);
  assert.equal(classify([]).code, true);
});

test('CLI fails open: push events and unknown SHAs give code=true', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-changes-'));
  const out = join(dir, 'out.txt');
  try {
    execFileSync(process.execPath, [script, '--event', 'push', '--out', out], { cwd: root });
    assert.match(readFileSync(out, 'utf8'), /^code=true$/m);
    execFileSync(process.execPath, [script, '--event', 'pull_request', '--base', '0000000', '--head', 'deadbeef', '--out', out], { cwd: root });
    assert.match(readFileSync(out, 'utf8'), /^code=true$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('guard-tests lists the unit tests that read docs-only folders (never empty)', () => {
  const list = guardTests(join(root, 'source'));
  assert.ok(list.length >= 3, `too few guard tests: ${list.length}`);
  assert.ok(list.includes('tests/memory-index-guard.test.ts'));
  assert.ok(list.every((f) => /^tests\/[^/]+\.test\.ts$/.test(f)));
});

test('ci.yml: a changes job exports code from the classifier', () => {
  const b = jobBlock('changes');
  assert.match(b, /outputs:\n\s+code: \$\{\{ steps\.\w+\.outputs\.code \}\}/);
  assert.match(b, /scripts\/qa\/ci-changes\.mjs/);
});

test('ci.yml: heavy jobs only run when code changed', () => {
  for (const id of ['lint-typecheck', 'learning-db', 'native-arch', 'e2e-parts']) {
    assert.match(jobBlock(id), /if: .*needs\.changes\.outputs\.code == 'true'/, id);
  }
});

test('ci.yml: Unit Tests runs the guard list on docs-only, the full suite otherwise', () => {
  const b = jobBlock('unit-tests');
  assert.match(b, /needs: \[changes, lint-typecheck\]/);
  assert.match(b, /ci-changes\.mjs guard-tests/);
});

test('ci.yml: the Playwright E2E counter fails when the classifier did not succeed', () => {
  const b = jobBlock('e2e-tests');
  assert.match(b, /needs: \[changes,/);
  assert.match(b, /needs\.changes\.result/);
});

test('three-phase job runs this guard', () => {
  assert.match(jobBlock('three-phase'), /scripts\/qa\/ci-changes\.test\.mjs/);
});
