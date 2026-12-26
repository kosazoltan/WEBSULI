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
//  - test:e2e (source/scripts/run-e2e-tests.ts) takes the same lock; a holder hands GATE_E2E_LOCK_HELD=<its pid> to its
//    children, which then inherit instead of waiting for themselves (owner #320/#321, 2026-12-04).
//  - #858 review (2026-12-06): the lock file is created complete (temp file + hard link) and refreshed by replacing it (temp
//    file + rename) — a reader never sees half-written JSON; removing a stale lock and refreshing the heartbeat run under a
//    short-lived guard file and remove only the exact content that was judged stale. The holder records its child
//    (`child_pid`): a lock whose holder died while its child still runs stays held until the heartbeat ages out (45 min).
//    `nehez: true` = the holder also holds the exclusive nehez.sh lock (only then may a child skip asking for it).
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, linkSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { cpus, freemem, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUN_START_MARK, RUN_WAIT_MARK } from './hang-guard.mjs';

export const STALE_MS = 45 * 60 * 1000;
export const HEARTBEAT_MS = 60 * 1000;
export const MAX_WORKERS = 6;
export const MIN_FREE_MEM = 16 * 1024 ** 3;
export const MAX_CPU_BUSY = 0.75;
export const WAIT_LOG_MS = 5 * 60 * 1000;
/** Default lock / slot wait: a queued run must outlast one full E2E (1.5–3 h measured). */
export const DEFAULT_WAIT_MIN = 240;
/** A guard file older than this is a crashed process' leftover (it is held for microseconds); so is an EMPTY lock file. */
export const GUARD_STALE_MS = 30 * 1000;
/** Env var a lock holder sets for its children: the holder's pid. */
export const HELD_ENV = 'GATE_E2E_LOCK_HELD';

/** Lowercase name of the repo that owns `cwd` (common git dir's parent, so worktrees resolve to the main checkout). */
export function repoSlug(cwd = process.cwd()) {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim();
  return basename(dirname(resolve(common))).toLowerCase();
}

/** E2E-PARHUZAMOS (owner 2026-12-14 #399): slot N>1 is `e2e-<slug>.s<N>.lock` (still matches the `e2e-*.lock` live-lock scan). */
export function lockPath(slug, dir = tmpdir(), slot = 1) { return join(dir, slot > 1 ? `e2e-${slug}.s${slot}.lock` : `e2e-${slug}.lock`); }

/** E2E-PARHUZAMOS: concurrent E2E / `repo-lock run` holders per repo — `E2E_REPO_SLOTS` 1..8, default 3 (was 1). */
export const REPO_SLOTS_DEFAULT = 3;
export function repoSlots(env = process.env) {
  const n = Number(env.E2E_REPO_SLOTS);
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : REPO_SLOTS_DEFAULT;
}

