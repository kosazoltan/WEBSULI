// E2E-REPO-ZAR (docs/specs/2026-12-03-e2e-repo-zar.md): per-repo E2E lock + resource budget (E2E spec 1.2.0 S6).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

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
  const lockAt = harness.indexOf('acquireOrInheritRepoLock(');
  assert.ok(lockAt > 0, 'run-e2e-tests.ts must take the repo lock');
  assert.ok(lockAt < harness.indexOf('"run", "--rm"'), 'lock before the disposable database starts');
  assert.ok((harness.match(/releaseLock\(\)/g) || []).length >= 2, 'released in finally and on SIGINT/SIGTERM');
  assert.match(readFileSync(join(root, 'scripts', 'qa', 'gate-e2e.mjs'), 'utf8'), /GATE_E2E_LOCK_HELD/);
  assert.match(readFileSync(join(root, 'scripts', 'qa', 'repo-lock.mjs'), 'utf8'), /GATE_E2E_LOCK_HELD: String\(process\.pid\)/);
});
