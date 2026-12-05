// Local CI chain guard (docs/specs/2026-12-02-ci-local.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { buildPlan, runDag, evidence, statusArgs, assertCleanTree, e2eVerdict, withoutTests } = await import('./ci-local.mjs');
const { tally, compare, byRule, BASELINE } = await import('./eslint-ratchet.mjs');

test('full plan covers every ci.yml job with a local equivalent and the dependency graph', () => {
  const plan = buildPlan({ mode: 'full' });
  const ids = plan.map((j) => j.id).sort();
  assert.deepEqual(ids, ['audit', 'build', 'e2e', 'e2e-kiegeszito', 'g1-full-tree', 'hygiene', 'learning-db', 'lint', 'lint-ratchet', 'native-arch', 'secrets', 'three-phase', 'typecheck', 'unit-tests']);
  const by = Object.fromEntries(plan.map((j) => [j.id, j]));
  assert.deepEqual(by['unit-tests'].needs, ['typecheck']);
  assert.deepEqual(by['learning-db'].needs, ['typecheck']);
  assert.deepEqual(by.e2e.needs, ['build']);
  assert.deepEqual(by['e2e-kiegeszito'].needs, ['e2e']);
  assert.ok(plan.every((j) => j.steps.length > 0 && j.ci), 'every job names its ci.yml counterpart and has steps');
  const flat = JSON.stringify(plan);
  for (const needle of ['tsconfig.test.json', '--max-warnings', 'run-learning-db-tests.ts', 'three-phase-check.mjs', 'skills-sync-check.mjs', 'gate-e2e.mjs', 'check-native-arch.mjs', 'hooks']) {
    assert.ok(flat.includes(needle), needle);
  }
});

test('scheduler: respects the concurrency limit and dependencies; a failure skips its dependents', async () => {
  let running = 0;
  let peak = 0;
  const order = [];
  const mk = (id, needs, ok = true) => ({ id, needs, run: async () => {
    running += 1; peak = Math.max(peak, running); order.push(id);
    await new Promise((r) => setTimeout(r, 20));
    running -= 1;
    return ok;
  } });
  const res = await runDag([mk('a', []), mk('b', []), mk('c', []), mk('d', ['a'], false), mk('e', ['d']), mk('f', ['b'])], { limit: 2 });
  assert.ok(peak <= 2, `peak ${peak}`);
  assert.equal(res.d.status, 'FAIL');
  assert.equal(res.e.status, 'SKIP');
  assert.equal(res.f.status, 'PASS');
  assert.ok(order.indexOf('d') > order.indexOf('a'));
  assert.ok(Object.values(res).every((r) => typeof r.ms === 'number'));
});

test('scheduler: `after` orders without requiring success; learning-db never overlaps unit-tests / e2e', async () => {
  const order = [];
  const mk = (id, needs, after, ok = true) => ({ id, needs, after, run: async () => { order.push(`+${id}`); await new Promise((r) => setTimeout(r, 15)); order.push(`-${id}`); return ok; } });
  const res = await runDag([mk('db', [], [], false), mk('unit', [], ['db'])], { limit: 4 });
  assert.equal(res.unit.status, 'PASS');
  assert.ok(order.indexOf('+unit') > order.indexOf('-db'));
  const by = Object.fromEntries(buildPlan({ mode: 'full' }).map((j) => [j.id, j]));
  assert.deepEqual(by['unit-tests'].after, ['learning-db']);
  assert.deepEqual(by.e2e.after, ['learning-db', 'unit-tests']); // owner 2026-12-02: nothing heavy next to E2E
});

// CI-LOCAL-JOB-HANG-OR (docs/specs/2026-12-05-ci-local-hang-or.md): a step silent for N min fails the job with HANG and the
// whole process tree is killed; a chatty step is never cut; a dependent job is not started. Short limits (1-1.5 s) via the step.
// The grandchild is detached on Windows: libuv's job object would otherwise kill it with its parent and hide a missing /T.
const hangLib = () => import('./lib/hang-guard.mjs');
// Namespaced fs/os: other branches extend the top-level import list (no duplicate bindings after a merge).
const hfs = await import('node:fs');
const hos = await import('node:os');
const silentChild = (pidFile) => ({
  cmd: process.execPath, cwd: 'root',
  args: ['-e', "const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e5)'],{stdio:'ignore',detached:process.platform==='win32'});"
    + "require('fs').writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,gc:c.pid}));setInterval(()=>{},1e5)", pidFile],
});
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sink = () => { const s = { text: '', write(d) { s.text += String(d); return true; } }; return s; };
const hangTmp = () => hfs.mkdtempSync(join(hos.tmpdir(), 'ci-hang-'));

