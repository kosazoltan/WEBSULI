// Local CI chain guard (docs/specs/2026-12-02-ci-local.md).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
  assert.deepEqual(ids, ['audit', 'build', 'e2e', 'e2e-kiegeszito', 'g1-full-tree', 'hygiene', 'learning-db', 'lint', 'lint-ratchet', 'native-arch', 'overrides', 'secrets', 'three-phase', 'trivy', 'typecheck', 'unit-tests']);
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
  // FULL-FAILFAST: the shorter unit-tests (median 172 s) first, learning-db (433 s) after it — still never side by side
  assert.deepEqual(by['learning-db'].after, ['unit-tests']);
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

test('CI-LOCAL-NEHEZ-HELY: typecheck / unit-tests / learning-db / build are heavy (nehez.sh slot); cheap jobs and the E2E runners are not', () => {
  const by = Object.fromEntries(buildPlan({ mode: 'full' }).map((j) => [j.id, j]));
  for (const id of ['typecheck', 'unit-tests', 'learning-db', 'build']) assert.equal(by[id].heavy, true, id);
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

test('PROC-TREE-VEZERLOKARAKTER: a raw control character in a foreign command line (PowerShell ConvertTo-Json leaves U+001A unescaped) does not make the table unreadable', () => {
  const { processTable } = nehezMod;
  // Measured 2026-12-08 00:30: another tool's `bash -c "… v2.28.197 \x1a windows-signed-release.yml …"` → JSON.parse
  // "Bad control character in string literal" → every ci-local heavy job "not run" → false MAIN-PIROS, all chains stopped.
  const raw = '[{"ProcessId":7,"ParentProcessId":1,"CommandLine":"bash -c \\"tag \u001a release\tx\\""},{"ProcessId":8,"ParentProcessId":7,"CommandLine":null}]\r\n';
  const table = processTable({ run: () => raw, attempts: 1, platform: 'win32' });
  assert.notEqual(table, null);
  assert.deepEqual(table.map((p) => p.pid), [7, 8]);
  assert.equal(table[0].cmd, 'bash -c "tag \u001a release\tx"', 'the command line keeps its exact characters (no new separators)');
  assert.equal(table[1].cmd, '');
});

test('PROC-TREE-VEZERLOKARAKTER: a control character never makes a foreign process look like a nehez.sh holder', () => {
  const { processTable, runsInsideNehez } = nehezMod;
  // with a space instead of U+001A this ancestor would read "bash nehez.sh" and match NEHEZ_PROC
  const raw = '[{"ProcessId":9,"ParentProcessId":1,"CommandLine":"bash\u001anehez.sh"},{"ProcessId":10,"ParentProcessId":9,"CommandLine":"node ci-local.mjs"}]\r\n';
  const table = processTable({ run: () => raw, attempts: 1, platform: 'win32' });
  assert.equal(table[0].cmd, 'bash\u001anehez.sh');
  assert.equal(runsInsideNehez({ pid: 10, procs: table }), false);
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

// #858 (E2E-REPO-ZAR, measured 12-06 under gate:push): the real-nehez test runs inside gate:push / ci-local / a nehez.sh slot,
// next to real E2E and heavy holders. (1) Nothing of the caller's lock settings may reach the holders (a leaked
// GATE_E2E_NO_NEHEZ=1 turned the E2E hold into a no-op); (2) every holder this test spawns is killed — whole tree — before the
// temp lock dir is removed, also when an assertion fails or the test times out: a nehez.sh still waiting for a slot of a
// deleted dir loops forever, and its pending holdNehez kept this file alive until the 1800 s gate limit.
const LEAKY_ENV = /^(?:NEHEZ_|WEBSULI_NEHEZ_|GATE_E2E_|CI_LOCAL_)/i;
function isolatedNehezEnv(dir) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !LEAKY_ENV.test(k)));
  return { ...env, NEHEZ_LOCK: join(dir, 'nehez.lock'), NEHEZ_SLOTS: '2', NEHEZ_KIZAR: '0' };
}
function killTreeNow(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch { /* already gone */ }
}
/** Tracks the holder children of one test; `stopAll()` kills every live one (whole tree) and resolves once all have exited. */
function holderTracker(spawnHolder) {
  const kids = [];
  const track = (c) => { kids.push({ c, exited: c.exitCode !== null ? Promise.resolve() : new Promise((r) => c.once('exit', r)) }); return c; };
  return {
    spawnHolder: (o) => track(spawnHolder(o)),
    track,
    exitedAll: () => Promise.all(kids.map((k) => k.exited)),
    stopAll: async () => { for (const k of kids) if (k.c.exitCode === null) killTreeNow(k.c.pid); await Promise.all(kids.map((k) => k.exited)); },
  };
}
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test('#858: the real-nehez tests isolate the holders from the caller env (lock settings stripped, temp NEHEZ_LOCK)', () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { GATE_E2E_NO_NEHEZ: '1', WEBSULI_NEHEZ_HELD: 'x', GATE_E2E_LOCK_HELD: '1', NEHEZ_STALE_S: '1', NEHEZ_LOCK: 'C:/real.lock', CI_LOCAL_NEHEZ_WAIT_MIN: '1', GATE_E2E_LOCK_WAIT_MIN: '1' });
    const env = isolatedNehezEnv('D:/t');
    for (const k of ['GATE_E2E_NO_NEHEZ', 'WEBSULI_NEHEZ_HELD', 'GATE_E2E_LOCK_HELD', 'NEHEZ_STALE_S', 'CI_LOCAL_NEHEZ_WAIT_MIN', 'GATE_E2E_LOCK_WAIT_MIN']) assert.equal(env[k], undefined, k);
    assert.equal(env.NEHEZ_LOCK, join('D:/t', 'nehez.lock'));
    assert.equal(env.PATH ?? env.Path, process.env.PATH ?? process.env.Path, 'the rest of the env is kept');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test('CI-LOCAL-NEHEZ-HELY: real nehez.sh (temp NEHEZ_LOCK) — a heavy job waits for an E2E exclusive hold; two heavy jobs share the 2 slots', { skip: !existsSync(realNehezSh) && 'nehez.sh not on this host', timeout: 120_000 }, async (t) => {
  const { withNehezSlot, NEHEZ_HELD_ENV } = nehezMod;
  const { holdNehez, nehezFlag, defaultSpawnHolder } = await import('./gate-e2e.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'cinh-real-'));
  const env = isolatedNehezEnv(dir);
  const holders = holderTracker(defaultSpawnHolder);
  const hold = (o) => holdNehez({ ...o, spawnHolder: holders.spawnHolder });
  const opts = (id) => ({ env, log: () => {}, nehezSh: realNehezSh, flagDir: dir, take: true, id, hold });
  const jobOpen = deferred();
  const onAbort = () => { jobOpen.resolve(); holders.stopAll().then(() => rmSync(dir, { recursive: true, force: true })); };
  t.signal.addEventListener('abort', onAbort, { once: true }); // test timeout: no holder outlives the test
  try {
    // 1) an E2E holds every slot → the unit job does not start until it is released
    const releaseE2e = await hold({ env, log: () => {}, nehezSh: realNehezSh, flag: nehezFlag('e2e', dir) });
    let started = 0;
    let jobEnv;
    const jobStarted = deferred();
    const job = withNehezSlot(async (e) => { started = Date.now(); jobEnv = e; jobStarted.resolve(); await jobOpen.promise; return true; }, opts('unit-tests'));
    await pauseMs(3000);
    assert.equal(started, 0, 'the unit job started while the E2E held the exclusive lock');
    const releasedAt = Date.now();
    releaseE2e();
    // The start is awaited as an event (bounded by this test's timeout), not a fixed 20 s poll: under gate:push load the chain
    // holder exit → nehez.sh poll → new holder (node start-up) measured 18.6 s with 48 busy loops, > 20 s in the failed gate.
    await Promise.race([jobStarted.promise, job.then((ok) => { throw new Error(`the unit job ended without starting (${ok})`); })]);
    assert.ok(started >= releasedAt);
    assert.ok(readFileSync(jobEnv[NEHEZ_HELD_ENV], 'utf8').startsWith('held'), 'the job steps inherit the LIVE slot flag (WEBSULI_NEHEZ_HELD)');
    // #858 (T24): the slot stays held for the whole job — a new E2E exclusive hold waits until the job has finished
    let e2eAt = 0;
    const e2e2 = hold({ env, log: () => {}, nehezSh: realNehezSh, flag: nehezFlag('e2e2', dir) }).then((rel) => { e2eAt = Date.now(); return rel; });
    await pauseMs(3000);
    assert.equal(e2eAt, 0, 'an E2E got the exclusive lock while the heavy job was still running');
    const jobDoneAt = Date.now();
    jobOpen.resolve();
    assert.equal(await job, true);
    const releaseE2e2 = await e2e2;
    assert.ok(e2eAt >= jobDoneAt, 'the exclusive hold came only after the job released its slot');
    releaseE2e2();
    // 2) two heavy jobs (normal slots, not exclusive) run side by side. Every earlier holder has exited first (event, not a
    // poll on the slot dirs); both jobs wait for each other inside their slot — two-at-once is required, not a timing chance.
    await holders.exitedAll();
    let inside = 0;
    let peak = 0;
    const both = deferred();
    const heavy = (id) => withNehezSlot(async () => { inside += 1; peak = Math.max(peak, inside); if (inside === 2) both.resolve(); await both.promise; inside -= 1; return true; }, opts(id));
    assert.deepEqual(await Promise.all([heavy('typecheck'), heavy('build')]), [true, true]);
    assert.equal(peak, 2, 'two heavy ci-local jobs must be able to run together (normal nehez.sh slots)');
  } finally {
    t.signal.removeEventListener('abort', onAbort);
    jobOpen.resolve();
    await holders.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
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

// FULL-FAILFAST (docs/specs/2026-12-09-gate-full-failfast.md; measured: 78 gate:full runs kept running 468 min of heavy legs
// after a cheap leg had already failed).
const ffJob = (log, id, needs = [], { ok = true, ms = 15, after } = {}) => ({ id, needs, after, run: async ({ signal } = {}) => {
  log.push(`+${id}`);
  await pauseMs(ms);
  log.push(`-${id}${signal?.aborted ? '!' : ''}`);
  return ok;
} });
const ffPlan = (log) => [
  ffJob(log, 'lint', [], { ok: false, ms: 5 }),
  ffJob(log, 'typecheck', [], { ms: 60 }),
  ffJob(log, 'build', ['typecheck']),
  ffJob(log, 'e2e', ['build']),
  ffJob(log, 'secrets', []),
  ffJob(log, 'lint-dep', ['lint']),
  ffJob(log, 'lint-dep2', ['lint-dep']),
];

test('FULL-FAILFAST: after the first FAIL no new leg starts — the rest is NOT RUN, dependents SKIP, the running leg finishes', async () => {
  const log = [];
  const res = await runDag(ffPlan(log), { limit: 2, failFast: true });
  assert.equal(res.lint.status, 'FAIL');
  assert.equal(res.typecheck.status, 'PASS', 'the leg already running finishes (its own cleanup runs, no orphan)');
  assert.ok(log.includes('-typecheck!'), 'the running leg is told to stop (AbortSignal) — it starts no further step');
  for (const id of ['build', 'e2e', 'secrets']) {
    assert.equal(res[id].status, 'NOT RUN', id);
    assert.match(res[id].reason, /fail-fast: lint FAIL/, id);
    assert.ok(!log.includes(`+${id}`), `${id} must not start after the first FAIL`);
    assert.equal(res[id].ms, 0);
  }
  // the existing rule is kept: a failure skips its (transitive) dependents
  assert.equal(res['lint-dep'].status, 'SKIP');
  assert.equal(res['lint-dep2'].status, 'SKIP');
  assert.match(res['lint-dep2'].reason, /needs lint-dep/);
});

test('FULL-FAILFAST: --all-legs (failFast: false) keeps the old behaviour — every independent leg runs', async () => {
  const log = [];
  const res = await runDag(ffPlan(log), { limit: 2, failFast: false });
  for (const id of ['typecheck', 'build', 'e2e', 'secrets']) assert.equal(res[id].status, 'PASS', id);
  assert.equal(res['lint-dep'].status, 'SKIP');
  assert.ok(!log.some((l) => l.endsWith('!')), 'no stop signal without fail-fast');
  const { dagOptions } = nehezMod;
  assert.deepEqual(dagOptions([]), { limit: 4, failFast: true }, 'gate:full default: fail-fast');
  assert.deepEqual(dagOptions(['--no-fix', '--all-legs']), { limit: 4, failFast: false });
  assert.deepEqual(dagOptions(['--jobs', '2']), { limit: 2, failFast: true });
});

test('FULL-FAILFAST: a leg stopped between its steps reports NOT RUN (never PASS); a NOT RUN leg\'s dependents are NOT RUN too', async () => {
  const { NOT_RUN } = nehezMod;
  assert.equal(NOT_RUN, 'NOT RUN');
  const res = await runDag([
    { id: 'bad', needs: [], run: async () => { await pauseMs(5); return false; } },
    { id: 'multi', needs: [], run: async ({ signal }) => { await pauseMs(30); return signal.aborted ? NOT_RUN : true; } },
    { id: 'after-multi', needs: ['multi'], run: async () => true },
  ], { limit: 2, failFast: true });
  assert.equal(res.multi.status, 'NOT RUN');
  assert.equal(res['after-multi'].status, 'NOT RUN');
});

test('FULL-FAILFAST: runSteps — the running step finishes, the next step is not started after the stop signal', async () => {
  const { runSteps } = nehezMod;
  const ac = new AbortController();
  const ran = [];
  const exec = async (st) => { ran.push(st.id); if (st.id === 1) ac.abort(); return 0; };
  assert.deepEqual(await runSteps([{ id: 1 }, { id: 2 }], { exec, signal: ac.signal }), { exit: 0, stopped: true });
  assert.deepEqual(ran, [1]);
  const ran2 = [];
  const exec2 = async (st) => { ran2.push(st.id); return st.id === 1 ? 3 : 0; };
  assert.deepEqual(await runSteps([{ id: 1 }, { id: 2 }], { exec: exec2 }), { exit: 3, stopped: false });
  assert.deepEqual(ran2, [1]);
  assert.deepEqual(await runSteps([{ id: 1, allowFail: true }, { id: 2 }], { exec: async (st) => (st.id === 1 ? 1 : 0) }), { exit: 0, stopped: false });
});

test('FULL-FAILFAST: the gate:full exit code — 0 PASS, 1 test FAIL, 2 environment FAIL, 75 no slot/lock (fail-closed otherwise)', () => {
  const { gateExitCode } = nehezMod;
  const J = (status, exit) => ({ status, exit });
  assert.equal(gateExitCode({ a: J('PASS', 0), b: J('PASS', 0) }), 0);
  assert.equal(gateExitCode({ a: J('FAIL', 1), b: J('NOT RUN', 1), c: J('SKIP', 1) }), 1);
  assert.equal(gateExitCode({ a: J('FAIL', 2), b: J('NOT RUN', 1), c: J('SKIP', 1) }), 2);
  assert.equal(gateExitCode({ a: J('FAIL', 75), b: J('NOT RUN', 1) }), 75);
  assert.equal(gateExitCode({ a: J('FAIL', 75), b: J('FAIL', 2) }), 2, 'environment beats a lock wait');
  assert.equal(gateExitCode({ a: J('FAIL', 2), b: J('FAIL', 1) }), 1, 'a real test failure always wins');
  assert.equal(gateExitCode({ a: J('FAIL', 130) }), 1);
  assert.equal(gateExitCode({ a: J('PASS', 0), b: J('NOT RUN', 1) }), 1, 'NOT RUN is never PASS');
  assert.equal(gateExitCode({}), 1, 'nothing ran: not green');
});

test('FULL-FAILFAST: plan order — legs without dependencies first (measured median ascending), then the dependent legs by measured median; learning-db never overlaps unit-tests / e2e', async () => {
  const plan = buildPlan({ mode: 'full' });
  const ids = plan.map((j) => j.id);
  assert.deepEqual(ids, ['hygiene', 'g1-full-tree', 'secrets', 'native-arch', 'audit', 'lint', 'lint-ratchet', 'three-phase', 'typecheck', 'trivy', 'overrides',
    'build', 'unit-tests', 'learning-db', 'e2e', 'e2e-kiegeszito']);
  // simulate the real graph: start order and the learning-db exclusivity
  const log = [];
  const span = {};
  const jobs = plan.map((j) => ({ ...j, run: async () => {
    span[j.id] = { start: log.length };
    log.push(`+${j.id}`);
    await pauseMs(j.id === 'learning-db' ? 25 : 5);
    log.push(`-${j.id}`);
    span[j.id].end = log.length;
    return true;
  } }));
  const res = await runDag(jobs, { limit: 4, failFast: true });
  assert.ok(Object.values(res).every((r) => r.status === 'PASS'));
  const free = plan.filter((j) => !j.needs.length && !(j.after || []).length).map((j) => j.id);
  const dep = plan.filter((j) => j.needs.length || (j.after || []).length).map((j) => j.id);
  const lastFreeStart = Math.max(...free.map((id) => span[id].start));
  for (const id of dep) assert.ok(span[id].start > lastFreeStart, `${id} started before a cheap leg`);
  for (const other of ['unit-tests', 'e2e']) {
    const a = span['learning-db'];
    const b = span[other];
    assert.ok(a.end <= b.start || b.end <= a.start, `learning-db overlapped ${other}`);
  }
});

test('FULL-FAILFAST: withNehezSlot — a stop during the slot wait ends it (no step runs); a wait timeout is 75, a dead holder / unknown policy is 2', async () => {
  const { withNehezSlot } = nehezMod;
  const ac = new AbortController();
  const codes = [];
  let ran = 0;
  const waiting = withNehezSlot(async () => { ran += 1; return true; }, { env: {}, take: true, id: 'build', log: () => {}, signal: ac.signal, onRefuse: (c) => codes.push(c),
    hold: ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('slot wait stopped'), { aborted: true })), { once: true })) });
  ac.abort();
  assert.equal(await waiting, false);
  assert.equal(ran, 0);
  assert.deepEqual(codes, ['aborted']);
  const refused = async (err) => {
    const c = [];
    const ok = await withNehezSlot(async () => true, { env: {}, take: true, id: 'unit-tests', log: () => {}, onRefuse: (x) => c.push(x), hold: async () => { throw err; } });
    return { ok, c };
  };
  assert.deepEqual(await refused(Object.assign(new Error('nehez.sh slot not granted in time'), { env: true, lockTimeout: true })), { ok: false, c: [75] });
  assert.deepEqual(await refused(Object.assign(new Error('nehez.sh holder exited (1)'), { env: true })), { ok: false, c: [2] });
  const c = [];
  assert.equal(await withNehezSlot(async () => true, { env: {}, take: null, reason: 'x', id: 'build', log: () => {}, onRefuse: (x) => c.push(x) }), false);
  assert.deepEqual(c, [2]);
});

test('FULL-FAILFAST: a step whose command cannot start (spawn error, e.g. gitleaks missing) is an environment FAIL (2) and never crashes the gate', async () => {
  const { runStep } = nehezMod;
  const dir = mkdtempSync(join(tmpdir(), 'cinh-spawn-'));
  const errors = [];
  const onErr = (e) => errors.push(e);
  process.on('uncaughtException', onErr);
  try {
    const { createWriteStream } = await import('node:fs');
    const log = createWriteStream(join(dir, 'job.log'));
    log.on('error', onErr);
    const code = await runStep({ cmd: 'no-such-command-failfast-xyz', args: [], cwd: 'root' }, log, process.env);
    assert.equal(code, 2);
    await new Promise((r) => log.end(r)); // the job ends its log right after the step, as main() does
    await pauseMs(300); // the child's late 'close' event must not write after the end
    assert.deepEqual(errors.map((e) => e.code ?? e.message), []);
    assert.match(readFileSync(join(dir, 'job.log'), 'utf8'), /spawn error/);
  } finally {
    process.removeListener('uncaughtException', onErr);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('IDOKERET-KOZOS: a hung leg is never a PASS, even with fail-fast and allowFail', async () => {
  const { runDag, runSteps, gateExitCode, evidence, statusArgs } = await import('./ci-local.mjs');
  const called = [];
  const jobs = [
    { id: 'hung', needs: [], run: async () => 'ENV-HANG' },
    { id: 'blocked', needs: ['hung'], run: async () => called.push('blocked') },
    { id: 'later', needs: [], run: async () => called.push('later') },
  ];
  const results = await runDag(jobs, { limit: 1, failFast: true });
  assert.equal(results.hung.status, 'ENV-HANG');
  assert.equal(results.blocked.status, 'SKIP');
  assert.equal(results.later.status, 'NOT RUN');
  assert.deepEqual(called, []);
  const ev = evidence({ cleanAfter: true, results });
  assert.equal(ev.allPass, false);
  assert.equal(statusArgs(ev), null);
  assert.equal(gateExitCode(results), 70);
  for (const [exit, expected] of [[1, 1], [2, 70], [75, 70]]) {
    assert.equal(gateExitCode({ ...results, other: { status: 'FAIL', exit } }), expected);
  }
  const r = await runSteps([{ allowFail: true }, {}], { exec: async () => { called.push(70); return 70; } });
  assert.deepEqual(r, { exit: 70, stopped: false });
  assert.deepEqual(called, [70]);
});

test('IDOKERET-KOZOS: unexpected truthy return values cannot turn a job green', async () => {
  for (const value of ['PASS', 'unknown', 70, {}]) {
    const { job } = await runDag([{ id: 'job', needs: [], run: async () => value }]);
    assert.equal(job.status, 'FAIL');
  }
});

// IDOKERET-LOGRASOR (S3, docs/specs/2026-12-07-idokeret-lograsor.md): per-job silence guard + wall budget → ENV-HANG 70.
test('S3: runStep kills a silent step tree and returns ENV-HANG 70 (not FAIL)', { timeout: 60_000 }, async () => {
  const { runStep, ENV_HANG } = await import('./ci-local.mjs');
  const { createHangGuard } = await import('./hang-guard.mjs');
  let text = '';
  const log = { write: (d) => { text += d; } };
  const guard = createHangGuard({ silenceMs: 1500, wallMs: 0 });
  const code = await runStep({ cmd: process.execPath, args: ['-e', 'console.log("start"); setTimeout(() => {}, 60000)'] }, log, process.env, { guard, pollMs: 100 });
  assert.equal(code, 70);
  assert.equal(ENV_HANG, 70);
  assert.match(text, /ENV-HANG/);
});

test('S3: a hung job is ENV-HANG in the DAG (dependents skipped); exit code FAIL 1 > ENV-HANG 70 > 0', async () => {
  const { runDag, gateExitCode: exitCode } = await import('./ci-local.mjs');
  const results = await runDag([
    { id: 'a', needs: [], run: async () => 'ENV-HANG' },
    { id: 'b', needs: ['a'], run: async () => true },
    { id: 'c', needs: [], run: async () => true },
  ]);
  assert.equal(results.a.status, 'ENV-HANG');
  assert.equal(results.b.status, 'SKIP');
  assert.equal(results.c.status, 'PASS');
  assert.equal(exitCode(results), 70);
  assert.equal(exitCode({ ...results, d: { status: 'FAIL' } }), 1);
  assert.equal(exitCode({ c: results.c }), 0);
});

test('S3: the job guard is created after the nehez slot and uses CI_LOCAL_SILENCE_MIN / CI_LOCAL_JOB_WALL_MIN (20 / 240 min)', async () => {
  const { jobGuardLimits } = await import('./ci-local.mjs');
  assert.deepEqual(jobGuardLimits({}), { silenceMs: 20 * 60e3, wallMs: 240 * 60e3 });
  assert.deepEqual(jobGuardLimits({ CI_LOCAL_SILENCE_MIN: '5', CI_LOCAL_JOB_WALL_MIN: '0' }), { silenceMs: 5 * 60e3, wallMs: 0 });
  const src = readFileSync(join(root, 'scripts', 'qa', 'ci-local.mjs'), 'utf8');
  const body = src.slice(src.indexOf('const steps = async'), src.indexOf('if (j.heavy)'));
  assert.match(body, /createHangGuard\(/, 'the guard starts inside steps (after withNehezSlot granted the slot)');
});

test('S3: e2e jobs get a 45 min silence limit (> the 30 min part hard limit: gate:e2e prints only per part)', async () => {
  const { jobGuardLimits } = await import('./ci-local.mjs');
  for (const id of ['e2e', 'e2e-kiegeszito']) assert.equal(jobGuardLimits({}, id).silenceMs, 45 * 60e3, id);
  assert.equal(jobGuardLimits({}, 'unit-tests').silenceMs, 20 * 60e3);
  assert.equal(jobGuardLimits({ CI_LOCAL_E2E_SILENCE_MIN: '50' }, 'e2e').silenceMs, 50 * 60e3);
});

test('S3: a hung e2e job leaves no stale .gate/e2e-results.json (the known-E2E filter must not judge an old report)', async () => {
  const { clearStaleE2eReport } = await import('./ci-local.mjs');
  const d = mkdtempSync(join(tmpdir(), 'ci-local-hang-'));
  try {
    mkdirSync(join(d, '.gate'), { recursive: true });
    writeFileSync(join(d, '.gate', 'e2e-results.json'), '{}');
    assert.equal(clearStaleE2eReport('unit-tests', d), false);
    assert.ok(existsSync(join(d, '.gate', 'e2e-results.json')));
    assert.equal(clearStaleE2eReport('e2e', d), true);
    assert.ok(!existsSync(join(d, '.gate', 'e2e-results.json')));
  } finally { rmSync(d, { recursive: true, force: true }); }
});
