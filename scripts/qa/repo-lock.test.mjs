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