/** The lock content for inheritance: the slot held by `GATE_E2E_LOCK_HELD`'s pid, else slot 1 ('' when none). */
export function lockContentFor({ slug = repoSlug(), dir = tmpdir(), env = process.env, slots = repoSlots(env) } = {}) {
  let first = null;
  for (let i = 1; i <= slots; i++) {
    let c = '';
    try { c = readFileSync(lockPath(slug, dir, i), 'utf8'); } catch { /* no lock file */ }
    if (first === null) first = c;
    try { if (c && env[HELD_ENV] && JSON.parse(c).pid === Number(env[HELD_ENV])) return c; } catch { /* half-written */ }
  }
  return first ?? '';
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/**
 * Minutes from the first of `keys` in `env` that holds a finite positive number; anything else (NaN, 0, negative, empty)
 * falls back — a malformed setting must never give a wait that cannot expire.
 */
export function waitMinutes(env, keys, fallback = DEFAULT_WAIT_MIN) {
  for (const k of keys) {
    const raw = env?.[k];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}

/**
 * 'free' | 'held' | 'stale' (S6.3: dead holder or last sign of life > 45 min). A holder that died while its recorded child
 * (`child_pid`) still runs keeps the lock until the heartbeat ages out — the wrapped work must not overlap a new run.
 */
export function lockState(content, now = Date.now(), isAlive = pidAlive) {
  if (!content) return 'free';
  let l;
  try { l = JSON.parse(content); } catch { return 'stale'; }
  if (!isAlive(l.pid) && !(Number.isInteger(l.child_pid) && l.child_pid > 0 && isAlive(l.child_pid))) return 'stale';
  const last = Date.parse(l.heartbeat_utc ?? l.started_utc);
  if (!(now - last <= STALE_MS)) return 'stale';
  return 'held';
}

/** The holder as a log fragment — no worktree path (it can carry an account name). */
export function describeHolder(content) {
  try {
    const l = JSON.parse(content);
    return `pid ${l.pid}${l.child_pid ? ` (child ${l.child_pid})` : ''}, ${l.kind || 'e2e'}, agent ${l.agent || '?'}, started ${l.started_utc || '?'}`;
  } catch { return content ? 'unreadable lock content' : 'empty lock file'; }
}

let tmpSeq = 0;
const tmpName = (file) => `${file}.${process.pid}.${Date.now()}.${tmpSeq++}.tmp`;
const readOrEmpty = (file) => { try { return readFileSync(file, 'utf8'); } catch { return null; } };

/** Creates `file` with its whole content in one step (temp file + hard link: never empty / half-written); EEXIST if taken. */
function createComplete(file, text) {
  const tmp = tmpName(file);
  writeFileSync(tmp, text);
  try {
    linkSync(tmp, file);
  } catch (e) {
    if (e.code === 'EEXIST') throw e;
    // no hard links on this file system: exclusive create (the empty window is covered by the GUARD_STALE_MS orphan rule)
    const fd = openSync(file, 'wx');
    try { writeSync(fd, text); } finally { closeSync(fd); }
  } finally { rmSync(tmp, { force: true }); }
}

/** Replaces `file` atomically (temp file + rename): a concurrent reader sees the old or the new content, never a mix. */
function replaceComplete(file, text) {
  const tmp = tmpName(file);
  writeFileSync(tmp, text);
  try { renameSync(tmp, file); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

/**
 * Runs `fn` while holding `<file>.guard` (exclusive create). Stale takeovers, heartbeats, child records and releases all
 * take it, so a takeover can never remove a lock that was replaced or refreshed after it was judged stale.
 * @returns {{ busy: true } | { busy: false, value: any }}
 */
function withGuard(file, fn, now = Date.now) {
  const guard = `${file}.guard`;
  let fd;
  try { fd = openSync(guard, 'wx'); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try { if (now() - statSync(guard).mtimeMs > GUARD_STALE_MS) rmSync(guard, { force: true }); } catch { /* just released */ }
    return { busy: true };
  }
  try { return { busy: false, value: fn() }; } finally { closeSync(fd); rmSync(guard, { force: true }); }
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** `withGuard` that retries a busy guard for up to ~2 s (synchronous: releases run in signal handlers too). */
function withGuardSync(file, fn) {
  for (let i = 0; i < 200; i++) {
    const r = withGuard(file, fn);
    if (!r.busy) return r.value;
    sleepSync(10);
  }
  return undefined;
}

/** Updates OUR lock (pid match) under the guard by replacing the file; false when the lock is no longer ours. */
function updateOwnLock(file, change) {
  return withGuardSync(file, () => {
    const cur = JSON.parse(readFileSync(file, 'utf8'));
    if (cur.pid !== process.pid) return false;
    replaceComplete(file, JSON.stringify(change(cur)));
    return true;
  }) === true;
}

/**
 * Removes the lock only if it still holds exactly the content judged stale (`inspected`) and that content is still stale.
 * @returns {'removed' | 'changed' | 'busy'}
 */
export function removeStaleLock(file, inspected, { isAlive = pidAlive, now = Date.now } = {}) {
  const r = withGuard(file, () => {
    const cur = readOrEmpty(file);
    if (cur === null) return 'changed';
    if (cur !== inspected) return 'changed';
    if (cur !== '' && lockState(cur, now(), isAlive) !== 'stale') return 'changed';
    rmSync(file);
    return 'removed';
  });
  return r.busy ? 'busy' : r.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Acquire the repo lock (waits while a live holder of the SAME slug runs; other slugs are independent).
 * @returns {(() => void) & { setChild: (pid?: number) => void, file: string }} release (stops the heartbeat, removes the file
 *   only if it is still ours); `setChild(pid)` records the running child in the lock (`child_pid`).
 */
export async function acquireRepoLock({ slug = repoSlug(), dir = tmpdir(), kind = 'e2e', worktree = process.cwd(), agent = process.env.GATE_AGENT || 'hermes',
  repo = slug, nehez = false, waitMs = waitMinutes(process.env, ['GATE_E2E_LOCK_WAIT_MIN']) * 60e3, pollMs = 15e3, heartbeatMs = HEARTBEAT_MS,
  isAlive = pidAlive, log = console.log, slots = repoSlots() } = {}) {
  const t0 = Date.now();
  let lastLog = 0;
  let file = '';
  for (;;) {
    const started = new Date().toISOString();
    const body = { repo, worktree, agent, pid: process.pid, started_utc: started, heartbeat_utc: started, kind, nehez: nehez === true };
    // E2E-PARHUZAMOS: the first free (or stale) slot of `slots`; all held by live runs -> wait as before.
    let got = false;
    let retry = false;
    const holders = [];
    for (let i = 1; i <= slots && !got && !retry; i++) {
      const f = lockPath(slug, dir, i);
      try {
        createComplete(f, JSON.stringify(body));
        file = f;
        got = true;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const content = readOrEmpty(f);
        if (content === null) { retry = true; break; } // released in between
        let mtime = Date.now();
        try { mtime = statSync(f).mtimeMs; } catch { retry = true; break; }
        const orphanEmpty = content === '' && Date.now() - mtime > GUARD_STALE_MS;
        if (orphanEmpty || (content !== '' && lockState(content, Date.now(), isAlive) === 'stale')) {
          const r = removeStaleLock(f, content, { isAlive });
          if (r === 'removed') log(`repo-lock: removed stale ${f} (${describeHolder(content)})`);
          else await sleep(Math.min(pollMs, 50)); // replaced / refreshed meanwhile, or another contender is checking it
          retry = true;
          break;
        }
        holders.push(`${f} — ${describeHolder(content)}`);
      }
    }
    if (retry) continue;
    if (!got) {
      const held = holders.join('; ');
      if (Date.now() - t0 >= waitMs) throw Object.assign(new Error(`repo lock held too long (${slots} slot(s): ${held})`), { env: true });
      if (waitLogDue(Date.now(), lastLog)) {
        log(`repo-lock: waiting for a repo-lock slot (${slots}) — held: ${held} (${Math.floor((Date.now() - t0) / 60e3)} min)`);
        lastLog = Date.now();
      }
      await sleep(Math.min(pollMs, Math.max(1, waitMs - (Date.now() - t0))));
      continue;
    }
    const beat = setInterval(() => {
      try { updateOwnLock(file, (cur) => ({ ...cur, heartbeat_utc: new Date().toISOString() })); } catch { /* gone: nothing to refresh */ }
    }, heartbeatMs);
    beat.unref();
    const release = () => {
      clearInterval(beat);
      try {
        withGuardSync(file, () => { if (JSON.parse(readFileSync(file, 'utf8')).pid === process.pid) rmSync(file); });
      } catch { /* already gone */ }
    };
    return Object.assign(release, {
      file,
      setChild: (pid) => { try { updateOwnLock(file, (cur) => ({ ...cur, child_pid: Number.isInteger(pid) && pid > 0 ? pid : undefined })); } catch { /* gone */ } },
    });
  }
}

/** The waiting line is due at once (lastLog = 0) and then at most every WAIT_LOG_MS. */
export function waitLogDue(now, lastLog, everyMs = WAIT_LOG_MS) {
  return !lastLog || now - lastLog >= everyMs;
}

/**
 * Inherit (do not acquire) only when `GATE_E2E_LOCK_HELD` names the pid that holds the lock file right now (live, fresh
 * heartbeat). A leaked / hand-set / outdated value never bypasses the lock.
 * @returns {{ inherit: boolean, reason: string }}
 */
export function lockInheritance({ env = process.env, content = '', now = Date.now(), isAlive = pidAlive } = {}) {
  const raw = env[HELD_ENV];
  if (!raw) return { inherit: false, nehez: false, reason: `${HELD_ENV} not set` };
  if (!/^\d+$/.test(raw)) return { inherit: false, nehez: false, reason: `${HELD_ENV}=${raw} is not a pid` };
  const state = lockState(content, now, isAlive);
  if (state !== 'held') return { inherit: false, nehez: false, reason: `lock is ${state}` };
  const l = JSON.parse(content);
  if (l.pid !== Number(raw)) return { inherit: false, nehez: false, reason: `lock held by pid ${l.pid}, not ${raw}` };
  // `nehez`: the holder also holds the exclusive nehez.sh lock (gate:e2e / own test:e2e) — `repo-lock run` holds none.
  return { inherit: true, nehez: l.nehez === true, reason: `inherited from holder pid ${l.pid}${l.nehez === true ? ' (with the nehez.sh lock)' : ''}` };
}

/** Repo lock for a run that may be a child of the holder: inherit (no-op release) or acquire (waiting like everyone else). */
export async function acquireOrInheritRepoLock({ env = process.env, slug = repoSlug(), dir = tmpdir(), log = console.log, ...rest } = {}) {
  const content = lockContentFor({ slug, dir, env, ...(rest.slots ? { slots: rest.slots } : {}) });
  const file = lockPath(slug, dir);
  const { inherit, reason } = lockInheritance({ env, content });
  if (inherit) { log(`repo-lock: ${file} ${reason} — not acquiring again`); return Object.assign(() => {}, { inherited: true, file, setChild: () => {} }); }
  return acquireRepoLock({ slug, dir, log, ...rest });
}

/**
 * Live `e2e-*.lock` files in `dir` (stale ones ignored). `e2eOnly` = the S6.7 "active E2E runs on host": a `kind: heavy`
 * lock (`repo-lock run`, e.g. learning-db) is not an E2E run.
 */
export function liveLocks(dir = tmpdir(), { now = Date.now(), isAlive = pidAlive, e2eOnly = false } = {}) {
  let names;
  try { names = readdirSync(dir).filter((n) => /^e2e-.+\.lock$/.test(n)); } catch { return []; }
  return names.filter((n) => {
    try {
      const content = readFileSync(join(dir, n), 'utf8');
      if (lockState(content, now, isAlive) !== 'held') return false;
      return !e2eOnly || JSON.parse(content).kind !== 'heavy';
    } catch { return false; }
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
  const active = liveLocks(dir, { e2eOnly: true }).length;
  return { ...budgetWorkers({ cores: cpus().length, active, freeMem: freemem(), cpuBusy: await cpuBusy() }), active, cores: cpus().length };
}

/** Only detached group leaders below our own child. Never signal an inherited group (it can include the caller). */
export function nestedGroups(root, rows) {
  const children = new Map();
  for (const [pid, parent, group] of rows) {
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push([pid, group]);
  }
  const seen = new Set([root]);
  const groups = [];
  for (const parent of seen) {
    for (const [pid, group] of children.get(parent) ?? []) {
      if (!Number.isSafeInteger(pid) || pid <= 1 || seen.has(pid)) continue;
      seen.add(pid);
      if (group === pid) groups.push(pid);
    }
  }
  return groups.reverse();
}

function processGroups() {
  // Minimal Linux images often have no ps. The command field in /proc may itself contain spaces and parentheses.
  if (process.platform === 'linux') {
    const rows = [];
    for (const id of readdirSync('/proc')) {
      if (!/^\d+$/.test(id)) continue;
      try {
        const stat = readFileSync(`/proc/${id}/stat`, 'utf8');
        const [, parent, group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        rows.push([Number(id), Number(parent), Number(group)]);
      } catch { /* exited while collecting the tree */ }
    }
    return rows;
  }
  return execFileSync('ps', ['-A', '-o', 'pid=,ppid=,pgid='], { encoding: 'utf8', timeout: 3000 })
    .trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number));
}

/** The locked command and the E2E runner can start new process groups while inheriting the supervisor pipes. */
export function killTree(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else {
      try {
        for (const group of nestedGroups(pid, processGroups())) {
          try { process.kill(-group, 'SIGKILL'); } catch { /* already gone */ }
        }
      } catch { /* still stop the original group if the process table is unavailable */ }
      try { process.kill(-pid, 'SIGKILL'); } catch { process.kill(pid, 'SIGKILL'); }
    }
  } catch { /* already gone */ }
}

const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'];

/**
 * `repo-lock run`: runs `cmd` under the repo lock (or the inherited one). On SIGINT / SIGTERM / SIGHUP / SIGBREAK the whole
 * child tree is stopped and its exit awaited BEFORE the lock is released (exit 130) — a released lock never has a running
 * workload behind it. The child pid is recorded in the lock (a hard-killed wrapper leaves a held, not a stale, lock).
 * POSIX: the child gets its own process group (tree kill); Windows: libuv's kill-on-close job object ends it with us.
 */
export async function runUnderLock({ cmd, args = [], kind = 'heavy', acquire = (o) => acquireOrInheritRepoLock(o), signals = process, kill = killTree,
  log = (l) => console.error(l), stdio = 'inherit', env = process.env } = {}) {
  let release;
  log(`repo-lock: acquiring the ${kind} lock ${RUN_WAIT_MARK}`);
  try { release = await acquire({ kind }); } catch (e) { log(`repo-lock ENV: ${e.message}`); return 2; }
  // IDOKERET-LOGRASOR S3: the run starts now — an outer hang guard (ci-local) restarts its run budget on this mark
  log(`repo-lock: lock held ${RUN_START_MARK}`);
  // An inherited lock keeps the original holder's GATE_E2E_LOCK_HELD in the env; our own lock hands down our pid.
  const held = release.inherited ? {} : { GATE_E2E_LOCK_HELD: String(process.pid) };
  let signalled = null;
  let child;
  const onSignal = (sig) => {
    if (signalled) return;
    signalled = typeof sig === 'string' ? sig : 'signal';
    log(`repo-lock: ${signalled} — stopping the locked command tree before the lock is released`);
    if (child?.pid) kill(child.pid);
  };
  for (const s of STOP_SIGNALS) signals.on(s, onSignal);
  try {
    const code = await new Promise((res) => {
      try {
        child = spawn(cmd, args, { stdio, windowsHide: true, env: { ...env, ...held }, detached: process.platform !== 'win32' });
      } catch (e) { log(`repo-lock: ${e.message}`); res(2); return; }
      release.setChild?.(child.pid);
      child.once('close', (c) => res(c ?? 1));
      child.once('error', (e) => { log(`repo-lock: ${e.message}`); res(2); });
      if (signalled && child.pid) kill(child.pid);
    });
    return signalled ? 130 : code;
  } finally {
    for (const s of STOP_SIGNALS) signals.removeListener(s, onSignal);
    release();
  }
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
    const [cmd, ...args] = argv.slice(sep + 1);
    return runUnderLock({ cmd, args, kind });
  }
  console.error('usage: repo-lock.mjs run [--kind heavy] -- <cmd> [args…] | status');
  return 2;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
}
