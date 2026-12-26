// E2E-REPO-ZAR (docs/specs/2026-12-03-e2e-repo-zar.md): per-repo E2E lock + resource budget (E2E spec 1.2.0 S6).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// E2E-PARHUZAMOS (12-14): the single-slot tests below keep E2E_REPO_SLOTS=1; the slot test passes `slots` explicitly.
process.env.E2E_REPO_SLOTS = '1';
const { acquireRepoLock, budgetWorkers, liveLocks, lockPath, lockState, repoSlug, STALE_MS } = await import('./repo-lock.mjs');

const dir = () => mkdtempSync(join(tmpdir(), 'repo-lock-test-'));
const GB = 1024 ** 3;

test('S6.1/S6.2: two different repo slugs are acquired at the same time; the same slug is not', async () => {
  const d = dir();
  const a = await acquireRepoLock({ slug: 'alpha', dir: d, waitMs: 0 });
  const b = await acquireRepoLock({ slug: 'beta', dir: d, waitMs: 0 });
  assert.ok(existsSync(lockPath('alpha', d)) && existsSync(lockPath('beta', d)));
  await assert.rejects(acquireRepoLock({ slug: 'alpha', dir: d, waitMs: 0, pollMs: 10, log: () => {} }), /lock/);
  a(); b();
  assert.ok(!existsSync(lockPath('alpha', d)) && !existsSync(lockPath('beta', d)));
  const again = await acquireRepoLock({ slug: 'alpha', dir: d, waitMs: 0 });
  again();
});

test('S6.2: lock name e2e-<slug>.lock in the given dir; content carries repo, worktree, agent, pid, started_utc, kind', async () => {
  const d = dir();
  assert.equal(lockPath('websuli', d), join(d, 'e2e-websuli.lock'));
  const rel = await acquireRepoLock({ slug: 'websuli', dir: d, kind: 'heavy', worktree: 'W', agent: 'A' });
  const c = JSON.parse(readFileSync(lockPath('websuli', d), 'utf8'));
  for (const k of ['repo', 'worktree', 'agent', 'pid', 'started_utc', 'heartbeat_utc', 'kind']) assert.ok(k in c, k);
  assert.equal(c.pid, process.pid); assert.equal(c.kind, 'heavy');
  rel();
});

test('S6.3: stale = dead pid or last heartbeat > 45 min; a long live run with a fresh heartbeat stays held', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const at = (min) => new Date(now - min * 60e3).toISOString();
  const c = (start, hb) => JSON.stringify({ pid: 1, started_utc: at(start), heartbeat_utc: hb == null ? undefined : at(hb) });
  assert.equal(STALE_MS, 45 * 60e3);
  assert.equal(lockState('', now), 'free');
  assert.equal(lockState(c(95, 1), now, () => true), 'held', '95 min run, heartbeat 1 min ago');
  assert.equal(lockState(c(95, 50), now, () => true), 'stale');
  assert.equal(lockState(c(50), now, () => true), 'stale', 'no heartbeat → started_utc');
  assert.equal(lockState(c(5, 1), now, () => false), 'stale');
  assert.equal(lockState('{broken', now, () => true), 'stale');
});

test('S6.2: the slug is the lowercase name of the common git dir parent (worktrees share it)', () => {
  const d = dir();
  const repo = join(d, 'MyRepo');
  mkdirSync(repo);
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
  g('init', '-q'); writeFileSync(join(repo, 'a.txt'), 'a\n'); g('add', '.');
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a');
  g('worktree', 'add', '-q', '--detach', join(d, 'wt'));
  assert.equal(repoSlug(repo), 'myrepo');
  assert.equal(repoSlug(join(d, 'wt')), 'myrepo');
});

