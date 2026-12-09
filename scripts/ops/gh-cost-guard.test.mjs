// docs/specs/2026-12-02-gh-cost-guard-g3g4.md — GH-COST-GUARD v2 G3 / G4 / R7 (scripts/ops/gh-cost-guard/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { realExec } from '../qa/gates/lib.mjs';
import {
  maxOpenAgentPrs, DEFAULT_MAX_OPEN_AGENT_PRS,
  AGENT_MARKER, approvalReasons, checkEvidence, decideApproval, decideOpenSlot, guardMode, SECTION_TITLE, upsertGateSection,
} from './gh-cost-guard/lib.mjs';
import { bodyComplete, evidenceStep, openPr, slotStep, writeBodySection } from './gh-cost-guard/pre-pr.mjs';
import { prSection, SPEC as E1_SPEC } from '../qa/gate-evidence.mjs';
import { approvalStep, costGuardMergeSteps, haltStep, reapWorktreeProcesses, simulateMerge } from './gh-cost-guard/pre-merge.mjs';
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
// #860 gate failure: simulateMerge sweeps `g4-<n>-*` leftovers of its tmpRoot (default: the REAL os.tmpdir()). A stale real
// leftover on the machine added a sweep step (and the test deleted it) — every simulateMerge call here gets its own tmpRoot.
const sim = (o) => simulateMerge({ tmpRoot: tmp(), ...o });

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

test('G3.5/G3.6 open: waits while full, then exit 75; when free: draft + label agent, then ready', () => {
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
  assert.match(create, /--draft/); assert.match(create, /--label agent/);
  assert.ok(calls.some((c) => c === 'pr ready 9'));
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

test('G2.8 / R7: push ≤ 10/day/repo/agent → 76; dispatch ≤ 5/day/repo → 77', () => {
  const dir = tmp();
  for (let i = 0; i < 10; i += 1) assert.equal(counterRecord({ dir, kind: 'push', repo: 'o/r', agent: 'x', day: 'd' }).code, 0);
  const r = counterRecord({ dir, kind: 'push', repo: 'o/r', agent: 'x', day: 'd' });
  assert.equal(r.code, 76); assert.equal(r.count, 10);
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
  const tmpRoot = tmp();
  const s = simulateMerge({ exec: realExec, root: d, n: 1, headSha: head, base: 'main', mode: 'transition', tmpRoot });
  assert.deepEqual(s.map((x) => x.status), ['PASS', 'PASS', 'WARN']);
  assert.match(s[1].note, /merge_result_sha [0-9a-f]{12}/);
  assert.equal(g('rev-parse', 'pr'), head);
  assert.equal(g('worktree', 'list').split('\n').length, 1);
  assert.deepEqual(readdirSync(tmpRoot), [], 'temp worktree and its owner marker are gone');
});

test('G4.2: conflict → FAIL; G4.3 strict: the gate runner E1 must carry the merge-result sha', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'a.txt'), 'main\n'); g('commit', '-qam', 'conflict');
  const c = sim({ exec: realExec, root: d, n: 2, headSha: head, base: 'main', mode: 'transition' });
  assert.equal(c[1].status, 'FAIL'); assert.match(c[1].note, /a\.txt/);
  const r2 = repo();
  writeFileSync(join(r2.d, 'b.txt'), 'main\n'); r2.g('commit', '-qam', 'main moved');
  let seen;
  const good = sim({ exec: realExec, root: r2.d, n: 3, headSha: r2.head, base: 'main', mode: 'strict',
    runGate: ({ wt, mergeResultSha, headSha: prHead }) => {
      // #846 alignment (I3): gate:full needs a clean tree whose HEAD is the commit it runs on.
      assert.equal(realExec('git', ['rev-parse', 'HEAD'], { cwd: wt }).stdout.trim(), mergeResultSha);
      assert.equal(realExec('git', ['status', '--porcelain'], { cwd: wt }).stdout.trim(), '');
      assert.equal(prHead, r2.head);
      seen = mergeResultSha; return { ok: null, ev: ev({ head_sha: r2.head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date().toISOString() }) }; } });
  assert.equal(good[2].status, 'PASS'); assert.match(seen, /^[0-9a-f]{40}$/);
  const bad = sim({ exec: realExec, root: r2.d, n: 3, headSha: r2.head, base: 'main', mode: 'strict', runGate: () => ({ ok: false, note: 'npm run gate:full kilépési kód 1' }) });
  assert.equal(bad[2].status, 'FAIL');
  const dry = sim({ exec: realExec, root: r2.d, n: 3, headSha: r2.head, base: 'main', mode: 'strict', dryRun: true, runGate: () => assert.fail('no heavy run in dry mode') });
  assert.equal(dry[2].status, 'SKIP');
  assert.ok(!existsSync(join(r2.d, '.git', 'worktrees')) || r2.g('worktree', 'list').split('\n').length === 1);
});

