// FELADAT#270 (docs/specs/2026-12-02-doc-drift-ellenor.md): the living docs must not point to files that do not exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { brokenLinks, livingDocs, untrackedPaths } from './doc-drift.mjs';
import { GATES_DIR } from './lib.mjs';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'docdrift-'));
  for (const [p, c] of Object.entries(files)) { mkdirSync(join(root, p, '..'), { recursive: true }); writeFileSync(join(root, p), c); }
  const git = (...a) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' });
  git('init', '-q'); git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x');
  return root;
}

test('broken relative links in a living doc are reported with file:line and target; good / anchor / external links are not', () => {
  const root = repo({
    'docs/a.md': '# A\n[jó](b.md) [horgony](b.md#cim) [csak horgony](#x) [külső](https://websuli.vip) [levél](mailto:tanar@example.com)\n[törött](docs/b.md)\n[mappa](design/)\n',
    'docs/b.md': '# B\n', 'docs/design/c.md': '# C\n',
  });
  assert.deepEqual(brokenLinks(root), [{ file: 'docs/a.md', line: 3, target: 'docs/b.md' }]);
});

test('historical folders (specs, archiv, archive, handoffs) are not living docs', () => {
  const root = repo({ 'docs/specs/x.md': '[t](nincs.md)\n', 'docs/archiv/y.md': '[t](nincs.md)\n', 'docs/handoffs/z.md': '[t](nincs.md)\n', 'docs/ok.md': '# ok\n' });
  assert.deepEqual(livingDocs(root), ['docs/ok.md']);
  assert.deepEqual(brokenLinks(root), []);
});

test('--paths report: backticked repo paths that are neither tracked nor ignored', () => {
  const root = repo({ 'docs/a.md': 'Lásd `source/server/x.ts` és `source/.env` és `scripts/van.mjs:12`.\n', '.gitignore': 'source/.env\n', 'scripts/van.mjs': '' });
  assert.deepEqual(untrackedPaths(root).map((p) => p.path), ['source/server/x.ts']);
});

test('review #766: accented names (NUL-separated list), code examples, balanced parentheses, percent-encoding', () => {
  const root = repo({
    'docs/árvíz.md': '# Á\n[törött](nincs-ilyen.md)\n',
    'docs/a.md': [
      '[jó](árvíz.md)',
      'Példa: `[x](placeholder.md)` és ``[x2](placeholder.md)``',
      '```md',
      '[y](placeholder.md)',
      '```',
      '~~~',
      '[z](placeholder.md)',
      '~~~',
      '[zárójel](guide(v2).md)',
      '[kódolt](literal%23tag.md)',
      '[százalék](100%.md)',
      '[szóköz](b%20c.md)',
      '',
    ].join('\n'),
    'docs/guide(v2).md': '', 'docs/literal#tag.md': '', 'docs/100%.md': '', 'docs/b c.md': '',
  });
  assert.ok(livingDocs(root).includes('docs/árvíz.md'), 'the accented doc is a living doc');
  assert.deepEqual(brokenLinks(root), [{ file: 'docs/árvíz.md', line: 2, target: 'nincs-ilyen.md' }]);
});

test('the real repo: no broken relative link in the living docs', () => {
  const root = resolve(GATES_DIR, '..', '..', '..');
  assert.deepEqual(brokenLinks(root), []);
});
