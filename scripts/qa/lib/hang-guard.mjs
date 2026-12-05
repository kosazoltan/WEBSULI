// CI-LOCAL-JOB-HANG-OR (docs/specs/2026-12-05-ci-local-hang-or.md): per-step output-silence guard for scripts/qa/ci-local.mjs.
// A step that writes nothing to stdout/stderr for the job's limit is killed with its whole process tree and reported as HANG.
// It never retries, skips or raises a test timeout — it only stops a hung process and turns it into a failure.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

/** Default silence limit in minutes: the E2E runner logs its lock waits at most every 5 min and each part ends in ≤ 30 min. */
export const HANG_DEFAULT_MIN = 20;
export const HANG_E2E_MIN = 45;
const E2E_JOBS = new Set(['e2e', 'e2e-kiegeszito']);

function positiveMin(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null; // the guard cannot be switched off by env
}

/** Silence limit (ms) of a job: CI_LOCAL_HANG_MIN_<JOB> > CI_LOCAL_HANG_MIN > default (e2e 45 min, every other job 20 min). */
export function hangLimitMs(jobId, env = process.env) {
  const own = positiveMin(env[`CI_LOCAL_HANG_MIN_${String(jobId).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`]);
  const all = positiveMin(env.CI_LOCAL_HANG_MIN);
  return (own ?? all ?? (E2E_JOBS.has(jobId) ? HANG_E2E_MIN : HANG_DEFAULT_MIN)) * 60e3;
}

/** The HANG reason line: `HANG: no output for N min` (N up to 3 decimals, so short test limits stay readable). */
export function hangReason(limitMs) {
  return `HANG: no output for ${Number((limitMs / 60e3).toFixed(3))} min`;
}

/** Spawn options so the step can be killed as a tree: POSIX gets its own process group (Windows: taskkill /T walks the tree). */
export function treeSpawnOptions(platform = process.platform) {
  return platform === 'win32' ? {} : { detached: true };
}

/** Kill the whole process tree of `pid` (synchronous): Windows `taskkill /PID n /T /F`, POSIX SIGKILL to the process group. */
export function killTree(pid, platform = process.platform) {
  if (!pid) return;
  if (platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { /* already gone */ }
    return;
  }
  try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
}

/**
 * Watch a spawned child: every stdout/stderr chunk resets the timer; after `limitMs` of silence the tree is killed and
 * `onHang(reason)` runs once. Returns { stop(), hung: () => reason|null }; call stop() on close.
 */
export function watchSilence(child, { limitMs, onHang = () => {}, kill = killTree } = {}) {
  let reason = null;
  let timer = null;
  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      reason = hangReason(limitMs);
      try { onHang(reason); } finally { kill(child.pid); }
    }, limitMs);
  };
  const touch = () => { if (!reason) arm(); };
  child.stdout?.on('data', touch);
  child.stderr?.on('data', touch);
  arm();
  return {
    stop() { if (timer) clearTimeout(timer); timer = null; },
    hung: () => reason,
  };
}

/**
 * After an E2E job HANG the killed run has no valid report; a stale `.gate/e2e-results.json` from an earlier run would let the
 * chain's known-E2E filter (Hermes-agent sor/ismert-e2e-szuro.mjs) classify the HANG as a known flaky failure — drop it.
 */
export function dropStaleE2eReport(jobId, gateDir) {
  if (!E2E_JOBS.has(jobId)) return false;
  rmSync(join(gateDir, 'e2e-results.json'), { force: true });
  return true;
}
