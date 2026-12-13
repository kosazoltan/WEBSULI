// docs/specs/2026-12-02-gh-cost-guard-g3g4.md — GH-COST-GUARD v2 G3 / G4 / R7 (scripts/ops/gh-cost-guard/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { realExec } from '../qa/gates/lib.mjs';
import {
  maxOpenAgentPrs, DEFAULT_MAX_OPEN_AGENT_PRS,
  AGENT_MARKER, approvalReasons, checkEvidence, decideApproval, decideOpenSlot, guardMode, SECTION_TITLE, upsertGateSection,
} from './gh-cost-guard/lib.mjs';
import { bodyComplete, evidenceStep, openPr, slotStep, writeBodySection } from './gh-cost-guard/pre-pr.mjs';
import { prSection, SPEC as E1_SPEC } from '../qa/gate-evidence.mjs';
import { G4_REPORT_FILES, approvalStep, costGuardMergeSteps, g43CacheUsable, haltStep, keepGateReports, runFullGate, simulateMerge } from './gh-cost-guard/pre-merge.mjs';
import {
  ciFailOk, ciFailRecord, counterCheck, counterRecord, defaultAgent, pushLimitMessage, readPermit,
} from './gh-cost-guard/push-szamlalo.mjs';

const H = 'a'.repeat(40);
const M = 'b'.repeat(40);
const NOW = Date.parse('2026-12-02T12:00:00Z');
const ev = (over = {}) => ({
  spec: 'GH-COST-GUARD/2.1.0', repo: 'kosazoltan/WEBSULI', gate: 'G2', head_sha: H, merge_result_sha: null,
  timestamp_utc: '2026-12-02T10:00:00Z', host: 'h', agent: 'a', result: 'PASS',
  checks: [{ name: 'lint', exit: 0, duration_s: 3 }, { name: 'e2e', exit: 0, passed: 40, failed: 0, flaky: 0, duration_s: 600 }],
  ...over,
});
const tmp = () => mkdtempSync(join(tmpdir(), 'gcg-test-'));

test('#846 alignment (I1): the E1 spec version comes from gate-evidence.mjs (2.1.0)', () => {
  assert.equal(E1_SPEC, 'GH-COST-GUARD/2.1.0');
  assert.equal(checkEvidence(ev(), { headSha: H, now: NOW }).ok, true);
  assert.match(checkEvidence(ev({ spec: 'GH-COST-GUARD/2.0.0' }), { headSha: H, now: NOW }).reason, /spec/);
});

test('mode: strict only when package.json has gate:evidence; env overrides', () => {
  assert.equal(guardMode({ pkg: { scripts: { 'gate:pr': 'x' } }, env: {} }), 'transition');
  assert.equal(guardMode({ pkg: { scripts: { 'gate:evidence': 'node x' } }, env: {} }), 'strict');
  assert.equal(guardMode({ pkg: { scripts: { 'gate:evidence': 'node x' } }, env: { GH_COST_GUARD_MODE: 'transition' } }), 'transition');
  assert.equal(guardMode({ pkg: null, env: { GH_COST_GUARD_MODE: 'strict' } }), 'strict');
});

test('G3.1: E1 bound to HEAD, PASS, ≤ 24 h, no failed / flaky check', () => {
  assert.equal(checkEvidence(ev(), { headSha: H, now: NOW }).ok, true);
  assert.match(checkEvidence(ev(), { headSha: M, now: NOW }).reason, /≠ HEAD/);
  assert.match(checkEvidence(ev({ timestamp_utc: '2026-12-01T11:00:00Z' }), { headSha: H, now: NOW }).reason, /régebbi 24/);
  assert.match(checkEvidence(ev({ result: 'FAIL' }), { headSha: H, now: NOW }).reason, /result=FAIL/);
  assert.match(checkEvidence(ev({ checks: [{ name: 'unit', exit: 1 }] }), { headSha: H, now: NOW }).reason, /unit/);
  assert.match(checkEvidence(ev({ checks: [{ name: 'e2e', exit: 0, passed: 3, failed: 0, flaky: 1 }] }), { headSha: H, now: NOW }).reason, /flaky=1/);
  assert.equal(checkEvidence(null, { headSha: H, now: NOW }).ok, false);
  assert.match(checkEvidence(ev({ spec: 'x' }), { headSha: H, now: NOW }).reason, /spec/);
});

test('G4.3: E1 must be gate G4 with the matching merge_result_sha', () => {
  assert.match(checkEvidence(ev(), { headSha: H, now: NOW, gate: 'G4', mergeResultSha: M }).reason, /G4 kell/);
  assert.match(checkEvidence(ev({ gate: 'G4', merge_result_sha: H }), { headSha: H, now: NOW, gate: 'G4', mergeResultSha: M }).reason, /merge_result_sha/);
  assert.equal(checkEvidence(ev({ gate: 'G4', merge_result_sha: M }), { headSha: H, now: NOW, gate: 'G4', mergeResultSha: M }).ok, true);
});

test('G3.1 step: transition → WARN, strict → FAIL', () => {
  assert.equal(evidenceStep({ root: '.', head: H, mode: 'transition', ev: null, now: NOW }).status, 'WARN');
  assert.equal(evidenceStep({ root: '.', head: H, mode: 'strict', ev: null, now: NOW }).status, 'FAIL');
  assert.equal(evidenceStep({ root: '.', head: H, mode: 'strict', ev: ev(), now: NOW }).status, 'PASS');
});

