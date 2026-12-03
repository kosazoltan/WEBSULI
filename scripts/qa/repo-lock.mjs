#!/usr/bin/env node
// E2E-REPO-ZAR (docs/specs/2026-12-03-e2e-repo-zar.md; E2E spec 1.2.0 S6): one lock PER REPO, never per host.
//  - `<OS temp>/e2e-<repo-slug>.lock`, slug = lowercase name of the common git dir's parent → every worktree of a repo shares
//    it, other repos never wait for it. Content {repo, worktree, agent, pid, started_utc, heartbeat_utc, kind}.
//  - S6.3 stale: dead pid OR last heartbeat (fallback started_utc) older than 45 min; the holder refreshes the heartbeat every
//    minute, so a 90+ min live run is never taken over.
//  - S6.7 budget: workers = max(1, floor(0.5 × logical cores / live e2e-*.lock files)), cap 6; free RAM < 16 GB or CPU > 75 %
//    at start → 1 worker + RESOURCE_LIMITED (not a failure).
// CLI: node scripts/qa/repo-lock.mjs run [--kind heavy] -- <cmd> [args…]   runs a heavy same-repo step under the repo lock
//      node scripts/qa/repo-lock.mjs status                                 live locks + the current budget
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { cpus, freemem, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STALE_MS = 45 * 60 * 1000;
export const HEARTBEAT_MS = 60 * 1000;
export const MAX_WORKERS = 6;
export const MIN_FREE_MEM = 16 * 1024 ** 3;
export const MAX_CPU_BUSY = 0.75;

/** Lowercase name of the repo that owns `cwd` (common git dir's parent, so worktrees resolve to the main checkout). */
export function repoSlug(cwd = process.cwd()) {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim();
  return basename(dirname(resolve(common))).toLowerCase();
}

export function lockPath(slug, dir = tmpdir()) { return join(dir, `e2e-${slug}.lock`); }

export function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** 'free' | 'held' | 'stale' (S6.3: dead pid or last sign of life > 45 min). */
export function lockState(content, now = Date.now(), isAlive = pidAlive) {
  if (!content) return 'free';
  let l;
  try { l = JSON.parse(content); } catch { return 'stale'; }
  if (!isAlive(l.pid)) return 'stale';
  const last = Date.parse(l.heartbeat_utc ?? l.started_utc);
  if (!(now - last <= STALE_MS)) return 'stale';
  return 'held';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Acquire the repo lock (waits while a live holder of the SAME slug runs; other slugs are independent).
 * @returns {() => void} release (stops the heartbeat, removes the file only if it is still ours)
 */
export async function acquireRepoLock({ slug = repoSlug(), dir = tmpdir(), kind = 'e2e', worktree = process.cwd(), agent = process.env.GATE_AGENT || 'hermes',
  repo = slug, waitMs = Number(process.env.GATE_E2E_LOCK_WAIT_MIN || 90) * 60e3, pollMs = 15e3, log = console.log } = {}) {
  const file = lockPath(slug, dir);
  const t0 = Date.now();
  let lastLog = 0;
  for (;;) {
    try {
      const fd = openSync(file, 'wx');
      const started = new Date().toISOString();
      const body = { repo, worktree, agent, pid: process.pid, started_utc: started, heartbeat_utc: started, kind };
      writeSync(fd, JSON.stringify(body));
      closeSync(fd);
      const beat = setInterval(() => {
        try {
          const cur = JSON.parse(readFileSync(file, 'utf8'));
          if (cur.pid === process.pid) writeFileSync(file, JSON.stringify({ ...cur, heartbeat_utc: new Date().toISOString() }));
        } catch { /* gone: nothing to refresh */ }
      }, HEARTBEAT_MS);
      beat.unref();
      return () => {
        clearInterval(beat);
        try { if (JSON.parse(readFileSync(file, 'utf8')).pid === process.pid) rmSync(file); } catch { /* already gone */ }
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let content = '';
      try { content = readFileSync(file, 'utf8'); } catch { continue; }
      if (lockState(content) === 'stale') { log(`repo-lock: removing stale ${file}: ${content.slice(0, 200)}`); try { rmSync(file); } catch { /* raced */ } continue; }
      if (Date.now() - t0 >= waitMs) throw Object.assign(new Error(`repo lock ${file} held too long: ${content.slice(0, 200)}`), { env: true });
      if (Date.now() - lastLog > 300e3) { log(`repo-lock: waiting for ${file} (${content.slice(0, 160)})`); lastLog = Date.now(); }
      await sleep(Math.min(pollMs, Math.max(1, waitMs - (Date.now() - t0))));
    }
  }
}

/** Live `e2e-*.lock` files in `dir` (stale ones ignored) — the S6.7 "active E2E runs on host". */
export function liveLocks(dir = tmpdir(), { now = Date.now(), isAlive = pidAlive } = {}) {
  let names;
  try { names = readdirSync(dir).filter((n) => /^e2e-.+\.lock$/.test(n)); } catch { return []; }
  return names.filter((n) => {
    try { return lockState(readFileSync(join(dir, n), 'utf8'), now, isAlive) === 'held'; } catch { return false; }
  });
}

/** S6.7 worker budget. `cpuBusy` 0..1, `freeMem` bytes. */
export function budgetWorkers({ cores, active, freeMem, cpuBusy }) {
  if (freeMem < MIN_FREE_MEM || cpuBusy > MAX_CPU_BUSY) {
    return { workers: 1, limited: `RESOURCE_LIMITED: free RAM ${(freeMem / 1024 ** 3).toFixed(1)} GB (min 16), CPU ${Math.round(cpuBusy * 100)} % (max 75)` };
  }
  return { workers: Math.min(MAX_WORKERS, Math.max(1, Math.floor((0.5 * cores) / Math.max(1, active)))), limited: null };
}

/** CPU busy share over `ms` from two os.cpus() samples (os.loadavg() is always 0 on Windows). */
export async function cpuBusy(ms = 1000) {
  const sample = () => cpus().reduce((a, c) => {
    const t = Object.values(c.times).reduce((x, y) => x + y, 0);
    return { idle: a.idle + c.times.idle, total: a.total + t };
  }, { idle: 0, total: 0 });
  const a = sample();
  await sleep(ms);
  const b = sample();
  const total = b.total - a.total;
  return total > 0 ? 1 - (b.idle - a.idle) / total : 0;
}

/** The host's current budget (own lock already held → counted in `active`). */
export async function currentBudget({ dir = tmpdir() } = {}) {
  const active = liveLocks(dir).length;
  return { ...budgetWorkers({ cores: cpus().length, active, freeMem: freemem(), cpuBusy: await cpuBusy() }), active, cores: cpus().length };
}

async function main(argv) {
  if (argv[0] === 'status') {
    console.log(JSON.stringify({ slug: repoSlug(), live: liveLocks(), budget: await currentBudget() }, null, 2));
    return 0;
  }
  if (argv[0] === 'run') {
    const sep = argv.indexOf('--');
    if (sep < 0 || sep === argv.length - 1) { console.error('usage: repo-lock.mjs run [--kind heavy] -- <cmd> [args…]'); return 2; }
    const ki = argv.indexOf('--kind');
    const kind = ki >= 0 && ki < sep ? argv[ki + 1] : 'heavy';
    let release;
    try { release = await acquireRepoLock({ kind }); } catch (e) { console.error(`repo-lock ENV: ${e.message}`); return 2; }
    const [cmd, ...args] = argv.slice(sep + 1);
    const code = await new Promise((res) => {
      const child = spawn(cmd, args, { stdio: 'inherit', windowsHide: true });
      child.on('close', (c) => res(c ?? 1));
      child.on('error', (e) => { console.error(`repo-lock: ${e.message}`); res(2); });
    });
    release();
    return code;
  }
  console.error('usage: repo-lock.mjs run [--kind heavy] -- <cmd> [args…] | status');
  return 2;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
}