test('S6.7: workers = max(1, floor(0.5 × cores / active)), cap 6; low RAM / busy CPU → 1 + RESOURCE_LIMITED', () => {
  const ok = { freeMem: 40 * GB, cpuBusy: 0.2 };
  assert.deepEqual(budgetWorkers({ cores: 16, active: 1, ...ok }), { workers: 6, limited: null });
  assert.equal(budgetWorkers({ cores: 16, active: 3, ...ok }).workers, 2);
  assert.equal(budgetWorkers({ cores: 8, active: 1, ...ok }).workers, 4);
  assert.equal(budgetWorkers({ cores: 2, active: 1, ...ok }).workers, 1);
  assert.equal(budgetWorkers({ cores: 32, active: 0, ...ok }).workers, 6, 'active < 1 counts as 1');
  const ram = budgetWorkers({ cores: 16, active: 1, freeMem: 15 * GB, cpuBusy: 0.2 });
  assert.equal(ram.workers, 1); assert.match(ram.limited, /RESOURCE_LIMITED/);
  const cpu = budgetWorkers({ cores: 16, active: 1, freeMem: 40 * GB, cpuBusy: 0.8 });
  assert.equal(cpu.workers, 1); assert.match(cpu.limited, /RESOURCE_LIMITED/);
});

test('S6.7: active runs = live e2e-*.lock files (stale ones ignored)', async () => {
  const d = dir();
  const rel = await acquireRepoLock({ slug: 'one', dir: d });
  writeFileSync(join(d, 'e2e-dead.lock'), JSON.stringify({ pid: 999999, started_utc: new Date().toISOString() }));
  writeFileSync(join(d, 'other.lock'), 'x');
  assert.equal(liveLocks(d, { isAlive: (p) => p === process.pid }).length, 1);
  rel();
});

// E2E-REPO-ZAR kiegészítés (owner #320, #321, 2026-12-04): the `test:e2e` path (source/scripts/run-e2e-tests.ts) takes the SAME
// repo lock unless its parent (gate:e2e / repo-lock run) already holds it and says so via GATE_E2E_LOCK_HELD=<holder pid>.
const lockMod = await import('./repo-lock.mjs');
const root = join(import.meta.dirname, '..', '..');

test('TEST-E2E-ZAR: inherit only when GATE_E2E_LOCK_HELD names the live holder of the lock file', () => {
  const now = Date.parse('2026-12-04T07:00:00Z');
  const iso = (min) => new Date(now - min * 60e3).toISOString();
  const held = JSON.stringify({ pid: 4242, started_utc: iso(90), heartbeat_utc: iso(1) });
  const alive = () => true;
  const inh = (env, content = held, isAlive = alive) => lockMod.lockInheritance({ env, content, now, isAlive }).inherit;
  assert.equal(inh({ GATE_E2E_LOCK_HELD: '4242' }), true, 'parent holds it → inherit');
  assert.equal(inh({}), false, 'no env → acquire');
  assert.equal(inh({ GATE_E2E_LOCK_HELD: 'yes' }), false, 'not a pid → acquire');
  assert.equal(inh({ GATE_E2E_LOCK_HELD: '4243' }), false, 'another pid → acquire (wait for the real holder)');
  assert.equal(inh({ GATE_E2E_LOCK_HELD: '4242' }, ''), false, 'no lock file → acquire');
  assert.equal(inh({ GATE_E2E_LOCK_HELD: '4242' }, held, () => false), false, 'dead holder → acquire');
  assert.equal(inh({ GATE_E2E_LOCK_HELD: '4242' }, JSON.stringify({ pid: 4242, started_utc: iso(90), heartbeat_utc: iso(50) })), false,
    'stale heartbeat → acquire');
  assert.match(lockMod.lockInheritance({ env: { GATE_E2E_LOCK_HELD: '4243' }, content: held, now, isAlive: alive }).reason, /4242/);
});

test('TEST-E2E-ZAR: waiting log line — first at once, then at most every 5 minutes', () => {
  const now = 10_000_000;
  assert.equal(lockMod.WAIT_LOG_MS, 5 * 60e3);
  assert.equal(lockMod.waitLogDue(now, 0), true, 'first wait logs immediately');
  assert.equal(lockMod.waitLogDue(now, now - 299e3), false);
  assert.equal(lockMod.waitLogDue(now, now - 300e3), true);
});

test('TEST-E2E-ZAR: a short wait logs exactly one waiting line (with the waited minutes)', async () => {
  const d = dir();
  const holder = await acquireRepoLock({ slug: 'eps', dir: d });
  const lines = [];
  await assert.rejects(acquireRepoLock({ slug: 'eps', dir: d, waitMs: 80, pollMs: 5, log: (l) => lines.push(l) }), /lock/);
  holder();
  assert.equal(lines.filter((l) => /waiting/.test(l)).length, 1, lines.join('\n'));
  assert.match(lines[0], /waiting .* \(0 min\)/);
});

