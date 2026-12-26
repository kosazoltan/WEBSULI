// Locks of a direct test:e2e run (source/scripts/run-e2e-tests.ts) — E2E-REPO-ZAR, #858 review
// (docs/specs/2026-12-03-e2e-repo-zar.md "Kiegészítés 2026-12-06"):
//  - under a live holder (GATE_E2E_LOCK_HELD = gate:e2e / repo-lock run) the run inherits: no lock, no nehez ask, arguments as
//    given (the holder already chose the workers);
//  - an own run takes the EXCLUSIVE nehez.sh lock first (owner rule E2E-UNIT-NEM-FED: E2E and heavy CPU steps never overlap),
//    then the repo lock (`nehez: true`), the same order as gate:e2e (no deadlock), and passes the S6.7 worker budget as
//    `--workers` unless the caller gave one;
//  - wrapped in nehez.sh (`nehez.sh npm run test:e2e`) it asks no nehez lock (it would wait for its own slot); unknown
//    ancestry (unreadable process table) refuses to start instead of risking that self-wait.
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { holdNehez, nehezFlag, NEHEZ_SH } from './gate-e2e.mjs';
import { runsInsideNehez } from './proc-tree.mjs';
import { acquireRepoLock, currentBudget, killTree, lockContentFor, lockInheritance, lockPath, repoSlug } from './repo-lock.mjs';

/** True when the Playwright arguments already set a worker count (`--workers N`, `--workers=N`, `-j N`, `-jN`). */
export function hasWorkersArg(argv) {
  return argv.some((a) => a === '--workers' || a.startsWith('--workers=') || a === '-j' || /^-j\d+$/.test(a));
}

const noop = () => {};

/**
 * @returns {Promise<{ release: () => void, setChild: (pid?: number) => void, args: string[], inherited: boolean, nehez: boolean }>}
 *   release = repo lock (inner) first, then the nehez lock (outer); setChild records the running child in the lock.
 */
export async function acquireHarnessLocks({ cwd = process.cwd(), argv = [], env = process.env, slug = repoSlug(cwd), dir = tmpdir(),
  log = console.log, nehezSh = NEHEZ_SH, hold = holdNehez, insideNehez = () => runsInsideNehez(), budget = () => currentBudget({ dir }),
  flagDir = join(cwd, '..', '.gate'), waitMs, pollMs } = {}) {
  let content = '';
  content = lockContentFor({ slug, dir, env });
  const inh = lockInheritance({ env, content });
  if (inh.inherit) {
    log(`repo-lock: ${lockPath(slug, dir)} ${inh.reason} — not acquiring again`);
    return { release: noop, setChild: noop, args: [...argv], inherited: true, nehez: inh.nehez };
  }
  let releaseNehez = noop;
  let nehez = false;
  if (env.GATE_E2E_NO_NEHEZ !== '1' && existsSync(nehezSh)) {
    const inside = insideNehez();
    const exclusive = env.E2E_NEHEZ_KIZAR === '1';
    // E2E-PARHUZAMOS: an unreadable process table (CIM busy under 3 parallel chains, 12-14 mobileredmeny 3x) only blocks the
    // EXCLUSIVE request (it could wait for our own wrapper's slot); one normal slot of 4 cannot wait for itself.
    if (inside === null && !exclusive) log('test:e2e: nehez.sh ancestry unknown (process table unreadable) — asking one normal nehez.sh slot');
    if (inside === null && exclusive) {
      throw Object.assign(new Error('test:e2e: nehez.sh ancestry unknown (the process table could not be read) — not started: asking the exclusive nehez.sh lock could wait for our own nehez.sh wrapper'), { env: true });
    }
    if (inside) log('test:e2e: runs inside a nehez.sh slot — the exclusive nehez.sh lock is not asked (it would wait for that slot)');
    else {
      // E2E-PARHUZAMOS (12-14): one normal slot by default; E2E_NEHEZ_KIZAR=1 = the exclusive lock (E2E-UNIT-NEM-FED, 12-05)
      releaseNehez = await hold({ env, log, nehezSh, exclusive, label: 'test:e2e', flag: nehezFlag(process.pid, flagDir) });
      nehez = !releaseNehez.skipped;
    }
  }
  let release;
  try {
    release = await acquireRepoLock({ slug, dir, kind: 'test-e2e', worktree: cwd, nehez, log,
      ...(waitMs === undefined ? {} : { waitMs }), ...(pollMs === undefined ? {} : { pollMs }) });
  } catch (e) { releaseNehez(); throw e; }
  let args = [...argv];
  try {
    if (!hasWorkersArg(argv)) {
      const b = await budget();
      log(`test:e2e: S6.7 budget ${b.workers} worker(s)${b.limited ? ` — ${b.limited}` : ''}`);
      args = [...argv, '--workers', String(b.workers)];
    }
  } catch (e) { release(); releaseNehez(); throw e; }
  return { release: () => { release(); releaseNehez(); }, setChild: release.setChild, args, inherited: false, nehez };
}

/** Kills `child`'s whole tree and resolves once the child has exited (bounded by `timeoutMs`); at once when it is gone. */
export function stopTree(child, { kill = killTree, timeoutMs = 15_000 } = {}) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    timer.unref?.();
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    kill(child.pid);
  });
}