test('G3.4: the section is written once, before the reviewer line, with the agent marker once (idempotent, CRLF kept)', () => {
  const d = tmp();
  const f = join(d, 'body.md');
  writeFileSync(f, 'Summary\r\n\r\n## Elfogadás\r\n- [x] ok\r\n\r\nFüggetlen ellenőr: IGEN (abc)\r\n');
  mkdirSync(join(d, '.gate'));
  writeFileSync(join(d, '.gate', 'evidence.json'), JSON.stringify(ev({ timestamp_utc: new Date().toISOString() })));
  writeBodySection({ bodyFile: f, root: d, head: H, mode: 'strict' });
  writeBodySection({ bodyFile: f, root: d, head: H, mode: 'strict' });
  const body = readFileSync(f, 'utf8');
  assert.equal(body.split(SECTION_TITLE).length, 2);
  assert.equal(body.split(AGENT_MARKER).length, 2);
  assert.ok(body.indexOf(SECTION_TITLE) < body.indexOf('Független ellenőr:'));
  // #846 alignment (I2): the section is exactly the E1 writer's prSection() — the format #844 verify-evidence reads.
  assert.ok(body.replace(/\r\n/g, '\n').includes(prSection(ev())), 'section == prSection(ev)');
  assert.match(body, /^- e2e: 40\/40 \(flaky 0\)\r?$/m);
  assert.match(body, /^- lint: PASS \(3 s\)\r?$/m);
  assert.match(body, /^- result: PASS\r?$/m);
  assert.match(body, new RegExp(`^- head_sha: ${H}\\r?$`, 'm'));
  assert.ok(bodyComplete(body, H));
  assert.ok(!/[^\r]\n/.test(body), 'CRLF kept');
});

test('G3.4: the title quoted inside a checklist line is not the section (only a heading line is replaced)', () => {
  const body = '## Elfogadás\n- [x] writes the "## Helyi kapu eredmény" section once\n- [x] other\n\nFüggetlen ellenőr: X\n';
  const twice = upsertGateSection(upsertGateSection(body, '## Helyi kapu eredmény\n\n- head_sha: `1`'), '## Helyi kapu eredmény\n\n- head_sha: `2`');
  assert.match(twice, /writes the "## Helyi kapu eredmény" section once\n- \[x\] other\n/);
  assert.equal(twice.split('\n## Helyi kapu eredmény\n').length, 2);
  assert.match(twice, /head_sha: `2`/); assert.doesNotMatch(twice, /head_sha: `1`/);
});