test('TEST-E2E-ZAR: acquireOrInheritRepoLock — inherits under the holder (no-op release), otherwise waits / acquires', async () => {
  const d = dir();
  const lines = [];
  const log = (l) => lines.push(l);
  const outer = await acquireRepoLock({ slug: 'gamma', dir: d });
  const rel = await lockMod.acquireOrInheritRepoLock({ slug: 'gamma', dir: d, env: { GATE_E2E_LOCK_HELD: String(process.pid) }, waitMs: 0, log });
  rel();
  assert.ok(existsSync(lockPath('gamma', d)), 'inherited release must not remove the parent lock');
  assert.ok(lines.some((l) => /inherit/.test(l)), lines.join('\n'));
  await assert.rejects(lockMod.acquireOrInheritRepoLock({ slug: 'gamma', dir: d, env: {}, waitMs: 0, pollMs: 5, log }), /lock/);
  await assert.rejects(lockMod.acquireOrInheritRepoLock({ slug: 'gamma', dir: d, env: { GATE_E2E_LOCK_HELD: '1' }, waitMs: 0, pollMs: 5, log }), /lock/);
  outer();
  const own = await lockMod.acquireOrInheritRepoLock({ slug: 'gamma', dir: d, env: {}, waitMs: 0, log });
  assert.equal(JSON.parse(readFileSync(lockPath('gamma', d), 'utf8')).pid, process.pid);
  own();
  assert.ok(!existsSync(lockPath('gamma', d)));
});

test('TEST-E2E-ZAR: a child process inherits only with GATE_E2E_LOCK_HELD=<holder pid> (real pids)', async () => {
  const d = dir();
  const outer = await acquireRepoLock({ slug: 'delta', dir: d });
  const mod = new URL('./repo-lock.mjs', import.meta.url).href;
  const code = `const m = await import(${JSON.stringify(mod)}); const r = await m.acquireOrInheritRepoLock({ slug: 'delta', dir: ${JSON.stringify(d)}, waitMs: 0, pollMs: 5, log: () => {} }); r(); console.log('got');`;
  const runChild = (env) => {
    try { return execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch { return 'refused'; }
  };
  const base = { ...process.env };
  delete base.GATE_E2E_LOCK_HELD;
  assert.equal(runChild({ ...base, GATE_E2E_LOCK_HELD: String(process.pid) }), 'got');
  assert.equal(runChild(base), 'refused');
  assert.ok(existsSync(lockPath('delta', d)), 'the child never removes the parent lock');
  outer();
});

test('TEST-E2E-ZAR: wiring — run-e2e-tests.ts locks before the container and releases; holders hand GATE_E2E_LOCK_HELD down', () => {
  const harness = readFileSync(join(root, 'source', 'scripts', 'run-e2e-tests.ts'), 'utf8');
  const lockAt = harness.indexOf('acquireHarnessLocks('); // #858: scripts/qa/e2e-harness-lock.mjs (inherit or nehez + repo lock)
  assert.ok(lockAt > 0, 'run-e2e-tests.ts must take the repo lock');
  assert.ok(lockAt < harness.indexOf('"run", "--rm"'), 'lock before the disposable database starts');
  assert.ok((harness.match(/releaseLock\(\)/g) || []).length >= 2, 'released in finally and on SIGINT/SIGTERM');
  // #858 (T19): the ACTUAL hand-down — the gate sets it on the env its harness children get, not just a mention of the name
  const gateSrc = readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8');
  assert.match(gateSrc, /if \(!locks\.release\.inherited\) env\.GATE_E2E_LOCK_HELD = String\(process\.pid\);/);
  const harnessCalls = [...gateSrc.matchAll(/runChild\(\[\.\.\.harness/g)].length;
  assert.ok(harnessCalls >= 3, 'every harness child path is checked');
  assert.equal([...gateSrc.matchAll(/runChild\(\[\.\.\.harness[^\]]*\],\s*(?:env|\{ \.\.\.env, [^}]*\}),/g)].length, harnessCalls, 'a harness child without the handed-down env');
  assert.match(readFileSync(join(root, 'scripts', 'qa', 'repo-lock.mjs'), 'utf8'), /GATE_E2E_LOCK_HELD: String\(process\.pid\)/);
});

// ---- #858 review threads (E2E-REPO-ZAR, docs/specs/2026-12-03-e2e-repo-zar.md "Kiegészítés 2026-12-06") ----
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 20_000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('waitFor timed out'); await pause(20); }
}
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

