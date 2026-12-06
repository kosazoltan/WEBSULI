// Local CI chain guard (docs/specs/2026-12-02-ci-local.md).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

// CI-LOCAL-NEHEZ-HELY (owner 2026-12-05, E2E-UNIT-NEM-FED): the heavy CPU jobs hold a NORMAL nehez.sh slot for their whole run.
const nehezMod = await import('./ci-local.mjs');
const pauseMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntil(fn, ms = 20_000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('waitUntil timeout'); await pauseMs(20); }
}

test('CI-LOCAL-NEHEZ-HELY: typecheck / unit-tests / build are heavy (nehez.sh slot); cheap jobs and the E2E runners are not', () => {
  const by = Object.fromEntries(buildPlan({ mode: 'full' }).map((j) => [j.id, j]));
  for (const id of ['typecheck', 'unit-tests', 'build']) assert.equal(by[id].heavy, true, id);
  for (const id of ['hygiene', 'audit', 'secrets', 'native-arch', 'g1-full-tree', 'e2e', 'e2e-kiegeszito']) assert.ok(!by[id].heavy, id);
  // gate:e2e takes the EXCLUSIVE nehez lock itself: a slot around it would deadlock on our own slot
  assert.ok(!by.e2e.heavy && !by['e2e-kiegeszito'].heavy);
});

test('CI-LOCAL-NEHEZ-HELY: in gate:full every heavy job ends before the own E2E (it never waits for its own unit slot)', () => {
  const plan = buildPlan({ mode: 'full' });
  const by = Object.fromEntries(plan.map((j) => [j.id, j]));
  const before = (id, seen = new Set()) => {
    for (const d of [...by[id].needs, ...(by[id].after || [])]) if (!seen.has(d)) { seen.add(d); before(d, seen); }
    return seen;
  };
  const e2eDeps = before('e2e');
  for (const j of plan.filter((x) => x.heavy)) assert.ok(e2eDeps.has(j.id), `${j.id} must finish before e2e (needs/after)`);
});

test('CI-LOCAL-NEHEZ-HELY: slot policy — inherited slot (WEBSULI_NEHEZ_HELD, live E2E holder, ci-local inside nehez.sh) asks for none', () => {
  const { nehezSlotPolicy, NEHEZ_HELD_ENV } = nehezMod;
  const sh = fileURLToPath(import.meta.url); // any existing file stands for nehez.sh
  const base = { nehezSh: sh, inheritsE2e: () => false, insideNehez: () => false };
  assert.equal(nehezSlotPolicy({ ...base, env: {} }).take, true);
  assert.equal(NEHEZ_HELD_ENV, 'WEBSULI_NEHEZ_HELD');
  // #858 (T10): WEBSULI_NEHEZ_HELD names the held slot's flag file; only a live (`held …`) flag is an inherited slot
  const flagDir = mkdtempSync(join(tmpdir(), 'cinh-marker-'));
  const live = join(flagDir, 'nehez-held.1-unit-tests.flag');
  writeFileSync(live, 'held 77');
  assert.equal(nehezSlotPolicy({ ...base, env: { WEBSULI_NEHEZ_HELD: live } }).take, false);
  assert.equal(nehezSlotPolicy({ ...base, env: { WEBSULI_NEHEZ_HELD: '123' } }).take, true, 'a leaked / hand-set marker is no slot');
  assert.equal(nehezSlotPolicy({ ...base, env: {}, inheritsE2e: () => true }).take, false);
  assert.equal(nehezSlotPolicy({ ...base, env: {}, insideNehez: () => true }).take, false);
  assert.equal(nehezSlotPolicy({ ...base, env: { CI_LOCAL_NO_NEHEZ: '1' } }).take, false);
  assert.equal(nehezSlotPolicy({ ...base, env: {}, nehezSh: join(tmpdir(), 'no-such-nehez.sh') }).take, false);
  for (const r of [nehezSlotPolicy({ ...base, env: { WEBSULI_NEHEZ_HELD: live } }), nehezSlotPolicy({ ...base, env: {}, insideNehez: () => true })]) assert.match(r.reason, /inherit/);
  rmSync(live);
  assert.equal(nehezSlotPolicy({ ...base, env: { WEBSULI_NEHEZ_HELD: live } }).take, true, 'the marked slot is gone');
  rmSync(flagDir, { recursive: true, force: true });
  // #858 (T17): unknown nehez.sh ancestry (unreadable process table) → the heavy job fails visibly, it never asks a slot it may wait on itself for
  const unknown = nehezSlotPolicy({ ...base, env: {}, insideNehez: () => null });
  assert.equal(unknown.take, null);
  assert.match(unknown.reason, /process table/);
});