test('G3.4 transition: rows from the gate records, e2e n/a', () => {
  const s = upsertGateSection('x\n', '## Helyi kapu eredmény\n\n- head_sha: `1`');
  assert.match(s, /## Helyi kapu eredmény/);
  const d = tmp();
  const f = join(d, 'b.md');
  writeFileSync(f, 'body\n');
  writeBodySection({ bodyFile: f, root: d, head: H, mode: 'transition', pushRecord: { at: 't', steps: [{ name: 'unit', status: 'PASS' }] },
    gateResults: [{ name: 'böngészős út: UI', status: 'PASS', ms: 1500 }] });
  const b = readFileSync(f, 'utf8');
  assert.match(b, /ÁTMENET/);
  assert.match(b, /\| push: unit \| PASS \| — \|/);
  assert.match(b, /böngészős út lépések 1\/1 PASS/);
  assert.match(b, /^- result: PASS$/m, 'transition section carries a result line too');
});

const pr = (number, headRefName, extra = {}) => ({ number, headRefName, labels: [], body: '', ...extra });

test('G3.6: ≤ 2 open agent PRs (label or footer); legacy unmarked PRs do not count; an existing PR is no new opening', () => {
  const open = [pr(1, 'a', { labels: [{ name: 'agent' }] }), pr(2, 'b', { body: `x\n${AGENT_MARKER}` }), pr(3, 'c')];
  assert.equal(decideOpenSlot({ openPrs: open, branch: 'new', max: 2 }).action, 'wait');
  assert.equal(decideOpenSlot({ openPrs: open, branch: 'c', max: 2 }).action, 'existing');
  assert.equal(decideOpenSlot({ openPrs: open.slice(1), branch: 'new', max: 2 }).action, 'ok');
  const fake = (out, code = 0) => () => ({ code, stdout: JSON.stringify(out), stderr: code ? 'boom' : '' });
  const s = slotStep({ exec: fake(open), root: '.', branch: 'new', max: 2 });
  assert.equal(s.status, 'FAIL'); assert.match(s.note, /PR-NYITAS-VAR: 2 nyitott ügynök-PR \(#1, #2\)/);
  assert.equal(slotStep({ exec: fake([], 1), root: '.', branch: 'new' }).status, 'FAIL', 'gh error is fail-closed');
});

test('G3.5/G3.6 open: waits while full, then exit 75; when free: ready + label agent (PRE-PR-READY-SORREND)', () => {
  const d = tmp();
  execFileSync('git', ['init', '-q', d]);
  const f = join(d, 'b.md');
  writeFileSync(f, 'body\n');
  let t = 0;
  const full = Array.from({ length: DEFAULT_MAX_OPEN_AGENT_PRS }, (_, i) => pr(i + 1, `o${i + 1}`, { labels: [{ name: 'agent' }] }));
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'pr' && args[1] === 'list') return { code: 0, stdout: JSON.stringify(calls.length > 3 ? [] : full), stderr: '' };
    if (args[0] === 'pr' && args[1] === 'view') return { code: 0, stdout: JSON.stringify({ number: 9, headRefOid: H, body: readFileSync(f, 'utf8'), isDraft: true }), stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const base = { exec, root: d, head: H, branch: 'new', title: 'T', bodyFile: f, log: () => {}, env: { GH_COST_GUARD_MODE: 'transition' } };
  assert.equal(openPr({ ...base, wait: false }), 75);
  // #860 review: openPr applies the limit from ITS env (6 open < 7 → opens instead of exit 75), not the module default.
  calls.length = 0;
  assert.equal(openPr({ ...base, env: { GH_COST_GUARD_MODE: 'transition', GH_COST_GUARD_MAX_OPEN_PRS: '7' }, wait: false }), 0);
  assert.ok(calls.some((c) => c.startsWith('pr create')));
  calls.length = 0;
  assert.equal(openPr({ ...base, wait: true, waitMaxMin: 60, pollS: 300, sleep: () => { t += 300_000; }, now: () => t }), 0);
  const create = calls.find((c) => c.startsWith('pr create'));
  assert.doesNotMatch(create, /--draft/); assert.match(create, /--label agent/); // PRE-PR-READY-SORREND: opens ready
  assert.ok(!calls.some((c) => c.startsWith('pr ready')));
  assert.match(readFileSync(f, 'utf8'), /## Helyi kapu eredmény/);
  t = 0; calls.length = 0;
  const always = (cmd, args) => (args[1] === 'list' ? { code: 0, stdout: JSON.stringify(full), stderr: '' } : { code: 0, stdout: '', stderr: '' });
  assert.equal(openPr({ ...base, exec: always, wait: true, waitMaxMin: 30, pollS: 300, sleep: () => { t += 300_000; }, now: () => t }), 75);
  const free = (cmd, args) => ({ code: 0, stdout: args[1] === 'list' ? '[]' : '', stderr: '' });
  assert.equal(openPr({ ...base, exec: free, env: { GH_COST_GUARD_MODE: 'strict' } }), 21, 'strict without E1 → no PR');
});

test('G4.5: workflow / migration / auth / money / deploy need the owner label', () => {
  const r = approvalReasons([
    { path: '.github/workflows/ci.yml' }, { path: 'source/migrations/0040_x.sql' }, { path: 'source/server/auth.ts' },
    { path: 'source/server/player/auth-routes.ts' }, { path: 'source/shared/run-budget.ts' }, { path: 'render.yaml' }, { path: 'source/vercel.json' },
  ]);
  assert.deepEqual(r.map((x) => x.split(':')[0]), ['workflow-fájl', 'migráció', 'auth-kód', 'pénz / költségplafon (futáskeret)', 'deploy-konfig']);
  assert.deepEqual(approvalReasons([{ path: 'source/server/lesson-clips.ts', patch: '@@\n+const maxUsd = 3;\n' }]), ['pénz / költségplafon: source/server/lesson-clips.ts']);
  assert.deepEqual(approvalReasons([{ path: 'source/server/studio/lesson-metrics.ts', patch: '@@\n+const budgetWords = 1;\n+  // costs 3 USD\n' }]), [], 'word budget / comment is no money');
  assert.equal(approvalReasons([{ path: 'source/server/lesson-clips-providers.ts', patch: '@@\n+  if (billingAbort) stop();\n' }]).length, 1);
  assert.deepEqual(approvalReasons([{ path: 'source/tests/x.test.ts', patch: '+maxUsd' }, { path: 'docs/a.md' }, { path: 'source/client/src/hooks/useAuth.ts' }]), []);
  const no = decideApproval({ n: 5, reasons: r, labels: ['cloud-review'] });
  assert.equal(no.ok, false); assert.match(no.note, /^JOVAHAGYAS-KELL #5: workflow-fájl: \.github\/workflows\/ci\.yml/);
  assert.equal(decideApproval({ n: 5, reasons: r, labels: ['tulajdonos-jovahagyta'] }).ok, true);
  const exec = (cmd, args) => ({ code: 0, stderr: '', stdout: JSON.stringify(args[1] === '--paginate' ? [[{ filename: 'render.yaml' }]] : [{ name: 'x' }]) });
  assert.match(approvalStep({ exec, root: '.', n: 7 }).note, /JOVAHAGYAS-KELL #7: deploy-konfig: render\.yaml/);
  assert.equal(approvalStep({ exec: () => ({ code: 1, stdout: '', stderr: 'net' }), root: '.', n: 7 }).status, 'FAIL');
});

test('G2.8 / R7: push ≤ 30/day/repo/agent (owner 2026-12-04; was 20) → 76; dispatch ≤ 5/day/repo → 77', () => {
  const dir = tmp();
  for (let i = 0; i < 30; i += 1) assert.equal(counterRecord({ dir, kind: 'push', repo: 'o/r', agent: 'x', day: 'd' }).code, 0);
  const r = counterRecord({ dir, kind: 'push', repo: 'o/r', agent: 'x', day: 'd' });
  assert.equal(r.code, 76); assert.equal(r.count, 30);
  assert.equal(counterCheck({ dir, kind: 'push', repo: 'o/r', agent: 'y', day: 'd' }).code, 0, 'other agent');
  assert.equal(counterCheck({ dir, kind: 'push', repo: 'o/r', agent: 'x', day: 'd2' }).code, 0, 'next day');
  for (let i = 0; i < 5; i += 1) counterRecord({ dir, kind: 'dispatch', repo: 'o/r', agent: `a${i}`, day: 'd' });
  assert.equal(counterCheck({ dir, kind: 'dispatch', repo: 'o/r', agent: 'z', day: 'd' }).code, 77);
});

test('R7: the same CI failure 3× in a row → HALT (78) + TRAP candidate; another failure resets; ok clears', () => {
  const dir = tmp();
  assert.equal(ciFailRecord({ dir, n: 4, sig: 'unit' }).code, 0);
  assert.equal(ciFailRecord({ dir, n: 4, sig: 'lint' }).code, 0);
  assert.equal(ciFailRecord({ dir, n: 4, sig: 'lint' }).code, 0);
  const h = ciFailRecord({ dir, n: 4, sig: 'lint' });
  assert.equal(h.code, 78); assert.equal(h.run, 3);
  assert.equal(haltStep({ n: 4, dir }).status, 'FAIL');
  assert.match(readFileSync(join(dir, 'TRAP-jelolt.md'), 'utf8'), /#4: ugyanaz a CI-hiba 3×/);
  ciFailOk({ dir, n: 4 });
  assert.equal(haltStep({ n: 4, dir }).status, 'PASS');
});

function repo() {
  const d = tmp();
  const g = (...a) => execFileSync('git', a, { cwd: d, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  g('init', '-q', '-b', 'main');
  writeFileSync(join(d, 'a.txt'), '1\n'); writeFileSync(join(d, 'b.txt'), '1\n');
  g('add', '.'); g('commit', '-q', '-m', 'base');
  g('checkout', '-q', '-b', 'pr'); writeFileSync(join(d, 'a.txt'), 'pr\n'); g('commit', '-qam', 'pr');
  const head = g('rev-parse', 'HEAD');
  g('checkout', '-q', 'main');
  return { d, g, head };
}

test('G4.1/G4.2: clean simulation gives a merge-result sha, the branch does not move, the temp worktree is removed', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  const s = simulateMerge({ exec: realExec, root: d, n: 1, headSha: head, base: 'main', mode: 'transition' });
  assert.deepEqual(s.map((x) => x.status), ['PASS', 'PASS', 'WARN']);
  assert.match(s[1].note, /merge_result_sha [0-9a-f]{12}/);
  assert.equal(g('rev-parse', 'pr'), head);
  assert.equal(g('worktree', 'list').split('\n').length, 1);
});

test('G4.2: conflict → FAIL; G4.3 strict: the gate runner E1 must carry the merge-result sha', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'a.txt'), 'main\n'); g('commit', '-qam', 'conflict');
  const c = simulateMerge({ exec: realExec, root: d, n: 2, headSha: head, base: 'main', mode: 'transition' });
  assert.equal(c[1].status, 'FAIL'); assert.match(c[1].note, /a\.txt/);
  const r2 = repo();
  writeFileSync(join(r2.d, 'b.txt'), 'main\n'); r2.g('commit', '-qam', 'main moved');
  let seen;
  const good = simulateMerge({ exec: realExec, root: r2.d, n: 3, headSha: r2.head, base: 'main', mode: 'strict',
    runGate: ({ wt, mergeResultSha, headSha: prHead }) => {
      // #846 alignment (I3): gate:full needs a clean tree whose HEAD is the commit it runs on.
      assert.equal(realExec('git', ['rev-parse', 'HEAD'], { cwd: wt }).stdout.trim(), mergeResultSha);
      assert.equal(realExec('git', ['status', '--porcelain'], { cwd: wt }).stdout.trim(), '');
      assert.equal(prHead, r2.head);
      seen = mergeResultSha; return { ok: null, ev: ev({ head_sha: r2.head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date().toISOString() }) }; } });
  assert.equal(good[2].status, 'PASS'); assert.match(seen, /^[0-9a-f]{40}$/);
  const bad = simulateMerge({ exec: realExec, root: r2.d, n: 3, headSha: r2.head, base: 'main', mode: 'strict', runGate: () => ({ ok: false, note: 'npm run gate:full kilépési kód 1' }) });
  assert.equal(bad[2].status, 'FAIL');
  const dry = simulateMerge({ exec: realExec, root: r2.d, n: 3, headSha: r2.head, base: 'main', mode: 'strict', dryRun: true, runGate: () => assert.fail('no heavy run in dry mode') });
  assert.equal(dry[2].status, 'SKIP');
  assert.ok(!existsSync(join(r2.d, '.git', 'worktrees')) || r2.g('worktree', 'list').split('\n').length === 1);
});

test('G4.3 cache: the same merge result is not re-run; a failed prerequisite skips the simulation entirely', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  const cacheDir = tmp();
  let runs = 0;
  const runGate = ({ mergeResultSha }) => { runs += 1; return { ok: null, ev: ev({ head_sha: head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date().toISOString() }) }; };
  const a = simulateMerge({ exec: realExec, root: d, n: 5, headSha: head, base: 'main', mode: 'strict', runGate, cacheDir });
  const b = simulateMerge({ exec: realExec, root: d, n: 5, headSha: head, base: 'main', mode: 'strict', runGate, cacheDir });
  assert.equal(runs, 1); assert.equal(a[2].status, 'PASS'); assert.match(b[2].note, /már lefutott/);
  assert.equal(a[1].note, b[1].note, 'deterministic merge-result sha');
  const dir = tmp();
  const exec = (cmd, args) => (cmd === 'git' ? assert.fail(`no git when skipped: ${args.join(' ')}`)
    : { code: 0, stderr: '', stdout: JSON.stringify(args[1] === '--paginate' ? [[{ filename: 'a.ts' }]] : []) });
  const s = costGuardMergeSteps({ exec, root: d, n: 5, headSha: head, dir, prerequisitesOk: false, env: { GH_COST_GUARD_MODE: 'transition' } });
  assert.deepEqual(s.map((x) => x.status), ['PASS', 'PASS', 'SKIP']);
});

test('G2.8 owner decision: shared websuli push budget; over 30 only with a written owner permit (limit 30 + N)', () => {
  const dir = tmp(); const permitDir = tmp();
  const base = { dir, kind: 'push', repo: 'o/r', agent: 'websuli', day: 'd', permitDir };
  for (let i = 0; i < 30; i += 1) assert.equal(counterRecord(base).code, 0);
  const blocked = counterCheck(base);
  assert.equal(blocked.code, 76); assert.equal(blocked.limit, 30); assert.equal(blocked.permit, 0);
  assert.match(pushLimitMessage({ ...blocked, kind: 'push', who: 'o/r / websuli', day: 'd', permitDir }), /^PUSH-ENGEDELY-KELL: 30\/30 /);
  assert.equal(readPermit({ permitDir, day: 'd' }), 0, 'no file = no permit');
  writeFileSync(join(permitDir, 'd.txt'), 'engedély: +2 push, tulajdonos űrlap 2026-12-02 21:10\nmegjegyzés: nem számít\nengedély: +1 push, tulajdonos űrlap 21:30\n');
  assert.equal(readPermit({ permitDir, day: 'd' }), 3);
  const allowed = counterCheck(base);
  assert.equal(allowed.code, 0); assert.equal(allowed.limit, 33);
  for (let i = 0; i < 3; i += 1) assert.equal(counterRecord(base).code, 0);
  assert.equal(counterRecord(base).code, 76, 'the permit is used up');
  assert.equal(counterCheck({ ...base, day: 'd2' }).limit, 30, 'a permit is per day');
  for (let i = 0; i < 5; i += 1) counterRecord({ ...base, kind: 'dispatch' });
  assert.equal(counterCheck({ ...base, kind: 'dispatch' }).code, 77, 'the permit does not raise the dispatch limit');
});

test('review #887: counterRecord is serialised by a lock (held lock blocks, stale lock is reclaimed, lock released)', () => {
  const dir = tmp(); const permitDir = tmp();
  const base = { dir, kind: 'push', repo: 'o/r', agent: 'websuli', day: 'd', permitDir };
  mkdirSync(join(dir, '.record.lock'));
  assert.throws(() => counterRecord({ ...base, lock: { timeoutMs: 80 } }), /lock timeout/);
  assert.equal(counterCheck(base).count, 0, 'nothing recorded while the lock is held');
  const old = new Date(Date.now() - 60_000);
  utimesSync(join(dir, '.record.lock'), old, old);
  assert.equal(counterRecord(base).count, 1, 'stale lock reclaimed');
  assert.equal(existsSync(join(dir, '.record.lock')), false, 'lock released');
});

test('G2.8 owner decision: the default push agent for WEBSULI is the shared "websuli"', () => {
  assert.equal(defaultAgent({ repo: 'kosazoltan/WEBSULI', env: {}, branch: () => 'feat/x' }), 'websuli');
  assert.equal(defaultAgent({ repo: 'kosazoltan/WEBSULI', env: { GH_COST_GUARD_AGENT: 'y' }, branch: () => 'feat/x' }), 'y');
  assert.equal(defaultAgent({ repo: 'o/other', env: {}, branch: () => 'feat/x' }), 'feat/x');
});

test('review #843 RV1: the G4.3 evidence check uses the time AFTER the long full run (a 30 min run is not "in the future")', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  let late = false;
  const clock = () => Date.now() + (late ? 30 * 60e3 : 0);
  const s = simulateMerge({ exec: realExec, root: d, n: 11, headSha: head, base: 'main', mode: 'strict', clock,
    runGate: ({ mergeResultSha }) => { late = true; return { ok: null, ev: ev({ head_sha: head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date(Date.now() + 30 * 60e3).toISOString() }) }; } });
  assert.equal(s[2].status, 'PASS', s[2].note);
});

test('review #843 RV2: a half-finished opening (existing draft agent PR) is completed on retry: verify → gh pr ready', () => {
  const d = tmp();
  execFileSync('git', ['init', '-q', d]);
  const f = join(d, 'b.md');
  writeFileSync(f, `body\n\n## Helyi kapu eredmény\n- head_sha: ${H}\n- result: PASS\n\n${AGENT_MARKER}\n`);
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'pr' && args[1] === 'list') return { code: 0, stdout: JSON.stringify([pr(9, 'mine', { labels: [{ name: 'agent' }] })]), stderr: '' };
    if (args[0] === 'pr' && args[1] === 'view') return { code: 0, stdout: JSON.stringify({ number: 9, headRefOid: H, body: readFileSync(f, 'utf8'), isDraft: true }), stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const base = { exec, root: d, head: H, branch: 'mine', title: 'T', bodyFile: f, log: () => {}, env: { GH_COST_GUARD_MODE: 'transition' } };
  assert.equal(openPr(base), 0);
  assert.ok(calls.includes('pr ready 9'), calls.join(' | '));
  assert.ok(!calls.some((c) => c.startsWith('pr create')), 'no second PR');
  calls.length = 0;
  const ready = (cmd, args) => (args[1] === 'view' ? { code: 0, stdout: JSON.stringify({ number: 9, headRefOid: H, body: '', isDraft: false }), stderr: '' } : exec(cmd, args));
  assert.equal(openPr({ ...base, exec: (c, a) => { calls.push(a.join(' ')); return ready(c, a); } }), 0);
  assert.ok(!calls.includes('pr ready 9'), 'an already ready PR is left alone');
});

test('review #843 RV3: renaming a protected file (previous_filename) still needs the owner approval', () => {
  const exec = (cmd, args) => ({ code: 0, stderr: '', stdout: JSON.stringify(args[1] === '--paginate'
    ? [[{ filename: 'docs/old-ci.yml', previous_filename: '.github/workflows/ci.yml', status: 'renamed' }]] : []) });
  const a = approvalStep({ exec, root: '.', n: 12 });
  assert.equal(a.status, 'FAIL');
  assert.match(a.note, /JOVAHAGYAS-KELL #12: workflow-fájl: \.github\/workflows\/ci\.yml/);
});

test('G3.6 limit (owner 2026-12-06): default 6, env override only with a positive integer', () => {
  assert.equal(DEFAULT_MAX_OPEN_AGENT_PRS, 6);
  assert.equal(maxOpenAgentPrs({}), 6);
  assert.equal(maxOpenAgentPrs({ GH_COST_GUARD_MAX_OPEN_PRS: '3' }), 3);
  for (const bad of ['0', '-1', 'abc', '2.5', '']) assert.equal(maxOpenAgentPrs({ GH_COST_GUARD_MAX_OPEN_PRS: bad }), 6, bad);
  const five = [1, 2, 3, 4, 5].map((n) => pr(n, `b${n}`, { labels: [{ name: 'agent' }] }));
  assert.equal(decideOpenSlot({ openPrs: five, branch: 'new' }).action, 'ok', '5 open < 6 → may open');
  assert.equal(decideOpenSlot({ openPrs: [...five, pr(6, 'b6', { labels: [{ name: 'agent' }] })], branch: 'new' }).action, 'wait');
});

test('G3.6 limit: the gate binding follows GH_COST_GUARD_MAX_OPEN_PRS in a fresh process (#860 review)', () => {
  const url = new URL('./gh-cost-guard/lib.mjs', import.meta.url).href;
  const run = (v) => execFileSync(process.execPath, ['--input-type=module', '-e', `import('${url}').then((m) => console.log(m.MAX_OPEN_AGENT_PRS))`],
    { env: { ...process.env, GH_COST_GUARD_MAX_OPEN_PRS: v }, encoding: 'utf8' }).trim();
  assert.equal(run('3'), '3');
  assert.equal(run('nope'), '6');
});

// G43-ERINTETT-E2E (docs/specs/2026-12-10-g43-erintett-e2e.md): the merge-result gate runs only the affected E2E specs by default.
test('G43-ERINTETT-E2E: runFullGate passes --e2e-erintett to gate:full; GH_COST_GUARD_G43_E2E=teljes restores the full suite', () => {
  const runWith = (val) => {
    const calls = [];
    const prev = process.env.GH_COST_GUARD_G43_E2E;
    if (val === undefined) delete process.env.GH_COST_GUARD_G43_E2E; else process.env.GH_COST_GUARD_G43_E2E = val;
    try { runFullGate({ exec: (_c, args) => { calls.push(args); return { code: 0 }; }, wt: mkdtempSync(join(tmpdir(), 'g43-')), mergeResultSha: 'a'.repeat(40), headSha: 'b'.repeat(40) }); }
    finally { if (prev === undefined) delete process.env.GH_COST_GUARD_G43_E2E; else process.env.GH_COST_GUARD_G43_E2E = prev; }
    return calls.find((a) => a[1] === 'gate:full');
  };
  assert.ok(runWith(undefined).includes('--e2e-erintett'));
  assert.ok(!runWith('teljes').includes('--e2e-erintett'));
});

// G43-NAPLO (docs/specs/2026-12-13-g43-naplo.md): #834 12-13 — "gate:full kilépési kód 1" with no name / log of the failing
// sub-gate; the temp worktree cleanup took the output. The step note names the FAIL rows and the full output is kept.
test('G43-NAPLO: a failing gate:full keeps its output in .gate/g43-gate-full.log and names the FAIL rows in the note', () => {
  const wt = mkdtempSync(join(tmpdir(), 'g43n-'));
  const out = ['> gate:full', 'FAIL unit-tests       256.7 s (exit 1)', 'PASS lint                10.0 s', ''].join('\n');
  const r = runFullGate({ exec: (_c, args) => (args[1] === 'gate:full' ? { code: 1, stdout: out, stderr: 'warn' } : { code: 0 }), wt, mergeResultSha: 'a'.repeat(40), headSha: 'b'.repeat(40) });
  assert.equal(r.ok, false);
  assert.match(r.note, /npm run gate:full kilépési kód 1/);
  assert.match(r.note, /FAIL unit-tests 256\.7 s/);
  assert.doesNotMatch(r.note, /lint/);
  const log = readFileSync(join(wt, '.gate', 'g43-gate-full.log'), 'utf8');
  assert.match(log, /unit-tests/);
  assert.match(log, /warn/);
  assert.ok(G4_REPORT_FILES.includes('g43-gate-full.log') && G4_REPORT_FILES.includes('g43-gate-evidence.log'));
});

// Review #895: redaction, terminal controls, symlinked log path, reported write failures.
test('G43-NAPLO (review #895): log and note are redacted, control chars stripped, a symlinked log is not followed, write failure is reported', () => {
  const wt = mkdtempSync(join(tmpdir(), 'g43n2-'));
  const target = join(wt, 'victim.txt');
  writeFileSync(target, 'keep');
  mkdirSync(join(wt, '.gate'), { recursive: true });
  let linked = true;
  try { symlinkSync(target, join(wt, '.gate', 'g43-gate-full.log'), 'file'); } catch { linked = false; }
  const out = 'FAIL unit-tests \u001b]0;pwn\u0007 owner@example.com x\n';
  const r = runFullGate({ exec: () => ({ code: 1, stdout: out, stderr: '' }), wt, mergeResultSha: 'a'.repeat(40), headSha: 'b'.repeat(40) });
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.note, /owner@example\.com/);
  assert.ok(![...r.note].some((c) => c.charCodeAt(0) < 32 || (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159)));
  assert.doesNotMatch(readFileSync(join(wt, '.gate', 'g43-gate-full.log'), 'utf8'), /owner@example\.com/);
  if (linked) assert.equal(readFileSync(target, 'utf8'), 'keep');
  // unwritable log directory: .gate is a file → the failure is reported, the gate result stays FAIL
  const wt2 = mkdtempSync(join(tmpdir(), 'g43n3-'));
  writeFileSync(join(wt2, '.gate'), 'x');
  const r2 = runFullGate({ exec: () => ({ code: 1, stdout: 'FAIL a b', stderr: '' }), wt: wt2, mergeResultSha: 'a'.repeat(40), headSha: 'b'.repeat(40) });
  assert.equal(r2.ok, false);
  assert.match(r2.note, /nem írható/);
});

// Review #895 (codex + vercel): output over REDACT_CAP lost its beginning (capTail) — an early FAIL row vanished from both the
// retained log and the note. The whole output is redacted in line chunks; secrets anywhere in it are still masked.
test('G43-NAPLO (review #895): an output over 8 KiB keeps its early FAIL row and every line, still redacted', () => {
  const wt = mkdtempSync(join(tmpdir(), 'g43n4-'));
  const filler = Array.from({ length: 200 }, (_, i) => `PASS step-${i}        1.0 s  owner${i}@example.com`).join('\n');
  const out = ['FAIL unit-tests       256.7 s (exit 1)', 'auth: Bearer', 'abcdefghijklmnop1234', filler, 'vége'].join('\n');
  assert.ok(out.length > 8 * 1024);
  const r = runFullGate({ exec: () => ({ code: 1, stdout: out, stderr: '' }), wt, mergeResultSha: 'a'.repeat(40), headSha: 'b'.repeat(40) });
  assert.match(r.note, /FAIL unit-tests 256\.7 s/);
  const log = readFileSync(join(wt, '.gate', 'g43-gate-full.log'), 'utf8');
  assert.match(log, /FAIL unit-tests/);
  assert.match(log, /step-0 /);
  assert.match(log, /vége/);
  assert.doesNotMatch(log, /@example\.com/);
  assert.doesNotMatch(log, /abcdefghijklmnop1234/);
});

test('G43-NAPLO (review #895 P1): Bearer, blank lines, then the credential across a chunk boundary is still masked', () => {
  const wt = mkdtempSync(join(tmpdir(), 'g43n5-'));
  const out = `${'x '.repeat(4088)}\nBearer\n\n   \nzyxwvutsrqponmlk9876\nFAIL unit-tests 1.0 s`;
  const r = runFullGate({ exec: () => ({ code: 1, stdout: out, stderr: '' }), wt, mergeResultSha: 'a'.repeat(40), headSha: 'b'.repeat(40) });
  assert.match(r.note, /FAIL unit-tests/);
  const log = readFileSync(join(wt, '.gate', 'g43-gate-full.log'), 'utf8');
  assert.doesNotMatch(log, /zyxwvutsrqponmlk9876/);
  assert.match(log, /Bearer <token>/);
});

test('G43-ERINTETT-E2E (review #871): an affected-scope G4 cache entry does not satisfy GH_COST_GUARD_G43_E2E=teljes', () => {
  const ev = (scope) => ({ checks: [{ name: 'e2e', ok: true, ...(scope ? { e2eScope: scope } : {}) }] });
  assert.equal(g43CacheUsable(ev('erintett'), {}), true);
  assert.equal(g43CacheUsable(ev('erintett'), { GH_COST_GUARD_G43_E2E: 'teljes' }), false);
  assert.equal(g43CacheUsable(ev('teljes'), { GH_COST_GUARD_G43_E2E: 'teljes' }), true);
  assert.equal(g43CacheUsable(ev(null), { GH_COST_GUARD_G43_E2E: 'teljes' }), true);
});

// G4-TAKARITAS-SZUK (docs/specs/2026-12-10-g4-takaritas-szuk.md): measured #815 — an EPERM from the temp worktree cleanup
// replaced the G4.3 result, and the G4 report was lost with the deleted worktree.
test('G4-TAKARITAS-SZUK: a failing cleanup keeps the G4.3 result and adds a cleanup WARN', () => {
  const r = repo();
  writeFileSync(join(r.d, 'b.txt'), 'main\n'); r.g('commit', '-qam', 'main moved');
  const eperm = () => { throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); };
  const exec = (cmd, args, o) => (cmd === 'git' && args[0] === 'worktree' && args[1] === 'remove' ? { code: 1, stdout: '', stderr: 'locked' } : realExec(cmd, args, o));
  const s = simulateMerge({ exec, root: r.d, n: 5, headSha: r.head, base: 'main', mode: 'strict', fsx: { rmSync: eperm },
    runGate: ({ mergeResultSha }) => ({ ok: null, ev: ev({ head_sha: r.head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date().toISOString() }) }) });
  const g43 = s.find((x) => x.name.startsWith('G4.3'));
  assert.equal(g43.status, 'PASS');
  const w = s.find((x) => x.name === 'G4 temp-munkafa takarítása');
  assert.ok(w, 'cleanup WARN present'); assert.equal(w.status, 'WARN'); assert.match(w.note, /EPERM/);
  realExec('git', ['worktree', 'remove', '--force', w.note.split('maradt: ')[1] ?? ''], { cwd: r.d });
  rmSync(w.note.split('maradt: ')[1] ?? '', { recursive: true, force: true });
  realExec('git', ['worktree', 'prune'], { cwd: r.d });
});

test('G4-TAKARITAS-SZUK: keepGateReports copies the existing G4 reports and never throws', () => {
  const wt = mkdtempSync(join(tmpdir(), 'g4keep-'));
  mkdirSync(join(wt, '.gate'), { recursive: true });
  writeFileSync(join(wt, '.gate', 'e2e-summary.txt'), 'gate:e2e FAIL flaky=1');
  writeFileSync(join(wt, '.gate', 'e2e-results.json'), '{}');
  const dest = join(mkdtempSync(join(tmpdir(), 'g4dest-')), 'sha1');
  assert.deepEqual(keepGateReports({ wt, dest }), ['e2e-summary.txt', 'e2e-results.json']);
  assert.match(readFileSync(join(dest, 'e2e-summary.txt'), 'utf8'), /flaky=1/);
  const boom = () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
  const errors = [];
  assert.deepEqual(keepGateReports({ wt, dest, fs: { copyFileSync: boom }, errors }), []);
  assert.equal(errors.length, 2); assert.match(errors[0], /EPERM/);
});

// PRE-PR-READY-SORREND (docs/specs/2026-12-10-pre-pr-ready-sorrend.md): measured #872 — draft open + `gh pr ready` seconds later
// gave two CI runs in reverse order; the late draft run cancelled the real CI. The PR opens ready (one event); a stored
// head / body mismatch puts it back to draft.
test('PRE-PR-READY-SORREND: opens ready without a draft flip; a mismatch goes back to draft', () => {
  const d = tmp();
  execFileSync('git', ['init', '-q', d]);
  const f = join(d, 'b.md');
  writeFileSync(f, 'body\n');
  const run = (headOid) => {
    const calls = [];
    const exec = (cmd, args) => {
      calls.push(args.join(' '));
      if (args[0] === 'pr' && args[1] === 'list') return { code: 0, stdout: '[]', stderr: '' };
      if (args[0] === 'pr' && args[1] === 'view') return { code: 0, stdout: JSON.stringify({ number: 9, headRefOid: headOid, body: readFileSync(f, 'utf8'), isDraft: false }), stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    };
    const rc = openPr({ exec, root: d, head: H, branch: 'new', title: 'T', bodyFile: f, log: () => {}, env: { GH_COST_GUARD_MODE: 'transition' } });
    return { rc, calls };
  };
  const ok = run(H);
  assert.equal(ok.rc, 0);
  assert.ok(ok.calls.some((c) => c.startsWith('pr create') && !c.includes('--draft')));
  assert.ok(!ok.calls.some((c) => c.startsWith('pr ready')));
  const bad = run('f'.repeat(40));
  assert.equal(bad.rc, 1);
  assert.ok(bad.calls.includes('pr ready 9 --undo'));
  // review #874: an unreadable view still puts the PR back to draft (by branch name)
  const calls = [];
  const viewFails = (cmd, args) => { calls.push(args.join(' ')); if (args[1] === 'list') return { code: 0, stdout: '[]', stderr: '' }; if (args[1] === 'view') return { code: 1, stdout: '', stderr: 'HTTP 502' }; return { code: 0, stdout: '', stderr: '' }; };
  assert.equal(openPr({ exec: viewFails, root: d, head: H, branch: 'new', title: 'T', bodyFile: f, log: () => {}, env: { GH_COST_GUARD_MODE: 'transition' } }), 1);
  assert.ok(calls.includes('pr ready new --undo'));
});