test('#858 S6.3: a stale takeover never removes a replacement lock written after the stale read (atomic takeover)', async () => {
  const d = dir();
  const file = lockPath('race', d);
  const deadPid = 9_999_999;
  const old = new Date(Date.now() - 60e3).toISOString();
  writeFileSync(file, JSON.stringify({ pid: deadPid, started_utc: old, heartbeat_utc: old, kind: 'e2e' }));
  const now = new Date().toISOString();
  const fresh = JSON.stringify({ pid: process.pid, started_utc: now, heartbeat_utc: now, kind: 'e2e' });
  let raced = false;
  // Another contender removes the stale lock and writes its own right after OUR stale read (while we judge it).
  const isAlive = (pid) => {
    if (pid === deadPid) { if (!raced) { raced = true; writeFileSync(file, fresh); } return false; }
    return lockMod.pidAlive(pid);
  };
  await assert.rejects(acquireRepoLock({ slug: 'race', dir: d, waitMs: 0, pollMs: 5, isAlive, log: () => {} }), /held too long/);
  assert.equal(raced, true);
  assert.equal(readFileSync(file, 'utf8'), fresh, 'the replacement lock must survive the takeover');
});

test('#858: the heartbeat replaces the lock atomically (new file + rename, never truncated in place); nothing left behind', async () => {
  const d = dir();
  const file = lockPath('beat', d);
  const rel = await acquireRepoLock({ slug: 'beat', dir: d, heartbeatMs: 20 });
  const ino0 = statSync(file).ino;
  const hb0 = readJson(file).heartbeat_utc;
  await pause(200);
  const c = readJson(file);
  assert.ok(c && c.heartbeat_utc > hb0, 'heartbeat refreshed');
  assert.notEqual(statSync(file).ino, ino0, 'refreshed by replacing the file, not by rewriting it in place');
  rel();
  assert.equal(existsSync(file), false);
  assert.deepEqual(readdirSync(d), [], 'no temp / guard file left');
});

test('#858: an EMPTY lock file (writer crashed between create and write) is an orphan after 30 s; a fresh empty one is not', async () => {
  const d = dir();
  const file = lockPath('empty', d);
  writeFileSync(file, '');
  const old = new Date(Date.now() - 60e3);
  utimesSync(file, old, old);
  const rel = await acquireRepoLock({ slug: 'empty', dir: d, waitMs: 0, log: () => {} });
  assert.equal(readJson(file).pid, process.pid);
  rel();
  writeFileSync(file, '');
  await assert.rejects(acquireRepoLock({ slug: 'empty', dir: d, waitMs: 0, pollMs: 5, log: () => {} }), /held too long/);
});