test('G4.3 cache: the same merge result is not re-run; a failed prerequisite skips the simulation entirely', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  const cacheDir = tmp();
  let runs = 0;
  const runGate = ({ mergeResultSha }) => { runs += 1; return { ok: null, ev: ev({ head_sha: head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date().toISOString() }) }; };
  const a = sim({ exec: realExec, root: d, n: 5, headSha: head, base: 'main', mode: 'strict', runGate, cacheDir });
  const b = sim({ exec: realExec, root: d, n: 5, headSha: head, base: 'main', mode: 'strict', runGate, cacheDir });
  assert.equal(runs, 1); assert.equal(a[2].status, 'PASS'); assert.match(b[2].note, /már lefutott/);
  assert.equal(a[1].note, b[1].note, 'deterministic merge-result sha');
  const dir = tmp();
  const exec = (cmd, args) => (cmd === 'git' ? assert.fail(`no git when skipped: ${args.join(' ')}`)
    : { code: 0, stderr: '', stdout: JSON.stringify(args[1] === '--paginate' ? [[{ filename: 'a.ts' }]] : []) });
  const s = costGuardMergeSteps({ exec, root: d, n: 5, headSha: head, dir, prerequisitesOk: false, env: { GH_COST_GUARD_MODE: 'transition' } });
  assert.deepEqual(s.map((x) => x.status), ['PASS', 'PASS', 'SKIP']);
});

// ---- LANC-ELAKADAS-GYOKEROK #860 (docs/specs/2026-12-07-g4-takaritas-eperm.md): the cleanup of the temp worktree must not
// fail the merge gate. Measured 12-07 14:22: G4.3 PASS + cache written, then `rmSync` in `finally` threw EPERM (Windows file
// lock) → the whole step became "adatgyűjtés (gh / hálózat) FAIL".
const eperm = (p) => Object.assign(new Error(`EPERM, Permission denied: '${p}'`), { code: 'EPERM' });
const isWorktree = (p) => existsSync(join(String(p), '.git'));
const okGate = (head) => ({ mergeResultSha }) => ({ ok: null, ev: ev({ head_sha: head, gate: 'G4', merge_result_sha: mergeResultSha, timestamp_utc: new Date().toISOString() }) });

test('#860 EPERM: worktree remove + rmSync throw EPERM → no throw, the G4.3 PASS stays, a WARN "takarítás elmaradt" step, 3 tries', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  const tmpRoot = tmp();
  let removes = 0;
  let rms = 0;
  const sleeps = [];
  let wtSeen = null;
  const exec = (cmd, args, o) => {
    if (cmd === 'git' && args[0] === 'worktree' && args[1] === 'remove') { removes += 1; wtSeen = args.at(-1); throw eperm(args.at(-1)); }
    return realExec(cmd, args, o);
  };
  const fs = { rmSync: (p, o) => { if (isWorktree(p)) { rms += 1; throw eperm(p); } return rmSync(p, o); } };
  let s;
  assert.doesNotThrow(() => { s = simulateMerge({ exec, root: d, n: 860, headSha: head, base: 'main', mode: 'strict', runGate: okGate(head),
    fs, sleep: (ms) => sleeps.push(ms), reapStrays: () => 0, tmpRoot }); });
  const byName = Object.fromEntries(s.map((x) => [x.name, x]));
  assert.equal(byName['G4.3 teljes kapu a merge-eredményen'].status, 'PASS');
  const w = byName['G4 temp-munkafa takarítása'];
  assert.ok(w, 'a cleanup WARN step');
  assert.equal(w.status, 'WARN');
  assert.match(w.note, /takarítás elmaradt: .*g4-860-/);
  assert.match(w.note, /EPERM/);
  assert.equal(removes, 3); assert.equal(rms, 3); assert.equal(sleeps.length, 2, 'back-off between the tries');
  assert.ok(existsSync(wtSeen), 'the locked folder is left for the next run');
  assert.ok(existsSync(`${wtSeen}.owner`), 'the owner marker stays so the next run can sweep it');
  realExec('git', ['worktree', 'remove', '--force', wtSeen], { cwd: d });
});