test('HANG: silence limits per job type (unit/typecheck/build/lint/learning-db 20 min, e2e 45 min) and env overrides', async () => {
  const { hangLimitMs } = await hangLib();
  for (const id of ['unit-tests', 'typecheck', 'build', 'lint', 'learning-db', 'audit']) assert.equal(hangLimitMs(id, {}), 20 * 60e3, id);
  for (const id of ['e2e', 'e2e-kiegeszito']) assert.equal(hangLimitMs(id, {}), 45 * 60e3, id);
  assert.equal(hangLimitMs('unit-tests', { CI_LOCAL_HANG_MIN: '0.5' }), 30e3);
  assert.equal(hangLimitMs('unit-tests', { CI_LOCAL_HANG_MIN: '0.5', CI_LOCAL_HANG_MIN_UNIT_TESTS: '2' }), 120e3);
  assert.equal(hangLimitMs('e2e', { CI_LOCAL_HANG_MIN_UNIT_TESTS: '2' }), 45 * 60e3);
  for (const bad of ['0', '-1', 'x', '']) assert.equal(hangLimitMs('build', { CI_LOCAL_HANG_MIN: bad }), 20 * 60e3, `ignored: '${bad}'`);
  const { buildPlan: bp, withHangLimits } = await import('./ci-local.mjs');
  const plan = withHangLimits(bp({ mode: 'full' }), {});
  for (const j of plan) for (const st of j.steps) { assert.equal(st.job, j.id); assert.equal(st.hangMs, hangLimitMs(j.id, {})); }
});

test('HANG: a silent step fails with HANG, its whole process tree is killed', async () => {
  const { runStep, jobHangs } = await import('./ci-local.mjs');
  const dir = hangTmp();
  const pidFile = join(dir, 'pids.json');
  const log = sink();
  const t0 = Date.now();
  const code = await runStep({ ...silentChild(pidFile), job: 'hang-a', hangMs: 1500 }, log, { ...process.env });
  assert.notEqual(code, 0);
  assert.ok(Date.now() - t0 < 20e3, `stopped in ${Date.now() - t0} ms`);
  assert.match(log.text, /HANG: no output for 0\.025 min/);
  assert.equal(jobHangs.get('hang-a'), 'HANG: no output for 0.025 min');
  const { pid, gc } = JSON.parse(hfs.readFileSync(pidFile, 'utf8'));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(alive(pid), false, `child ${pid} still alive`);
  const gcAlive = alive(gc);
  if (gcAlive) process.kill(gc);
  assert.equal(gcAlive, false, `grandchild ${gc} still alive`);
  hfs.rmSync(dir, { recursive: true, force: true });
});

test('HANG: a step that keeps writing (stdout and stderr) is never cut, however long it runs', async () => {
  const { runStep, jobHangs } = await import('./ci-local.mjs');
  const log = sink();
  const code = await runStep({ cmd: process.execPath, cwd: 'root', job: 'chatty', hangMs: 1000,
    args: ['-e', "let i=0;const t=setInterval(()=>{(i%2?process.stderr:process.stdout).write('tick '+i+'\\n');if(++i>=12){clearInterval(t)}},250)"] }, log, { ...process.env });
  assert.equal(code, 0, log.text);
  assert.equal(jobHangs.has('chatty'), false);
  assert.match(log.text, /tick 11/);
});

