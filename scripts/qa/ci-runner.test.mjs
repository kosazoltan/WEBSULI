// CI self-hosted runner guard (docs/specs/2026-12-02-ci-sajat-futtato.md): the local runner only ever serves this
// repository's own branches, behind the CI_RUNNER kill switch; forks always get GitHub-hosted runners.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const lines = ci.split('\n');

function jobBlock(id) {
  const start = lines.indexOf(`  ${id}:`);
  assert.ok(start >= 0, `job ${id} missing`);
  let end = start + 1;
  while (end < lines.length && !/^ {0,2}\S/.test(lines[end])) end += 1;
  return lines.slice(start + 1, end).join('\n') + '\n';
}

const jobIds = [];
{
  const j = lines.indexOf('jobs:');
  for (const l of lines.slice(j + 1)) {
    const m = l.match(/^  ([a-z0-9-]+):$/);
    if (m) jobIds.push(m[1]);
  }
}

const GATE = "(github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository) && vars.CI_RUNNER == 'websuli-local' && 'websuli-local'";

test('the runner choice is gated on own-repo origin AND the CI_RUNNER switch, with a hosted fallback', () => {
  const b = jobBlock('changes');
  assert.ok(b.includes(`runner: \${{ ${GATE} || 'ubuntu-latest' }}`), 'changes.outputs.runner');
  assert.ok(b.includes(`runner_e2e: \${{ ${GATE} || 'ubuntu-24.04' }}`), 'changes.outputs.runner_e2e');
  assert.ok(b.includes(`runs-on: \${{ ${GATE} || 'ubuntu-latest' }}`), 'changes runs-on');
});

test('every Linux job takes its runner from the gate; native-arch stays on windows-latest', () => {
  for (const id of jobIds) {
    const runsOn = jobBlock(id).match(/^    runs-on: (.*)$/m)?.[1];
    assert.ok(runsOn, `${id}: runs-on missing`);
    if (id === 'native-arch') {
      assert.equal(runsOn, 'windows-latest');
    } else if (id === 'changes' || id === 'three-phase') {
      assert.equal(runsOn, `\${{ ${GATE} || 'ubuntu-latest' }}`, id);
    } else if (id === 'e2e-parts' || id === 'e2e-tests') {
      assert.equal(runsOn, '${{ needs.changes.outputs.runner_e2e }}', id);
      assert.match(jobBlock(id), /needs: \[changes/, id);
    } else {
      assert.equal(runsOn, '${{ needs.changes.outputs.runner }}', id);
      assert.match(jobBlock(id), /needs: (?:changes|\[changes)/, id);
    }
  }
});

test('the websuli-local label and self-hosted never appear outside the gated expression', () => {
  const stripped = ci.split(GATE).join('');
  assert.doesNotMatch(stripped, /websuli-local/);
  assert.doesNotMatch(ci, /self-hosted/);
});

test('the workflow does not run on pull_request_target (fork code must never reach the local runner)', () => {
  assert.doesNotMatch(ci, /pull_request_target/);
});
