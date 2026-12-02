import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { docsOnly, DOCS_PATHS, globToRegExp, isDocsPath } from './ci-docs-only.mjs';
import { parseWorkflowYaml } from './workflow-yaml.mjs';

// GH-COST-GUARD (docs/specs/2026-12-02-gh-cost-guard-ci.md): docs-only PRs get the required check names from ci-docs.yml;
// mixed PRs never do (the real CI runs), so a no-op can never mask a real failure.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('globToRegExp follows the Actions path-filter semantics', () => {
  assert.ok(globToRegExp('**.md').test('a/b/c.md'));
  assert.ok(globToRegExp('**.md').test('README.md'));
  assert.ok(globToRegExp('docs/**').test('docs/specs/x.json'));
  assert.ok(!globToRegExp('docs/**').test('source/docs/x.ts'));
  assert.ok(globToRegExp('TRAPS.md').test('TRAPS.md'));
  assert.ok(!globToRegExp('TRAPS.md').test('x/TRAPS.md'), 'a gyökér-minta nem illik alkönyvtárra');
  assert.ok(globToRegExp('a/**/b.md').test('a/b.md') && globToRegExp('a/**/b.md').test('a/x/y/b.md'));
  assert.ok(!globToRegExp('*.md').test('a/b.md'));
});

test('isDocsPath / docsOnly', () => {
  for (const p of ['docs/specs/a.md', 'docs/measurements/x.png', 'memory/manifest.yaml', 'kanban/experience.yaml', 'vault/n.md', 'AGENTS.md', '.hermes/projekt/TRAP.md', '.gate/evidence.json']) assert.ok(isDocsPath(p), p);
  for (const p of ['source/server/a.ts', '.github/workflows/ci.yml', 'scripts/qa/x.mjs', 'package.json', 'render.yaml']) assert.ok(!isDocsPath(p), p);
  assert.equal(docsOnly(['docs/a.md', 'memory/x.yaml']), true);
  assert.equal(docsOnly(['docs/a.md', 'source/server/a.ts']), false);
  assert.equal(docsOnly([]), false, 'empty list → fail-closed');
  assert.equal(docsOnly(['', '  ']), false);
});

const wf = (name) => parseWorkflowYaml(readFileSync(join(root, '.github', 'workflows', name), 'utf8'));

test('ci.yml paths-ignore == ci-docs.yml paths == DOCS_PATHS', () => {
  const ci = wf('ci.yml');
  assert.deepEqual(ci.on.pull_request['paths-ignore'], DOCS_PATHS);
  assert.deepEqual(ci.on.push['paths-ignore'], DOCS_PATHS);
  const docs = wf('ci-docs.yml');
  assert.deepEqual(docs.on.pull_request.paths, DOCS_PATHS);
  assert.equal('push' in docs.on, false);
});

test('ci-docs.yml: the required names appear only when docs_only, otherwise the jobs are renamed and skipped', () => {
  const docs = wf('ci-docs.yml');
  const required = ['Háromfázisú rend', 'Lint & Typecheck', 'Unit Tests', 'Playwright E2E'];
  const noop = Object.entries(docs.jobs).filter(([id]) => id !== 'detect');
  assert.equal(noop.length, 4);
  for (const [id, job] of noop) {
    const name = String(job.name);
    const lit = /needs\.detect\.outputs\.docs_only == 'true' && '([^']+)' \|\| 'docs-noop: ([^']+)'/.exec(name);
    assert.ok(lit, `${id}: dinamikus név kell (${name})`);
    assert.equal(lit[1], lit[2]);
    assert.ok(required.includes(lit[1]), lit[1]);
    assert.equal(String(job.if).replace(/\s+/g, ' ').trim(), "needs.detect.outputs.docs_only == 'true'");
    assert.deepEqual([].concat(job.needs), ['detect']);
    assert.equal(job['timeout-minutes'], 2);
  }
  assert.deepEqual(noop.map(([, j]) => /'([^']+)' \|\|/.exec(j.name)[1]).sort(), [...required].sort());
  assert.match(JSON.stringify(docs.jobs.detect), /ci-docs-only\.mjs/);
  // Review #844 (Vercel): renames contribute their previous path too (code moved into docs/ is not docs-only).
  assert.match(JSON.stringify(docs.jobs.detect), /\.previous_filename \/\/ empty/);
  assert.equal(docsOnly(['docs/old-server.ts', 'source/server/old-server.ts']), false);
  assert.match(String(docs.jobs.detect.if), /github\.event\.pull_request\.draft != true && github\.actor != 'github-actions\[bot\]'/);
});
