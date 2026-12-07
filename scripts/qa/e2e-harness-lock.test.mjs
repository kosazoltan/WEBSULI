// #858 review (E2E-REPO-ZAR, docs/specs/2026-12-03-e2e-repo-zar.md "Kiegészítés 2026-12-06"): the locks of a direct test:e2e
// run (source/scripts/run-e2e-tests.ts) — inherit under a holder, otherwise the exclusive nehez.sh lock (outer, owner rule
// E2E-UNIT-NEM-FED) + the repo lock (inner) + the S6.7 worker budget; the child tree is stopped before the lock is released.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { acquireHarnessLocks, stopTree, hasWorkersArg } = await import('./e2e-harness-lock.mjs');
const { acquireRepoLock, lockPath, pidAlive } = await import('./repo-lock.mjs');

const root = join(import.meta.dirname, '..', '..');
const dir = () => mkdtempSync(join(tmpdir(), 'harness-lock-test-'));
const sh = fileURLToPath(import.meta.url); // any existing file stands for nehez.sh
const quiet = () => {};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 20_000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('waitFor timed out'); await pause(20); }
}

test('#858 harness: under a live holder (GATE_E2E_LOCK_HELD) it inherits — no nehez ask, no second lock, arguments unchanged', async () => {
  const d = dir();
  const outer = await acquireRepoLock({ slug: 'h1', dir: d, nehez: true });
  let asked = 0;
  let budgetAsked = 0;
  const r = await acquireHarnessLocks({ argv: ['tests/a.spec.ts'], env: { GATE_E2E_LOCK_HELD: String(process.pid) }, slug: 'h1', dir: d, nehezSh: sh,
    hold: async () => { asked += 1; return () => {}; }, insideNehez: () => false, budget: async () => { budgetAsked += 1; return { workers: 3 }; }, log: quiet });
  assert.equal(r.inherited, true);
  assert.equal(asked, 0);
  assert.equal(budgetAsked, 0, 'the holder already passed its worker budget');
  assert.deepEqual(r.args, ['tests/a.spec.ts']);
  r.setChild(123);
  r.release();
  assert.ok(existsSync(lockPath('h1', d)), 'an inherited release never removes the holder lock');
  outer();
});

test('#858 harness: an own run takes the exclusive nehez lock first, then the repo lock (nehez: true), and passes the budget as --workers', async () => {
  const d = dir();
  const events = [];
  let lockGoneAtNehezRelease = null;
  const r = await acquireHarnessLocks({ argv: ['x.spec.ts'], env: {}, slug: 'h2', dir: d, nehezSh: sh, flagDir: d,
    hold: async (o) => { events.push(`nehez:${o.exclusive !== false}`); assert.equal(existsSync(lockPath('h2', d)), false, 'nehez is the OUTER lock'); return () => { lockGoneAtNehezRelease = !existsSync(lockPath('h2', d)); events.push('nehez-released'); }; },
    insideNehez: () => false, budget: async () => { events.push('budget'); return { workers: 2, limited: null }; }, log: quiet });
  const lock = JSON.parse(readFileSync(lockPath('h2', d), 'utf8'));
  assert.equal(lock.nehez, true);
  assert.equal(lock.kind, 'test-e2e');
  assert.equal(r.inherited, false);
  assert.deepEqual(events, ['nehez:true', 'budget']);
  assert.deepEqual(r.args, ['x.spec.ts', '--workers', '2']);
  r.setChild(process.pid);
  assert.equal(JSON.parse(readFileSync(lockPath('h2', d), 'utf8')).child_pid, process.pid);
  r.release();
  assert.equal(existsSync(lockPath('h2', d)), false);
  assert.equal(lockGoneAtNehezRelease, true, 'the repo lock (inner) is released before the nehez lock (outer)');
});

test('#858 harness: an explicit worker count is kept (no budget query)', async () => {
  for (const argv of [['--workers', '1'], ['--workers=4'], ['-j', '2'], ['-j3']]) {
    assert.equal(hasWorkersArg(argv), true, argv.join(' '));
    const d = dir();
    let budgetAsked = 0;
    const r = await acquireHarnessLocks({ argv, env: {}, slug: 'h3', dir: d, nehezSh: join(tmpdir(), 'no-such-nehez.sh'), insideNehez: () => false,
      budget: async () => { budgetAsked += 1; return { workers: 1 }; }, log: quiet });
    assert.deepEqual(r.args, argv);
    assert.equal(budgetAsked, 0);
    r.release();
  }
  assert.equal(hasWorkersArg(['tests/workers.spec.ts', '-g', 'x']), false);
});