test('#860 EPERM: a short lock (rmSync fails twice, then works) → no WARN, the folder is gone, the branch did not move', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  let fails = 2;
  let wtSeen = null;
  const exec = (cmd, args, o) => {
    if (cmd === 'git' && args[0] === 'worktree' && args[1] === 'remove') { wtSeen = args.at(-1); return { code: 1, stdout: '', stderr: `error: failed to delete '${args.at(-1)}': Permission denied` }; }
    return realExec(cmd, args, o);
  };
  const fs = { rmSync: (p, o) => { if (isWorktree(p) && fails > 0) { fails -= 1; throw eperm(p); } return rmSync(p, o); } };
  const s = simulateMerge({ exec, root: d, n: 861, headSha: head, base: 'main', mode: 'strict', runGate: okGate(head), fs, sleep: () => {}, reapStrays: () => 0, tmpRoot: tmp() });
  assert.deepEqual(s.map((x) => x.status), ['PASS', 'PASS', 'PASS']);
  assert.ok(wtSeen && !existsSync(wtSeen) && !existsSync(`${wtSeen}.owner`));
  assert.equal(g('rev-parse', 'pr'), head);
  assert.equal(g('worktree', 'list').split('\n').length, 1, 'pruned');
});

test('#860 sweep: the next run removes g4-<n>-* leftovers without a live user; live / fresh unmarked / foreign ones stay', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  const tmpRoot = tmp();
  const DEAD = 999_999_001;
  const mk = (name, owner, ageMs = 0) => {
    const p = join(tmpRoot, name);
    mkdirSync(join(p, 'source'), { recursive: true }); writeFileSync(join(p, 'source', 'x.txt'), 'x');
    if (owner) writeFileSync(`${p}.owner`, JSON.stringify(owner));
    if (ageMs) { const t = new Date(Date.now() - ageMs); utimesSync(p, t, t); }
    return p;
  };
  const dead = mk('g4-7-dead01', { pid: DEAD, root: d });
  const live = mk('g4-7-live01', { pid: process.pid, root: d });
  const fresh = mk('g4-7-fresh1');
  const old = mk('g4-7-old001', null, 10 * 3600_000);
  const foreign = mk('g4-7-forei1', { pid: DEAD, root: join(d, 'other-repo') });
  const other = mk('g4x-7-keep01', null, 10 * 3600_000);
  const s = simulateMerge({ exec: realExec, root: d, n: 8, headSha: head, base: 'main', mode: 'transition', tmpRoot, isAlive: (pid) => pid === process.pid, sleep: () => {} });
  assert.ok(!existsSync(dead) && !existsSync(`${dead}.owner`), 'dead owner → swept');
  assert.ok(!existsSync(old), 'unmarked and older than the full-gate limit → swept');
  for (const keep of [live, fresh, foreign, other]) assert.ok(existsSync(keep), `kept: ${keep}`);
  const sw = s.find((x) => x.name === 'G4 korábbi temp-munkafa maradványa');
  assert.ok(sw && sw.status === 'PASS' && /2 eltávolítva/.test(sw.note), JSON.stringify(sw));
  assert.equal(s.find((x) => x.name === 'G4.2 merge-szimuláció').status, 'PASS');
});