test('#858: wait settings — only a finite positive number counts; NaN / 0 / negative fall back; the default covers a 3 h E2E', () => {
  const { waitMinutes, DEFAULT_WAIT_MIN } = lockMod;
  assert.ok(DEFAULT_WAIT_MIN >= 180, `default ${DEFAULT_WAIT_MIN} min < the documented 3 h full E2E`);
  for (const bad of ['abc', '0', '-5', 'Infinity', '']) assert.equal(waitMinutes({ A: bad }, ['A']), DEFAULT_WAIT_MIN, bad);
  assert.equal(waitMinutes({ A: '15' }, ['A']), 15);
  assert.equal(waitMinutes({ A: 'x', B: '7' }, ['A', 'B']), 7);
  assert.equal(waitMinutes({}, ['A'], 600), 600);
  // every waiter goes through it: a raw Number(env…) turns 'abc' into a NaN wait that never expires (repo lock: busy loop)
  for (const f of ['repo-lock.mjs', 'gate-e2e.mjs', 'ci-local.mjs']) {
    assert.doesNotMatch(readFileSync(join(root, 'scripts', 'qa', f), 'utf8'), /Number\((?:process\.)?env\.(?:GATE_E2E_LOCK_WAIT_MIN|CI_LOCAL_NEHEZ_WAIT_MIN)/, f);
  }
});

test('#858: repo-lock run records the child pid — killing only the wrapper (no tree kill) keeps the lock held while the child lives', { timeout: 60_000 }, async () => {
  const d = dir();
  const slug = repoSlug(root);
  const pidFile = join(d, 'child.pid');
  const env = { ...process.env, TEMP: d, TMP: d, TMPDIR: d };
  delete env.GATE_E2E_LOCK_HELD;
  const script = `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 30000);`;
  const wrapper = spawn(process.execPath, [join(root, 'scripts', 'qa', 'repo-lock.mjs'), 'run', '--kind', 'heavy', '--', process.execPath, '-e', script],
    { cwd: root, env, stdio: 'ignore', windowsHide: true });
  let child = 0;
  try {
    await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').length > 0);
    child = Number(readFileSync(pidFile, 'utf8'));
    await pause(300);
    const gone = new Promise((r) => wrapper.once('exit', r));
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(wrapper.pid), '/F'], { stdio: 'ignore' });
    else process.kill(wrapper.pid, 'SIGKILL');
    await gone;
    await pause(300);
    // Invariant: the lock is held exactly while the wrapped command lives. POSIX: the (own process group) child survives a
    // SIGKILL of the wrapper → its child_pid keeps the lock. Windows: libuv puts non-detached children in a kill-on-close job
    // object, so the child dies with the wrapper → the lock is stale and free.
    if (lockMod.pidAlive(child)) {
      await assert.rejects(acquireRepoLock({ slug, dir: d, waitMs: 0, pollMs: 5, log: () => {} }), /held too long/,
        'the lock must stay held while the wrapped command still runs');
    } else {
      assert.equal(process.platform, 'win32', 'only the Windows job object may end the child together with the wrapper');
    }
  } finally {
    if (child) { try { process.kill(child, 'SIGKILL'); } catch { /* gone */ } }
    try { process.kill(wrapper.pid, 'SIGKILL'); } catch { /* gone */ }
  }
  await waitFor(() => !lockMod.pidAlive(child));
  const rel = await acquireRepoLock({ slug, dir: d, waitMs: 0, log: () => {} }); // wrapper + child dead → stale → ours
  rel();
});

test('#858: removeStaleLock removes only the exact content judged stale, and only while it is still stale', () => {
  const d = dir();
  const file = lockPath('exact', d);
  const old = new Date(Date.now() - 60e3).toISOString();
  const body = (pid) => JSON.stringify({ pid, started_utc: old, heartbeat_utc: old, kind: 'e2e' });
  const dead = () => false;
  writeFileSync(file, body(11));
  assert.equal(lockMod.removeStaleLock(file, body(11), { isAlive: dead }), 'removed');
  assert.equal(existsSync(file), false);
  writeFileSync(file, body(12)); // replaced since our read — even a stale-looking replacement is not ours to remove
  assert.equal(lockMod.removeStaleLock(file, body(11), { isAlive: dead }), 'changed');
  assert.equal(readFileSync(file, 'utf8'), body(12));
  assert.equal(lockMod.removeStaleLock(file, body(12), { isAlive: (p) => p === 12 }), 'changed', 'alive again (pid reuse / refreshed) → kept');
  assert.equal(existsSync(file), true);
  writeFileSync(`${file}.guard`, ''); // another contender is checking it right now
  assert.equal(lockMod.removeStaleLock(file, body(12), { isAlive: dead }), 'busy');
  assert.equal(existsSync(file), true);
  rmSync(`${file}.guard`);
});

test('#858: a lock whose holder died but whose recorded child (child_pid) still runs is held, not stale', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const hb = new Date(now - 60e3).toISOString();
  const c = (extra) => JSON.stringify({ pid: 10, started_utc: hb, heartbeat_utc: hb, ...extra });
  const alive = (p) => p === 20;
  assert.equal(lockState(c({ child_pid: 20 }), now, alive), 'held');
  assert.equal(lockState(c({ child_pid: 30 }), now, alive), 'stale');
  assert.equal(lockState(c({}), now, alive), 'stale');
  const old = new Date(now - 50 * 60e3).toISOString(); // no heartbeat for 50 min: stale even with a live child (pid reuse bound)
  assert.equal(lockState(JSON.stringify({ pid: 10, child_pid: 20, started_utc: old, heartbeat_utc: old }), now, alive), 'stale');
});