test('#858 harness: wrapped in nehez.sh it asks no nehez lock (its own slot); unknown ancestry refuses to start instead of waiting on itself', async () => {
  const d = dir();
  let asked = 0;
  const hold = async () => { asked += 1; return () => {}; };
  const r = await acquireHarnessLocks({ argv: [], env: {}, slug: 'h4', dir: d, nehezSh: sh, hold, insideNehez: () => true, budget: async () => ({ workers: 1 }), log: quiet });
  assert.equal(asked, 0);
  assert.equal(JSON.parse(readFileSync(lockPath('h4', d), 'utf8')).nehez, false);
  r.release();
  await assert.rejects(acquireHarnessLocks({ argv: [], env: {}, slug: 'h4', dir: d, nehezSh: sh, hold, insideNehez: () => null, budget: async () => ({ workers: 1 }), log: quiet }),
    (e) => e.env === true && /process table/.test(e.message));
  assert.equal(asked, 0);
  assert.equal(existsSync(lockPath('h4', d)), false);
  let probed = 0; // no nehez.sh on this host / GATE_E2E_NO_NEHEZ=1 → no process-table query at all
  for (const o of [{ nehezSh: join(tmpdir(), 'no-such-nehez.sh'), env: {} }, { nehezSh: sh, env: { GATE_E2E_NO_NEHEZ: '1' } }]) {
    const x = await acquireHarnessLocks({ argv: [], slug: 'h4', dir: d, hold, insideNehez: () => { probed += 1; return true; }, budget: async () => ({ workers: 1 }), log: quiet, ...o });
    x.release();
  }
  assert.equal(probed, 0);
  assert.equal(asked, 0);
});

test('#858 harness: a repo lock that cannot be taken releases the nehez lock again', async () => {
  const d = dir();
  const other = await acquireRepoLock({ slug: 'h5', dir: d, kind: 'e2e' });
  let released = 0;
  await assert.rejects(acquireHarnessLocks({ argv: [], env: {}, slug: 'h5', dir: d, nehezSh: sh, hold: async () => () => { released += 1; }, insideNehez: () => false,
    budget: async () => ({ workers: 1 }), waitMs: 0, pollMs: 5, log: quiet }), /lock/);
  assert.equal(released, 1);
  other();
});

test('#858 harness: stopTree ends the whole child tree and resolves only after the child has exited', { timeout: 60_000 }, async () => {
  const d = dir();
  const pidFile = join(d, 'tree.pid');
  const script = `const { spawn } = require('child_process'); const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' }); require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(g.pid)); setTimeout(() => {}, 30000);`;
  const child = spawn(process.execPath, ['-e', script], { stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' });
  await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').length > 0);
  const grandchild = Number(readFileSync(pidFile, 'utf8'));
  await stopTree(child);
  assert.ok(child.exitCode !== null || child.signalCode !== null, 'resolved before the child exited');
  await waitFor(() => !pidAlive(grandchild), 5000);
  await stopTree(child); // already gone: resolves at once
  await stopTree(undefined);
});

test('#858 harness wiring: run-e2e-tests.ts — locks via the harness module, both signals stop the tree before cleanup + release, timeout waits too', () => {
  const src = readFileSync(join(root, 'source', 'scripts', 'run-e2e-tests.ts'), 'utf8');
  const lockAt = src.indexOf('acquireHarnessLocks(');
  assert.ok(lockAt > 0 && lockAt < src.indexOf('"run", "--rm"'), 'locks before the disposable database starts');
  // T25 (S9: the handler lives in e2e-signal-cleanup.ts, its order is tested as behaviour below and in e2e-mode.test.ts):
  // the harness installs it with ITS running child, its tree stop, its container cleanup and its lock release.
  assert.match(src, /import \{ installSignalCleanup \} from "\.\/e2e-signal-cleanup";/);
  assert.match(src, /installSignalCleanup\(\{ getActive: \(\) => active, stopTree, cleanup, release: releaseLock \}\);/);
  // T7: the timeout rejects only after the tree is down; every child is recorded in the lock
  assert.match(src, /stopTree\(child\)\.then\(\(\) => reject\(/);
  assert.match(src, /locks\.setChild\(child\.pid\)/);
  assert.match(src, /\.\.\.locks\.args/);
  assert.doesNotMatch(src, /"test", \.\.\.process\.argv\.slice\(2\)/);
  assert.match(src, /\} finally \{[\s\S]*cleanup\(\);\s*releaseLock\(\);\s*\}/, 'released in finally (the signals release via installSignalCleanup)');
});

test('#858 / S9 harness signals: SIGINT and SIGTERM stop the REAL child tree first, then cleanup, release, exit 130 — once', { timeout: 60_000 }, async () => {
  const { installSignalCleanup, HARNESS_SIGNALS } = await import('../../source/scripts/e2e-signal-cleanup.ts');
  assert.deepEqual([...HARNESS_SIGNALS], ['SIGINT', 'SIGTERM']);
  const { EventEmitter } = await import('node:events');
  for (const signal of HARNESS_SIGNALS) {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' });
    await waitFor(() => pidAlive(child.pid));
    const proc = new EventEmitter();
    const calls = [];
    let done;
    const exited = new Promise((resolve) => { done = resolve; });
    installSignalCleanup({
      proc, getActive: () => child, stopTree, log: quiet,
      cleanup: () => { calls.push(`cleanup:${child.exitCode !== null || child.signalCode !== null ? 'child-gone' : 'child-alive'}`); },
      release: () => { calls.push('release'); },
      exit: (code) => { calls.push(`exit:${code}`); done(); },
    });
    proc.emit(signal);
    await exited;
    assert.deepEqual(calls, ['cleanup:child-gone', 'release', 'exit:130'], signal);
    assert.equal(proc.listenerCount(signal), 0, `${signal}: one-shot handler`);
  }
});
