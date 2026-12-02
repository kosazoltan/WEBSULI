import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractSection, main, verifyEvidence } from './verify-evidence.mjs';

// GH-COST-GUARD R5.17 (docs/specs/2026-12-02-gh-cost-guard-ci.md): the required "Playwright E2E" check verifies the local gate
// result in the PR body instead of running a browser in Actions.
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const body = (lines) => `Summary text.\n\n## Helyi kapu eredmény\n${lines}\n\n## Futtatott ellenőrzések\n- result: FAIL (unrelated section)\n`;
const GOOD = body(`- head_sha: \`${SHA}\`\n- lint PASS 12s; typecheck PASS 40s; unit PASS 9m\n- e2e: 57/57 (flaky 0)\n- result: **PASS**`);
const run = (b, headSha = SHA, event = 'pull_request') => verifyEvidence({ event, body: b, headSha });

test('a complete section bound to the PR head passes', () => {
  const r = run(GOOD);
  assert.equal(r.ok, true, r.reasons.join('; '));
  assert.match(r.summary, /e2e 57\/57/);
});

test('the section ends at the next heading (a later "result: FAIL" elsewhere does not count)', () => {
  assert.doesNotMatch(extractSection(GOOD), /Futtatott/);
});

test('non-PR events (push to main) pass without a body', () => {
  assert.equal(run('', '', 'push').ok, true);
});

const BAD = [
  ['missing section', 'no section here'],
  ['stale head_sha', GOOD.replace(SHA, OTHER)],
  ['no head_sha', GOOD.replace(/- head_sha:.*\n/, '')],
  ['two different head_sha', GOOD.replace('- result', `- head_sha: ${OTHER}\n- result`)],
  ['result FAIL', GOOD.replace('**PASS**', 'FAIL')],
  ['no result', GOOD.replace(/- result:.*\n/, '\n')],
  ['e2e not all passed', GOOD.replace('57/57', '56/57')],
  ['e2e total 0', GOOD.replace('57/57', '0/0')],
  ['no e2e line', GOOD.replace(/- e2e:.*\n/, '')],
  ['flaky > 0', GOOD.replace('flaky 0', 'flaky 2')],
];
for (const [label, b] of BAD) {
  test(`FAIL: ${label}`, () => {
    assert.notEqual(b, GOOD);
    assert.equal(run(b).ok, false, label);
  });
}

test('an invalid PR head SHA fails', () => {
  assert.equal(run(GOOD, 'xyz').ok, false);
});

test('main: exit 1 with an instruction when the section is missing', () => {
  const out = [];
  assert.equal(main(['--event', 'pull_request', '--head', SHA], (l) => out.push(l)), 1);
  assert.match(out.join('\n'), /## Helyi kapu eredmény/);
  assert.equal(main(['--event', 'push'], () => {}), 0);
});
