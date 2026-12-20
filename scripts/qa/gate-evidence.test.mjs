// GH-COST-GUARD E1 evidence guard (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { toEvidence, validateEvidence, checkRun, digest, prSection, REQUIRED_CHECKS, g4Fields } = await import('./gate-evidence.mjs');

const sha = 'a'.repeat(40);
function run(over = {}) {
  const jobs = {
    lint: { status: 'PASS', exit: 0, ms: 1000, cmd: 'eslint' }, typecheck: { status: 'PASS', exit: 0, ms: 2000, cmd: 'tsc' },
    'unit-tests': { status: 'PASS', exit: 0, ms: 3000, cmd: 'node --test', counts: { passed: 10, failed: 0, skipped: 1 } },
    build: { status: 'PASS', exit: 0, ms: 4000, cmd: 'npm run build' },
    e2e: { status: 'PASS', exit: 0, ms: 5000, cmd: 'playwright', counts: { passed: 9, failed: 0, flaky: 0 } },
    audit: { status: 'PASS', exit: 0, ms: 100, cmd: 'npm audit' }, secrets: { status: 'PASS', exit: 0, ms: 100, cmd: 'gitleaks' },
    'learning-db': { status: 'PASS', exit: 0, ms: 100, cmd: 'learning-db' },
  };
  const r = { tool: 'gate:full', sha, tree: 'b'.repeat(40), startedAt: '2026-12-02T10:00:00.000Z', finishedAt: '2026-12-02T10:40:00.000Z', jobs, ...over };
  return { ...r, run_digest: digest(r) };
}

test('E1: exact schema, required checks first, counts on unit and e2e', () => {
  const ev = toEvidence(run(), { repo: 'kosazoltan/WEBSULI', host: 'h', agent: 'a' });
  assert.deepEqual(Object.keys(ev), ['spec', 'repo', 'gate', 'head_sha', 'merge_result_sha', 'timestamp_utc', 'host', 'agent', 'checks', 'result']);
  assert.equal(ev.spec, 'GH-COST-GUARD/2.1.0');
  assert.equal(ev.gate, 'G2');
  assert.equal(ev.head_sha, sha);
  assert.deepEqual(ev.checks.slice(0, REQUIRED_CHECKS.length).map((c) => c.name), REQUIRED_CHECKS);
  const unit = ev.checks.find((c) => c.name === 'unit');
  assert.deepEqual([unit.passed, unit.failed, unit.skipped], [10, 0, 1]);
  assert.equal(ev.result, 'PASS');
  assert.deepEqual(validateEvidence(ev), []);
});

test('E1.1: any non-zero exit, e2e failure or flaky makes the result FAIL', () => {
  const flaky = run();
  flaky.jobs.e2e.counts.flaky = 1;
  assert.equal(toEvidence({ ...flaky, run_digest: digest({ ...flaky, run_digest: undefined }) }, {}).result, 'FAIL');
  const bad = run();
  bad.jobs.audit = { status: 'FAIL', exit: 1, ms: 1, cmd: 'npm audit' };
  assert.equal(toEvidence(bad, {}).result, 'FAIL');
  const missing = run();
  delete missing.jobs.secrets;
  assert.equal(toEvidence(missing, {}).result, 'FAIL');
});

test('E1.2: the run must match HEAD and its tree, be fresh, and not be edited', () => {
  const r = run();
  const now = Date.parse('2026-12-02T12:00:00Z');
  assert.deepEqual(checkRun(r, { head: sha, tree: 'b'.repeat(40), now }), []);
  assert.ok(checkRun(r, { head: 'c'.repeat(40), tree: 'b'.repeat(40), now }).length);
  assert.ok(checkRun(r, { head: sha, tree: 'd'.repeat(40), now }).length);
  assert.ok(checkRun(r, { head: sha, tree: 'b'.repeat(40), now: now + 25 * 3600e3 }).length);
  const edited = { ...r, jobs: { ...r.jobs, e2e: { ...r.jobs.e2e, status: 'PASS', counts: { passed: 9, failed: 0, flaky: 0 }, ms: 1 } } };
  assert.ok(checkRun(edited, { head: sha, tree: 'b'.repeat(40), now }).some((p) => /digest/.test(p)));
});