test('#858: an unknown slot policy (take: null) fails the job without asking a slot; the table query retries before giving up', async () => {
  const { withNehezSlot, processTable } = nehezMod;
  const lines = [];
  let ran = 0;
  const ok = await withNehezSlot(async () => { ran += 1; return true; }, { env: {}, take: null, reason: 'process table unreadable', id: 'build', log: (l) => lines.push(l), hold: async () => { throw new Error('must not be asked'); } });
  assert.equal(ok, false);
  assert.equal(ran, 0);
  assert.match(lines.join('\n'), /not run/);
  let calls = 0;
  assert.equal(processTable({ run: () => { calls += 1; throw new Error('CIM timeout'); }, attempts: 3 }), null);
  assert.equal(calls, 3);
  calls = 0;
  const table = processTable({ run: () => { calls += 1; if (calls < 2) throw new Error('busy'); return JSON.stringify([{ ProcessId: 5, ParentProcessId: 1, CommandLine: 'x' }]); }, attempts: 3, platform: 'win32' });
  assert.deepEqual(table, [{ pid: 5, ppid: 1, cmd: 'x' }]);
});

test('CI-LOCAL-NEHEZ-HELY: a ci-local started inside nehez.sh (ancestor process, either MSYS runtime) is recognised — no second slot', () => {
  const { runsInsideNehez } = nehezMod;
  // Measured 12-05: nehez.sh writes an MSYS pid into the slot, and Git for Windows' bash and Hermes' own bash do not see each
  // other's pids — the slot-file check missed a wrapped run. The process tree is runtime-independent.
  const gitBash = '"C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe" /d/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh npm.cmd run gate:full';
  const hermesBash = 'C:\\Users\\k\\AppData\\Local\\hermes\\tools\\git\\usr\\bin\\bash.exe /d/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh node scripts/qa/ci-local.mjs';
  const wrapper = 'C:\\x\\bash.exe -c "cd /d/w && bash /d/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh git commit -m x; node scripts/qa/ci-local.mjs"';
  const tree = (cmd) => [
    { pid: 10, ppid: 9, cmd: 'node scripts/qa/ci-local.mjs --only build' },
    { pid: 9, ppid: 8, cmd: 'C:\\nodejs\\npm.cmd run gate:full' },
    { pid: 8, ppid: 7, cmd },
    { pid: 7, ppid: 1, cmd: 'explorer.exe' },
  ];
  assert.equal(runsInsideNehez({ pid: 10, procs: tree(gitBash) }), true);
  assert.equal(runsInsideNehez({ pid: 10, procs: tree(hermesBash) }), true);
  assert.equal(runsInsideNehez({ pid: 10, procs: tree(wrapper) }), false); // only mentions nehez.sh: not a slot holder
  assert.equal(runsInsideNehez({ pid: 10, procs: tree('C:\\x\\bash.exe /d/lanc/x-chain.sh') }), false);
  assert.equal(runsInsideNehez({ pid: 10, procs: [] }), null); // #858 (T17): own process missing → unknown, not "no"
  assert.equal(runsInsideNehez({ pid: 10, procs: null }), null); // unreadable process table → unknown
  // #858 (T15): a quoted nehez.sh path with spaces
  const spaced = '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" "C:/My Tools/websuli-lanc/nehez.sh" node scripts/qa/ci-local.mjs';
  assert.equal(runsInsideNehez({ pid: 10, procs: tree(spaced) }), true);
  assert.equal(runsInsideNehez({ pid: 10, procs: tree('C:\\x\\bash.exe "C:/My Tools/other.sh" nehez.sh') }), false);
  assert.equal(runsInsideNehez({ pid: 3, procs: [{ pid: 3, ppid: 4, cmd: 'a' }, { pid: 4, ppid: 3, cmd: 'b' }] }), false); // pid cycle ends
});