test('#860 process tree: after the real G4.3 run the strays holding the temp worktree are stopped BEFORE the cleanup', () => {
  const { d, g, head } = repo();
  writeFileSync(join(d, 'b.txt'), 'main\n'); g('commit', '-qam', 'main moved');
  const order = [];
  const exec = (cmd, args, o) => {
    if (cmd === 'git' && args[0] === 'worktree' && args[1] === 'remove') order.push('remove');
    return realExec(cmd, args, o);
  };
  const reapStrays = ({ wt }) => { order.push(`reap:${existsSync(wt) ? 'present' : 'gone'}`); return 2; };
  const s = simulateMerge({ exec, root: d, n: 862, headSha: head, base: 'main', mode: 'strict', runGate: okGate(head), reapStrays, tmpRoot: tmp(), sleep: () => {} });
  assert.deepEqual(order.slice(0, 2), ['reap:present', 'remove']);
  const w = s.find((x) => x.name === 'G4 temp-munkafa takarítása');
  assert.ok(w && w.status === 'WARN' && /árva folyamat leállítva: 2/.test(w.note), JSON.stringify(w));
  assert.equal(s.find((x) => x.name === 'G4.3 teljes kapu a merge-eredményen').status, 'PASS');
  // a throwing reaper is a WARN too, never an exception; without a real G4.3 run (dry) no reaper is called
  const r2 = repo();
  writeFileSync(join(r2.d, 'b.txt'), 'main\n'); r2.g('commit', '-qam', 'main moved');
  const t = simulateMerge({ exec: realExec, root: r2.d, n: 863, headSha: r2.head, base: 'main', mode: 'strict', runGate: okGate(r2.head), reapStrays: () => { throw new Error('powershell missing'); }, tmpRoot: tmp(), sleep: () => {} });
  assert.match(t.find((x) => x.name === 'G4 temp-munkafa takarítása')?.note ?? '', /árva folyamatok leállítása sikertelen: powershell missing/);
  let reaped = 0;
  simulateMerge({ exec: realExec, root: r2.d, n: 864, headSha: r2.head, base: 'main', mode: 'strict', dryRun: true, reapStrays: () => { reaped += 1; return 0; }, tmpRoot: tmp(), sleep: () => {} });
  assert.equal(reaped, 0);
});

test('#860 reaper (real process list): a live process carrying the temp worktree path is stopped; an unrelated one is not', { timeout: 120_000 }, async () => {
  const { spawn } = await import('node:child_process');
  const wt = join(tmp(), 'g4-865-AbCdEf');
  mkdirSync(wt, { recursive: true });
  const stray = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 90000)', join(wt, 'source', 'server.js')], { stdio: 'ignore', windowsHide: true });
  const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 90000)', join(tmp(), 'other.js')], { stdio: 'ignore', windowsHide: true });
  const exited = new Promise((r) => stray.once('exit', () => r(true)));
  try {
    await new Promise((r) => setTimeout(r, 500));
    const k = reapWorktreeProcesses({ wt });
    assert.equal(k, 1);
    assert.equal(await Promise.race([exited, new Promise((r) => setTimeout(() => r(false), 30_000).unref())]), true, 'the stray exited');
    assert.equal(bystander.exitCode, null, 'the unrelated process is alive');
  } finally { stray.kill(); bystander.kill(); }
});

test('G2.8 owner decision: shared websuli push budget; over 10 only with a written owner permit (limit 10 + N)', () => {
  const dir = tmp(); const permitDir = tmp();
  const base = { dir, kind: 'push', repo: 'o/r', agent: 'websuli', day: 'd', permitDir };
  for (let i = 0; i < 10; i += 1) assert.equal(counterRecord(base).code, 0);
  const blocked = counterCheck(base);
  assert.equal(blocked.code, 76); assert.equal(blocked.limit, 10); assert.equal(blocked.permit, 0);
  assert.match(pushLimitMessage({ ...blocked, kind: 'push', who: 'o/r / websuli', day: 'd', permitDir }), /^PUSH-ENGEDELY-KELL: 10\/10 /);
  assert.equal(readPermit({ permitDir, day: 'd' }), 0, 'no file = no permit');
  writeFileSync(join(permitDir, 'd.txt'), 'engedély: +2 push, tulajdonos űrlap 2026-12-02 21:10\nmegjegyzés: nem számít\nengedély: +1 push, tulajdonos űrlap 21:30\n');
  assert.equal(readPermit({ permitDir, day: 'd' }), 3);
  const allowed = counterCheck(base);
  assert.equal(allowed.code, 0); assert.equal(allowed.limit, 13);
  for (let i = 0; i < 3; i += 1) assert.equal(counterRecord(base).code, 0);
  assert.equal(counterRecord(base).code, 76, 'the permit is used up');
  assert.equal(counterCheck({ ...base, day: 'd2' }).limit, 10, 'a permit is per day');
  for (let i = 0; i < 5; i += 1) counterRecord({ ...base, kind: 'dispatch' });
  assert.equal(counterCheck({ ...base, kind: 'dispatch' }).code, 77, 'the permit does not raise the dispatch limit');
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
  const s = sim({ exec: realExec, root: d, n: 11, headSha: head, base: 'main', mode: 'strict', clock,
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
