// CI-konkurencia őr (docs/specs/2026-12-02-ci-konkurencia.md): elavult PR-körök ne foglalják a futókat.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');

test('ci.yml has a top-level concurrency group keyed by PR number or ref', () => {
  const block = ci.match(/^concurrency:\n((?:  .*\n)+)/m);
  assert.ok(block, 'top-level concurrency block missing');
  // #842 (ACTIONS-KOLTSEG-ELSZALADAS) keys non-PR runs by run_id (main/schedule never share a group).\r
  assert.match(block[1], /group: .*github\.event\.pull_request\.number \|\| github\.(ref|run_id)/);
});

test('cancel-in-progress only for pull_request events (main pushes are never cut)', () => {
  const block = ci.match(/^concurrency:\n((?:  .*\n)+)/m);
  assert.ok(block);
  assert.match(block[1], /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
});