test('#858: runUnderLock — on SIGTERM / SIGINT the locked command tree is stopped and has exited BEFORE the lock is released', { timeout: 60_000 }, async () => {
  const { runUnderLock } = lockMod;
  const d = dir();
  const pidFile = join(d, 'tree.pid');
  for (const sig of ['SIGTERM', 'SIGINT']) {
    rmSync(pidFile, { force: true });
    const signals = new EventEmitter();
    let atRelease = null;
    let releases = 0;
    let childPid = 0;
    const script = `const { spawn } = require('child_process'); const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' }); require('fs').writeFileSync(${JSON.stringify(pidFile)}, process.pid + ' ' + g.pid); setTimeout(() => {}, 30000);`;
    const acquire = async () => Object.assign(() => {
      releases += 1;
      if (atRelease) return; // the FIRST release is the one that counts
      const [c, g] = readFileSync(pidFile, 'utf8').split(' ').map(Number);
      atRelease = { child: lockMod.pidAlive(c), grandchild: g };
    }, { inherited: false, setChild: (pid) => { childPid = pid; } });
    const run = runUnderLock({ cmd: process.execPath, args: ['-e', script], acquire, signals, log: () => {}, stdio: 'ignore' });
    await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').includes(' '));
    signals.emit(sig, sig);
    assert.equal(await run, 130, sig);
    assert.ok(childPid > 0, 'the child pid is recorded in the lock');
    assert.equal(atRelease?.child, false, `${sig}: the child must have exited before the release`);
    assert.equal(releases, 1, 'released exactly once');
    await waitFor(() => !lockMod.pidAlive(atRelease.grandchild), 5000); // tree kill, not just the direct child
    assert.equal(signals.listenerCount(sig), 0, 'signal handlers removed after the run');
  }
});

test('#858 S6.7: the worker budget counts live E2E locks only — a heavy (learning-db) lock is not an E2E run', async () => {
  const d = dir();
  const now = new Date().toISOString();
  for (const [slug, kind] of [['a', 'e2e'], ['b', 'test-e2e'], ['c', 'heavy']]) {
    writeFileSync(lockPath(slug, d), JSON.stringify({ pid: process.pid, started_utc: now, heartbeat_utc: now, kind }));
  }
  assert.equal(liveLocks(d).length, 3); // `status`: every live lock
  assert.deepEqual(liveLocks(d, { e2eOnly: true }).sort(), ['e2e-a.lock', 'e2e-b.lock']);
  assert.equal((await lockMod.currentBudget({ dir: d })).active, 2);
});

test('#858: lock-wait / stale-removal log lines and the timeout error name the holder without its worktree path', async () => {
  const d = dir();
  const lines = [];
  const log = (l) => lines.push(l);
  const old = new Date(Date.now() - 60e3).toISOString();
  writeFileSync(lockPath('priv', d), JSON.stringify({ pid: 9_999_999, worktree: 'C:/Users/someone/w', started_utc: old, heartbeat_utc: old, kind: 'e2e' }));
  const rel = await acquireRepoLock({ slug: 'priv', dir: d, worktree: 'C:/Users/someone/w', log });
  let err;
  try { await acquireRepoLock({ slug: 'priv', dir: d, waitMs: 60, pollMs: 10, log }); } catch (e) { err = e; }
  rel();
  assert.ok(err, 'the second acquire must time out');
  assert.ok(lines.some((l) => /stale/.test(l)) && lines.some((l) => /waiting/.test(l) && l.includes(String(process.pid))), lines.join('\n'));
  for (const l of [...lines, err.message]) assert.doesNotMatch(l, /someone/, l);
});