test('HANG: the hung job FAILs with the HANG summary line and its dependent job is not started', async () => {
  const { runStep, hangSummary } = await import('./ci-local.mjs');
  const dir = hangTmp();
  let started = false;
  const res = await runDag([
    { id: 'hang-b', needs: [], run: async () => (await runStep({ ...silentChild(join(dir, 'p.json')), job: 'hang-b', hangMs: 1000 }, sink(), { ...process.env })) === 0 },
    { id: 'dependent', needs: ['hang-b'], run: async () => { started = true; return true; } },
  ], { limit: 2 });
  assert.equal(res['hang-b'].status, 'FAIL');
  assert.equal(res.dependent.status, 'SKIP');
  assert.equal(started, false);
  assert.equal(hangSummary('hang-b'), 'FAIL hang-b HANG: no output for 0.017 min');
  assert.equal(hangSummary('dependent'), null);
  hfs.rmSync(dir, { recursive: true, force: true });
});

test('HANG: an e2e HANG drops a stale .gate/e2e-results.json (the known-E2E filter must never see an old report)', async () => {
  const { dropStaleE2eReport } = await import('./ci-local.mjs');
  const dir = hangTmp();
  const f = join(dir, 'e2e-results.json');
  hfs.writeFileSync(f, '{}');
  dropStaleE2eReport('unit-tests', dir);
  assert.equal(hfs.existsSync(f), true);
  dropStaleE2eReport('e2e', dir);
  assert.equal(hfs.existsSync(f), false);
  hfs.rmSync(dir, { recursive: true, force: true });
});

test('evidence binds the result to the commit SHA and the tree hash', () => {
  const ev = evidence({ sha: 'abc', tree: 'def', branch: 'x', base: 'b', mode: 'full', startedAt: 't', ms: 5, cleanAfter: true,
    results: { a: { status: 'PASS', ms: 1 } } });
  assert.equal(ev.sha, 'abc');
  assert.equal(ev.tree, 'def');
  assert.equal(ev.allPass, true);
});

test('commit status is posted only when every job passed on a clean, unchanged tree', () => {
  const ok = { sha: 'abc', tree: 'def', allPass: true, cleanAfter: true, ms: 60000, jobs: { a: { status: 'PASS', ms: 1 } } };
  const args = statusArgs(ok, 'kosazoltan/WEBSULI');
  assert.deepEqual(args.slice(0, 2), ['api', 'repos/kosazoltan/WEBSULI/statuses/abc']);
  assert.ok(args.includes('state=success') && args.includes('context=ci-local'));
  assert.equal(statusArgs({ ...ok, allPass: false }, 'r'), null);
  assert.equal(statusArgs({ ...ok, cleanAfter: false }, 'r'), null);
});

test('a dirty tree is refused before anything runs', () => {
  assert.throws(() => assertCleanTree(' M source/x.ts\n'), /tiszta|clean/i);
  assert.doesNotThrow(() => assertCleanTree(''));
});

test('package.json exposes gate:full / gate:evidence / gate:commit', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['gate:full'], 'node scripts/qa/ci-local.mjs');
  assert.equal(pkg.scripts['qa:ci-local'], 'npm run gate:full');
  assert.equal(pkg.scripts['gate:evidence'], 'node scripts/qa/gate-evidence.mjs');
  assert.equal(pkg.scripts['gate:commit'], 'node scripts/qa/gate-commit.mjs --staged');
  assert.equal(pkg.scripts['gate:e2e'], 'node scripts/qa/gate-e2e.mjs');
});

test('eslint ratchet: a new finding (file + rule) is an increase, a fixed one a decrease', () => {
  const base = tally([{ filePath: join(root, 'source', 'tests', 'a.ts'), messages: [{ ruleId: 'no-console', severity: 1 }] }]);
  assert.deepEqual(base, { 'tests/a.ts::no-console': 1 });
  const now = { 'tests/a.ts::no-console': 1, 'tests/b.ts::prefer-const': 1 };
  const c = compare(base, now);
  assert.deepEqual(c.increased.map((i) => i.key), ['tests/b.ts::prefer-const']);
  assert.equal(compare(now, base).decreased.length, 1);
  assert.deepEqual(byRule(now), { 'no-console': 1, 'prefer-const': 1 });
});

