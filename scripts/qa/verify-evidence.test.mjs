import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractSection, main, verifyEvidence } from './verify-evidence.mjs';

// GH-COST-GUARD R5.17 (docs/specs/2026-12-02-gh-cost-guard-ci.md): the required "Playwright E2E" check verifies the local gate
// result in the PR body instead of running a browser in Actions.
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const body = (lines) => `Summary text.\n\n## Helyi kapu eredmény\n${lines}\n\n## Futtatott ellenőrzések\n- result: FAIL (unrelated section)\n`;
const GOOD = body(`- head_sha: \`${SHA}\`\n- lint PASS 12s; typecheck PASS 40s; unit PASS 9m; integration PASS 4m\n- e2e: 57/57 (flaky 0)\n- result: **PASS**`);
// The section rendered by the G3 gate (#843): table rows per check.
const TABLE = body(`- head_sha: \`${SHA}\`\n- mód: SZIGORÚ (E1 evidence)\n- e2e: 57/57 passed\n- result: PASS\n\n| Ellenőrzés | Eredmény | Idő |\n|---|---|---|\n| lint | PASS | 3.0 s |\n| unit | PASS | 540.2 s |\n| integration | PASS | 250.0 s |\n| e2e | PASS | 900.0 s |`);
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

// Owner decision 2026-12-02: unit tests run only locally; the required "Unit Tests" check verifies the `unit` evidence row.
const unit = (b, headSha = SHA, event = 'pull_request') => verifyEvidence({ event, body: b, headSha, check: 'unit' });

test('unit: inline and table forms pass; push passes without a body', () => {
  assert.equal(unit(GOOD).ok, true, unit(GOOD).reasons.join('; '));
  assert.equal(unit(TABLE).ok, true, unit(TABLE).reasons.join('; '));
  assert.equal(run(TABLE).ok, true, 'e2e mode reads the G3 table section too');
  assert.equal(unit('', '', 'push').ok, true);
});

const UNIT_BAD = [
  ['unit FAIL', TABLE.replace('| unit | PASS |', '| unit | FAIL |')],
  ['unit SKIP', GOOD.replace('unit PASS 9m', 'unit SKIP')],
  ['no unit row', TABLE.replace('| unit | PASS | 540.2 s |\n', '')],
  ['stale head_sha', TABLE.replace(SHA, OTHER)],
  ['result FAIL', TABLE.replace('- result: PASS', '- result: FAIL')],
  ['missing section', 'nothing'],
  ['integration NOT RUN (no Docker)', TABLE.replace('| integration | PASS |', '| integration | NOT RUN |')],
  ['no integration row', TABLE.replace('| integration | PASS | 250.0 s |\n', '')],
  ['transition mode', TABLE.replace('- mód: SZIGORÚ (E1 evidence)', '- mód: ÁTMENET (nincs gate:evidence szkript — a gate:push / gate:pr saját rekordja)')],
];

test('e2e FAIL: transition-mode section (narrowed gate run, no E1) — review #844 Codex P1', () => {
  assert.equal(run(TABLE.replace('- mód: SZIGORÚ (E1 evidence)', '- mód: ÁTMENET (nincs E1)')).ok, false);
});
for (const [label, b] of UNIT_BAD) {
  test(`unit FAIL: ${label}`, () => {
    assert.notEqual(b, TABLE);
    assert.equal(unit(b).ok, false, label);
  });
}

test('unit: a failing e2e count does not affect the unit check (separate required checks)', () => {
  assert.equal(unit(GOOD.replace('57/57', '1/57')).ok, true);
});

test('main: --check unit / unknown check', () => {
  const out = [];
  assert.equal(main(['--event', 'pull_request', '--head', SHA, '--check', 'unit'], (l) => out.push(l)), 1);
  assert.match(out.join('\n'), /verify-evidence unit/);
  assert.equal(main(['--event', 'pull_request', '--head', SHA, '--check', 'lint'], () => {}), 1);
});

test('#846 contract: the E1 writer\'s PR section (gate-evidence.mjs prSection, .gate/pr-section.md) passes both checks', async () => {
  const { digest, prSection, toEvidence } = await import('./gate-evidence.mjs');
  const job = (ms, extra = {}) => ({ status: 'PASS', exit: 0, ms, cmd: 'x', ...extra });
  const r = { tool: 'gate:full', sha: SHA, tree: OTHER, startedAt: '2026-12-03T05:00:00.000Z', finishedAt: '2026-12-03T06:00:00.000Z',
    jobs: { lint: job(1), typecheck: job(1), 'unit-tests': job(1, { counts: { passed: 5, failed: 0, skipped: 0 } }), build: job(1),
      e2e: job(1, { counts: { passed: 602, failed: 0, flaky: 0 } }), audit: job(1), secrets: job(1), 'learning-db': job(1) } };
  const section = prSection(toEvidence({ ...r, run_digest: digest(r) }, { host: 'h', agent: 'a' }));
  const pr = `Summary.\n\n${section}\n\nFüggetlen ellenőr: IGEN (${SHA.slice(0, 12)})\n`;
  for (const check of ['e2e', 'unit']) assert.equal(verifyEvidence({ event: 'pull_request', body: pr, headSha: SHA, check }).ok, true, check);
  const failed = { ...r, jobs: { ...r.jobs, e2e: job(1, { counts: { passed: 600, failed: 2, flaky: 0 } }) } };
  const bad = prSection(toEvidence({ ...failed, run_digest: digest(failed) }, {}));
  assert.equal(verifyEvidence({ event: 'pull_request', body: `x\n\n${bad}\n`, headSha: SHA, check: 'e2e' }).ok, false);
});

test('FULL-FAILFAST: a NOT RUN check row is missing evidence — both checks fail, even next to result: PASS (fail-closed)', () => {
  const list = body(`- head_sha: \`${SHA}\`\n- e2e: 57/57 (flaky 0)\n- unit: PASS (1 s)\n- integration: PASS (1 s)\n- build: NOT RUN (0 s)\n- result: PASS`);
  const table = body(`- head_sha: \`${SHA}\`\n- e2e: 57/57 passed\n- result: PASS\n\n| Ellenőrzés | Eredmény | Idő |\n|---|---|---|\n| unit | PASS | 1.0 s |\n| integration | PASS | 1.0 s |\n| build | NOT RUN | 0.0 s |`);
  for (const b of [list, table]) {
    for (const check of ['e2e', 'unit']) {
      const r = verifyEvidence({ event: 'pull_request', body: b, headSha: SHA, check });
      assert.equal(r.ok, false, `${check}: ${r.summary}`);
      assert.ok(r.reasons.some((x) => /build: NOT RUN/.test(x) && /hiányzó bizonyíték/.test(x)), r.reasons.join('; '));
    }
  }
  // a "NOT RUN" mention outside a check row (free text) is not a check row
  const free = body(`- head_sha: \`${SHA}\`\n- e2e: 57/57 (flaky 0)\n- megjegyzés: a régi kapu NOT RUN jelölése mostantól hiányzó bizonyíték\n- result: PASS`);
  assert.equal(verifyEvidence({ event: 'pull_request', body: free, headSha: SHA, check: 'e2e' }).ok, true);
});