test('G3.4: the PR section has head_sha, e2e passed/total and a result line (#844 verify-evidence format)', () => {
  const s = prSection(toEvidence(run(), {}));
  assert.match(s, /^## Helyi kapu eredmény$/m);
  assert.match(s, new RegExp(`^- head_sha: ${sha}$`, 'm'));
  assert.match(s, /^- e2e: 9\/9 \(flaky 0\)$/m);
  assert.match(s, /^- result: PASS$/m);
});

test('G4.3 (gh-cost-guard #843): G4 mode from env binds merge_result_sha = run sha and head_sha = the PR head (a parent)', () => {
  const m = 'c'.repeat(40);
  const pr = 'd'.repeat(40);
  assert.deepEqual(g4Fields({ env: {}, runSha: m, parents: [pr] }), { ok: true, fields: null });
  const env = { GH_COST_GUARD_GATE: 'G4', GH_COST_GUARD_MERGE_RESULT_SHA: m, GH_COST_GUARD_PR_HEAD_SHA: pr };
  assert.deepEqual(g4Fields({ env, runSha: m, parents: [pr, 'e'.repeat(40)] }), { ok: true, fields: { gate: 'G4', head_sha: pr, merge_result_sha: m } });
  assert.equal(g4Fields({ env: { ...env, GH_COST_GUARD_PR_HEAD_SHA: m }, runSha: m, parents: [pr] }).ok, true, 'head already contains main');
  assert.equal(g4Fields({ env: { ...env, GH_COST_GUARD_MERGE_RESULT_SHA: pr }, runSha: m, parents: [pr] }).ok, false);
  assert.equal(g4Fields({ env: { ...env, GH_COST_GUARD_PR_HEAD_SHA: 'f'.repeat(40) }, runSha: m, parents: [pr] }).ok, false);
  assert.equal(g4Fields({ env: { GH_COST_GUARD_GATE: 'G4' }, runSha: m, parents: [pr] }).ok, false);
  const ev = toEvidence(run({ sha: m }), { g4: { gate: 'G4', head_sha: pr, merge_result_sha: m } });
  assert.deepEqual([ev.gate, ev.head_sha, ev.merge_result_sha], ['G4', pr, m]);
  assert.deepEqual(validateEvidence(ev), []);
});

test('E2E-PR-ERINTETT: the e2e check carries e2eScope (default teljes); the PR section shows it, verify-evidence still reads P/T', async () => {
  const full = toEvidence(run(), {});
  assert.equal(full.checks.find((c) => c.name === 'e2e').e2eScope, 'teljes');
  const jobs = { ...run().jobs, e2e: { status: 'PASS', exit: 0, ms: 5000, cmd: 'playwright', counts: { passed: 40, failed: 0, flaky: 0, scope: 'erintett' } } };
  const r = run({ jobs });
  const ev = toEvidence(r, {});
  assert.equal(ev.checks.find((c) => c.name === 'e2e').e2eScope, 'erintett');
  assert.deepEqual(validateEvidence(ev), []);
  const sec = prSection(ev);
  assert.match(sec, /- e2e: 40\/40 \(flaky 0, scope: erintett\)/);
  const { verifyEvidence } = await import('./verify-evidence.mjs');
  assert.ok(typeof verifyEvidence === 'function');
  assert.equal(/\be2e\b[^\n\d]*?(\d+)\s*\/\s*(\d+)/i.exec(sec)[0].endsWith('40/40'), true);
});

test('FULL-FAILFAST: a NOT RUN / SKIP / missing leg is never PASS in E1 — non-zero exit, its status kept, result FAIL; the PR section says NOT RUN', () => {
  const r = run();
  r.jobs.build = { status: 'NOT RUN', exit: 1, ms: 0, cmd: 'npm run build' };
  r.jobs.e2e = { status: 'SKIP', exit: 1, ms: 0, cmd: 'gate-e2e' };
  r.jobs['unit-tests'] = { status: 'NOT RUN', exit: 0, ms: 0, cmd: 'node --test' }; // fail-closed even with a stray exit 0
  delete r.jobs.secrets;
  const ev = toEvidence(r, { host: 'h', agent: 'a', now: new Date('2026-12-02T11:00:00Z') });
  assert.deepEqual(validateEvidence(ev), []);
  const by = Object.fromEntries(ev.checks.map((c) => [c.name, c]));
  for (const [name, st] of [['build', 'NOT RUN'], ['e2e', 'SKIP'], ['unit', 'NOT RUN'], ['secrets', 'NOT RUN']]) {
    assert.notEqual(by[name].exit, 0, name);
    assert.equal(by[name].status, st, name);
  }
  assert.equal(by.lint.status, undefined, 'PASS / FAIL checks keep their E1 shape');
  assert.equal(ev.result, 'FAIL');
  const section = prSection(ev);
  assert.match(section, /^- build: NOT RUN \(0 s\)$/m);
  assert.match(section, /^- secrets: NOT RUN/m);
  assert.match(section, /^- e2e: SKIP/m);
  assert.match(section, /^- lint: PASS/m);
});