test('eslint ratchet baseline is committed and consistent', () => {
  const b = JSON.parse(readFileSync(BASELINE, 'utf8'));
  assert.deepEqual(b.byRule, byRule(b.counts));
  assert.ok(Object.keys(b.counts).every((k) => /^[^\\]+::[\w@/-]+$/.test(k)));
});

test('e2e verdict: only measured Windows-only failures are tolerated', () => {
  const report = { suites: [{ title: 'game-win-paths.spec.ts', specs: [], suites: [{ title: 'games', specs: [
    { file: 'game-win-paths.spec.ts', title: 'A', tests: [{ status: 'unexpected' }] },
    { file: 'game-win-paths.spec.ts', title: 'B', tests: [{ status: 'expected' }] },
    { file: 'other.spec.ts', title: 'C', tests: [{ status: 'unexpected' }] },
  ] }] }] };
  const v = e2eVerdict(report, { tesztek: [{ fajl: 'tests/game-win-paths.spec.ts', cim: 'A' }] });
  assert.equal(v.failed.length, 2);
  assert.deepEqual(v.known.map((f) => f.cim), ['games › A']);
  assert.deepEqual(v.unknown.map((f) => f.fajl), ['tests/other.spec.ts']);
  const platform = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'ci-local-platform.json'), 'utf8'));
  assert.ok(platform.tesztek.every((k) => k.fajl && k.cim && k.ok && k.mert), 'every entry has a measured reason');
  const left = withoutTests(report, v.known);
  assert.deepEqual(left.suites[0].suites[0].specs.map((x) => x.title), ['B', 'C']);
});

test('G2.5: the e2e jobs go through the S8 runner (gate:e2e)', () => {
  const plan = buildPlan({ mode: 'full' });
  assert.ok(JSON.stringify(plan.find((j) => j.id === 'e2e')).includes('gate-e2e.mjs'));
  assert.ok(JSON.stringify(plan.find((j) => j.id === 'e2e-kiegeszito')).includes('--extra'));
});

test('G2.5: e2e stats — flaky or unexpected => blocking', async () => {
  const { e2eStats } = await import('./ci-local.mjs');
  assert.deepEqual(e2eStats({ stats: { expected: 5, unexpected: 0, flaky: 0, skipped: 1 } }), { passed: 5, failed: 0, flaky: 0, skipped: 1, block: false });
  assert.equal(e2eStats({ stats: { expected: 5, unexpected: 0, flaky: 1, skipped: 0 } }).block, true);
  assert.equal(e2eStats({ stats: { expected: 5, unexpected: 1, flaky: 0, skipped: 0 } }).block, true);
});

test('R4.2: playwright.config.ts refuses to run in CI', () => {
  const cfg = readFileSync(join(root, 'source', 'playwright.config.ts'), 'utf8');
  assert.match(cfg, /if \(process\.env\.CI\) \{\s*throw new Error\('GH-COST-GUARD R2\.3/);
  assert.match(cfg, /forbidOnly: true/);
});

test('.gate/ is gitignored and lefthook.yml wires G1 + G2', () => {
  assert.match(readFileSync(join(root, '.gitignore'), 'utf8'), /^\/?\.gate\/?$/m);
  const lh = readFileSync(join(root, 'lefthook.yml'), 'utf8');
  for (const s of ['pre-commit:', 'commit-msg:', 'pre-push:', 'gate:commit', 'gate:full', 'gate:evidence']) assert.ok(lh.includes(s), s);
});

test('#844 + #846: the three-phase job is built from scripts/qa/local-suite.json, not from ci.yml (no node --test there)', () => {
  const suite = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'local-suite.json'), 'utf8'));
  const tp = buildPlan({ mode: 'full' }).find((j) => j.id === 'three-phase');
  const lines = tp.steps.map((st) => (st.args || []).join(' '));
  for (const g of suite.qaTests) assert.ok(lines.includes(`--test ${g}`), `qaTests: ${g}`);
  for (const c of suite.staticChecks) assert.ok(lines.includes(c.replace(/^node /, '')), `staticChecks: ${c}`);
  assert.ok(lines.some((l) => l.startsWith('scripts/qa/three-phase-check.mjs --base')));
  assert.doesNotMatch(readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8'), /node --test/);
});