test('#858: the lock records whether its holder also holds the exclusive nehez.sh lock; inheritance reports it', async () => {
  const d = dir();
  const env = { GATE_E2E_LOCK_HELD: String(process.pid) };
  const rel = await acquireRepoLock({ slug: 'nz', dir: d, nehez: true });
  const c1 = readFileSync(lockPath('nz', d), 'utf8');
  assert.equal(JSON.parse(c1).nehez, true);
  assert.deepEqual([lockMod.lockInheritance({ env, content: c1 }).inherit, lockMod.lockInheritance({ env, content: c1 }).nehez], [true, true]);
  rel();
  const rel2 = await acquireRepoLock({ slug: 'nz', dir: d }); // repo-lock run: the repo lock only
  const c2 = readFileSync(lockPath('nz', d), 'utf8');
  assert.deepEqual([lockMod.lockInheritance({ env, content: c2 }).inherit, lockMod.lockInheritance({ env, content: c2 }).nehez], [true, false]);
  assert.equal(lockMod.lockInheritance({ env: {}, content: c1 }).nehez, false);
  rel2();
});

test('IDOKERET-LOGRASOR S3: runUnderLock writes the [run-start] mark after the lock is held (the wait is not run time)', async () => {
  const { runUnderLock } = lockMod;
  const { RUN_START_MARK, RUN_WAIT_MARK } = await import('./hang-guard.mjs');
  const events = [];
  const acquire = async () => { events.push('acquired'); return Object.assign(() => {}, { inherited: false, setChild: () => {} }); };
  const code = await runUnderLock({ cmd: process.execPath, args: ['-e', ''], acquire, signals: new EventEmitter(), log: (l) => events.push(l), stdio: 'ignore' });
  assert.equal(code, 0);
  const i = events.findIndex((l) => typeof l === 'string' && l.includes(RUN_START_MARK));
  assert.ok(i > events.indexOf('acquired'), `mark after the lock: ${JSON.stringify(events)}`);
  const w = events.findIndex((l) => typeof l === 'string' && l.includes(RUN_WAIT_MARK));
  assert.ok(w >= 0 && w < events.indexOf('acquired'), `wait mark before the lock wait: ${JSON.stringify(events)}`);
});

test('E2E-PARHUZAMOS (owner 12-14 #399): 3 repo-lock slots — three runs at once, the 4th waits, a freed slot is reused, inheritance from any slot', async () => {
  const lockMod2 = await import('./repo-lock.mjs');
  const d = dir();
  const quiet = () => {};
  const a = await acquireRepoLock({ slug: 'par', dir: d, waitMs: 0, slots: 3, log: quiet });
  const b = await acquireRepoLock({ slug: 'par', dir: d, waitMs: 0, slots: 3, log: quiet });
  const c = await acquireRepoLock({ slug: 'par', dir: d, waitMs: 0, slots: 3, log: quiet });
  assert.deepEqual([a.file, b.file, c.file], [lockPath('par', d), lockPath('par', d, 2), lockPath('par', d, 3)]);
  assert.equal(lockPath('par', d, 2), join(d, 'e2e-par.s2.lock'));
  assert.equal(liveLocks(d, { e2eOnly: true }).length, 3, 'the worker budget counts every slot');
  await assert.rejects(acquireRepoLock({ slug: 'par', dir: d, waitMs: 0, pollMs: 5, slots: 3, log: quiet }), /lock/);
  b();
  const b2 = await acquireRepoLock({ slug: 'par', dir: d, waitMs: 0, slots: 3, log: quiet });
  assert.equal(b2.file, lockPath('par', d, 2));
  a();
  const inh = await lockMod2.acquireOrInheritRepoLock({ slug: 'par', dir: d, env: { GATE_E2E_LOCK_HELD: String(process.pid) }, waitMs: 0, slots: 3, log: quiet });
  assert.equal(inh.inherited, true, 'a holder of slot 2 / 3 is inherited too');
  assert.equal(lockMod2.lockContentFor({ slug: 'par', dir: d, env: { GATE_E2E_LOCK_HELD: String(process.pid) }, slots: 3 }) !== '', true);
  b2(); c();
  assert.equal(lockMod2.repoSlots({}), 3);
  assert.equal(lockMod2.repoSlots({ E2E_REPO_SLOTS: '1' }), 1);
  assert.equal(lockMod2.repoSlots({ E2E_REPO_SLOTS: 'x' }), 3);
  assert.equal(lockMod2.repoSlots({ E2E_REPO_SLOTS: '99' }), 3);
});