const realNehezSh = process.env.NEHEZ_SH || 'D:/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh';
test('CI-LOCAL-NEHEZ-HELY: real nehez.sh (temp NEHEZ_LOCK) — a heavy job waits for an E2E exclusive hold; two heavy jobs share the 2 slots', { skip: !existsSync(realNehezSh) && 'nehez.sh not on this host', timeout: 120_000 }, async () => {
  const { withNehezSlot, NEHEZ_HELD_ENV } = nehezMod;
  const { holdNehez, nehezFlag } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'cinh-real-'));
  const env = { ...process.env, NEHEZ_LOCK: join(dir, 'nehez.lock'), NEHEZ_SLOTS: '2', NEHEZ_KIZAR: '0' };
  delete env[NEHEZ_HELD_ENV];
  const opts = (id) => ({ env, log: () => {}, nehezSh: realNehezSh, flagDir: dir, take: true, id });
  try {
    // 1) an E2E holds every slot → the unit job does not start until it is released
    const releaseE2e = await holdNehez({ env, log: () => {}, nehezSh: realNehezSh, flag: nehezFlag('e2e', dir) });
    let started = 0;
    let jobEnv;
    let finishJob;
    const jobOpen = new Promise((r) => { finishJob = r; });
    const job = withNehezSlot(async (e) => { started = Date.now(); jobEnv = e; await jobOpen; return true; }, opts('unit-tests'));
    await pauseMs(3000);
    assert.equal(started, 0, 'the unit job started while the E2E held the exclusive lock');
    const releasedAt = Date.now();
    releaseE2e();
    await waitUntil(() => started > 0);
    assert.ok(started >= releasedAt);
    assert.ok(readFileSync(jobEnv[NEHEZ_HELD_ENV], 'utf8').startsWith('held'), 'the job steps inherit the LIVE slot flag (WEBSULI_NEHEZ_HELD)');
    // #858 (T24): the slot stays held for the whole job — a new E2E exclusive hold waits until the job has finished
    let e2eAt = 0;
    const e2e2 = holdNehez({ env, log: () => {}, nehezSh: realNehezSh, flag: nehezFlag('e2e2', dir) }).then((rel) => { e2eAt = Date.now(); return rel; });
    await pauseMs(3000);
    assert.equal(e2eAt, 0, 'an E2E got the exclusive lock while the heavy job was still running');
    const jobDoneAt = Date.now();
    finishJob();
    assert.equal(await job, true);
    const releaseE2e2 = await e2e2;
    assert.ok(e2eAt >= jobDoneAt, 'the exclusive hold came only after the job released its slot');
    releaseE2e2();
    // 2) two heavy jobs (normal slots, not exclusive) run side by side
    await waitUntil(() => !existsSync(join(dir, 'nehez.lock')) && !existsSync(join(dir, 'nehez.lock.2')));
    let inside = 0;
    let peak = 0;
    const heavy = (id) => withNehezSlot(async () => { inside += 1; peak = Math.max(peak, inside); await pauseMs(2500); inside -= 1; return true; }, opts(id));
    assert.deepEqual(await Promise.all([heavy('typecheck'), heavy('build')]), [true, true]);
    assert.equal(peak, 2, 'two heavy ci-local jobs must be able to run together (normal nehez.sh slots)');
  } finally { await pauseMs(300); rmSync(dir, { recursive: true, force: true }); }
});

test('CI-LOCAL-NEHEZ-HELY: no slot is asked when the policy says inherited; a refused slot fails the job (no unguarded run)', async () => {
  const { withNehezSlot } = nehezMod;
  let held = 0;
  const ok = await withNehezSlot(async (e) => { held = e.WEBSULI_NEHEZ_HELD ? 1 : 0; return true; }, { env: {}, take: false, id: 'unit-tests', log: () => {}, hold: async () => { throw new Error('must not be asked'); } });
  assert.equal(ok, true);
  assert.equal(held, 0);
  const lines = [];
  const bad = await withNehezSlot(async () => true, { env: {}, take: true, id: 'build', log: (l) => lines.push(l), hold: async () => { throw new Error('nehez.sh holder exited (1)'); } });
  assert.equal(bad, false);
  assert.match(lines.join('\n'), /nehez/);
});

test('E2E-PR-ERINTETT: --e2e-erintett runs gate:e2e --erintett; the default stays the full suite (merge-one G4.3)', () => {
  const dflt = buildPlan({ mode: 'full' }).find((j) => j.id === 'e2e');
  assert.ok(!dflt.steps.some((s) => s.args.includes('--erintett')));
  const pr = buildPlan({ mode: 'full', e2eErintett: true }).find((j) => j.id === 'e2e');
  assert.ok(pr.steps.some((s) => s.args.includes('scripts/qa/gate-e2e.mjs') && s.args.includes('--erintett')));
});
