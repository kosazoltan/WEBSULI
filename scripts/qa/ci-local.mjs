#!/usr/bin/env node
// GH-COST-GUARD G2 = `npm run gate:full` (docs/specs/2026-12-02-gh-g1g2-kapuk.md; origin: docs/specs/2026-12-02-ci-local.md): runs the local equivalent of every ci.yml job on this machine,
// independent jobs in parallel (dependency graph), prints PASS/FAIL + time per job, and binds the evidence to the commit
// SHA and the tree hash. Posts the `ci-local` commit status only when every job passed on a clean, unchanged tree.
//
//   npm run gate:full [-- --jobs 4] [--workers 6] [--no-fix] [--no-status] [--out-dir D:/tmp/ci-local] [--only a,b] [--e2e-erintett] [--all-legs]
// FULL-FAILFAST (docs/specs/2026-12-09-gate-full-failfast.md): the first FAIL stops the run — legs not started yet are NOT RUN
// (never PASS), running legs finish their current step; `--all-legs` runs every leg. Exit: 0 PASS, 1 test FAIL, 2 environment
// FAIL, 70 hung job, 75 no nehez.sh slot in time (3 = eslint --fix changed files, unchanged).
// Run record: .gate/full-run.json (+ D:/tmp/ci-local/<sha>.json); `npm run gate:evidence` turns it into .gate/evidence.json (E1).
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHangGuard, ENV_HANG, minutesEnv, superviseChild } from './hang-guard.mjs';
export { ENV_HANG };
import { digest } from './gate-evidence.mjs';
import { holdNehez, nehezFlag, NEHEZ_SH } from './gate-e2e.mjs';
import { lockContentFor, lockInheritance, repoSlug, waitMinutes } from './repo-lock.mjs';
import { processTable, runsInsideNehez } from './proc-tree.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NODE = process.execPath;
const REPO = 'kosazoltan/WEBSULI';

// GH-COST-GUARD v2.1 (#844, docs/specs/2026-12-02-gh-cost-guard-ci.md §8): the gate self-tests and static checks run ONLY
// locally — the PR-CI (ci.yml) no longer carries them, so their single source is scripts/qa/local-suite.json.
export function localSuiteSteps(suite = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'local-suite.json'), 'utf8'))) {
  if (!suite.qaTests?.length) throw new Error('scripts/qa/local-suite.json: empty qaTests (the gate self-tests would silently not run)');
  return [
    ...suite.qaTests.map((g) => ['--test', g]),
    ...(suite.staticChecks || []).map((c) => c.replace(/^node\s+/, '').split(/\s+/)),
  ];
}

/**
 * @param {{ mode: 'full'|'docs-only', guardTests?: string[], workers?: number, base?: string, work?: string }} o
 */
/** E2E-REPO-ZAR: a heavy same-repo step under the REPO lock (scripts/qa/repo-lock.mjs) — never parallel with this repo's E2E,
 * never waiting for other repos (E2E spec 1.2.0 S6.7; the machine-wide nehez.sh exclusive lock is gone). */
export function repoLocked(cmdArgs, cwd) {
  return { cmd: NODE, args: [join(root, 'scripts', 'qa', 'repo-lock.mjs'), 'run', '--kind', 'heavy', '--', ...cmdArgs], cwd };
}

// CI-LOCAL-NEHEZ-HELY (owner 2026-12-05, E2E-UNIT-NEM-FED: "while E2E runs, unit / tsc / build wait, and vice versa"):
// every `heavy` job holds ONE normal nehez.sh slot (2 on the machine) for its whole run, through the gate-e2e.mjs `--hold`
// child (per-run flag, slot `start` refreshed every minute). gate:e2e holds ALL slots → a heavy job waits for a running E2E,
// and an E2E waits for running heavy jobs. Order nehez slot (outer) → repo lock (inner), as in gate:e2e. No deadlock: a slot is
// inherited (none asked) under WEBSULI_NEHEZ_HELD, under a live GATE_E2E_LOCK_HELD holder, or when this ci-local itself runs in
// a nehez.sh slot; in gate:full every heavy job ends before the own e2e job (needs/after), so the own E2E never waits for it.
export const NEHEZ_HELD_ENV = 'WEBSULI_NEHEZ_HELD';

function readText(file) {
  try { return readFileSync(file, 'utf8'); } catch { return ''; }
}

// processTable / runsInsideNehez live in proc-tree.mjs (shared with gate:e2e and the test:e2e harness lock).
export { processTable, runsInsideNehez };

/**
 * True when GATE_E2E_LOCK_HELD names the live holder of this repo's E2E lock AND that holder holds every nehez.sh slot
 * (`nehez: true`: gate:e2e / own test:e2e). A `repo-lock run` holder has the repo lock only (#858).
 */
function inheritsE2eHolder(env = process.env) {
  if (!env.GATE_E2E_LOCK_HELD) return false;
  return lockInheritance({ env, content: lockContentFor({ slug: repoSlug(root), env }) }).nehez; // any repo-lock slot (E2E-PARHUZAMOS)
}

/** The WEBSULI_NEHEZ_HELD marker names the held slot's flag file; only a live flag (`held <pid>`) is an inherited slot. */
function liveSlotMarker(marker) {
  return Boolean(marker) && readText(marker).startsWith('held');
}

/** Whether the heavy jobs of this run ask for a nehez.sh slot. @returns {{ take: boolean, reason: string }} */
export function nehezSlotPolicy({ env = process.env, nehezSh = NEHEZ_SH, inheritsE2e = () => inheritsE2eHolder(env), insideNehez = () => runsInsideNehez() } = {}) {
  if (env.CI_LOCAL_NO_NEHEZ === '1') return { take: false, reason: 'CI_LOCAL_NO_NEHEZ=1' };
  if (!existsSync(nehezSh)) return { take: false, reason: `${nehezSh} missing` };
  if (liveSlotMarker(env[NEHEZ_HELD_ENV])) return { take: false, reason: `inherited slot (${NEHEZ_HELD_ENV}: live flag ${env[NEHEZ_HELD_ENV]})` };
  if (inheritsE2e()) return { take: false, reason: 'inherited: the live E2E lock holder (GATE_E2E_LOCK_HELD) has every nehez.sh slot' };
  const inside = insideNehez();
  if (inside === null) return { take: null, reason: 'nehez.sh ancestry unknown (the process table could not be read) — heavy jobs not run: asking a slot could wait for our own nehez.sh wrapper' };
  if (inside) return { take: false, reason: 'inherited: this ci-local already runs in a nehez.sh slot' };
  return { take: true, reason: 'one normal nehez.sh slot per heavy job' };
}

/**
 * Runs `fn(env)` holding one normal nehez.sh slot (unless `take` is false = inherited). The steps get NEHEZ_HELD_ENV = the
 * slot's flag file, so a nested ci-local / heavy step never asks again while that slot lives. A slot that cannot be taken —
 * or an unknown policy (`take: null`) — fails the job: it never runs unguarded and never waits on its own wrapper.
 */
export async function withNehezSlot(fn, { env = process.env, take = true, reason = '', id = 'job', log = console.log, nehezSh = NEHEZ_SH, flagDir,
  hold = holdNehez, waitMs = waitMinutes(env, ['CI_LOCAL_NEHEZ_WAIT_MIN', 'GATE_E2E_LOCK_WAIT_MIN'], 600) * 60e3, signal, onRefuse = () => {} } = {}) {
  // onRefuse(code): 2 = environment (unknown policy, holder died), 75 = no slot within the wait budget, 'aborted' = fail-fast stop
  if (take === null) { log(`ci-local ${id}: job not run — ${reason || 'nehez.sh slot policy unknown'}`); onRefuse(2); return false; }
  if (!take) return fn({ ...env });
  const flag = flagDir ? nehezFlag(`${process.pid}-${id}`, flagDir) : nehezFlag(`${process.pid}-${id}`);
  let release;
  try {
    release = await hold({ env, log, nehezSh, exclusive: false, label: `ci-local ${id}`, waitMs, flag, signal });
  } catch (e) {
    if (e.aborted) { log(`ci-local ${id}: fail-fast stop — the nehez.sh slot wait ended (waiting holder tree stopped), no step started`); onRefuse('aborted'); return false; }
    log(`ci-local ${id}: nehez.sh slot not taken — job not run (${e.message})`);
    onRefuse(e.lockTimeout ? 75 : 2);
    return false;
  }
  try { return await fn({ ...env, [NEHEZ_HELD_ENV]: flag }); } finally { release(); }
}

export function buildPlan(o) {
  const base = o.base || 'origin/main';
  const work = o.work || join(tmpdir(), 'ci-local-work');
  const n = (args, cwd = 'root', extra = {}) => ({ cmd: NODE, args, cwd, ...extra });
  const threePhase = {
    id: 'three-phase', ci: 'Háromfázisú rend', needs: [],
    steps: [
      ...localSuiteSteps().map((a) => n(a)),
      n(['scripts/qa/three-phase-check.mjs', '--base', base]),
    ],
  };
  const hygiene = { id: 'hygiene', ci: '(git diff --check)', needs: [], steps: [{ cmd: 'git', args: ['diff', '--check', base, 'HEAD'], cwd: 'root' }] };
  const list = join(work, 'e2e-list.json');
  const qList = join(work, 'e2e-quarantine.txt');
  const qInvert = join(work, 'e2e-quarantine-invert.txt');
  const reports = join(work, 'reports');
  const pInvert = join(work, 'e2e-local-invert.txt');
  const pKnown = join(work, 'e2e-platform-known.txt');
  const pList = join(work, 'e2e-list.local.json');
  const e2eRun = (args, env = {}, extra = {}) => n(['--import', 'tsx', 'scripts/run-e2e-tests.ts', ...args], 'source', { env, ...extra });
  return orderByMeasured([
    threePhase,
    hygiene,
    { id: 'typecheck', ci: 'Lint & Typecheck (tsc)', needs: [], heavy: true, steps: [
      n(['node_modules/typescript/bin/tsc', '--noEmit'], 'source'),
      n(['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.test.json'], 'source'),
    ] },
    { id: 'lint', ci: 'Lint & Typecheck (eslint)', needs: [], steps: [n(['node_modules/eslint/bin/eslint.js', 'client/src', 'server', '--max-warnings', '0'], 'source')] },
    // Owner 2026-12-02: the local gate also watches the warnings outside the enforced scope — they may only go down.
    { id: 'lint-ratchet', ci: '(helyi) ESLint-racsni a teljes source/-ra', needs: [], steps: [n(['scripts/qa/eslint-ratchet.mjs', 'check'])] },
    // learning-db has a fixed 480 s budget in its harness (measured: 310 s alone, timed out at 494 s next to unit + e2e): it never
    // runs next to unit-tests / e2e (`after`, ordering, not success). FULL-FAILFAST: the shorter unit-tests (median 172 s) runs
    // first, learning-db (433 s) after it, the E2E after both.
    { id: 'g1-full-tree', ci: 'G2.1: G1 checks on the PR range', needs: [], steps: [n(['scripts/qa/gate-commit.mjs', '--range', `${base}..HEAD`, '--no-tsc', '--no-lint'])] },
    { id: 'audit', ci: 'G2.6: npm audit --omit=dev high/critical (named, expiring exceptions only)', needs: [], steps: [n(['scripts/qa/audit-gate.mjs'])] },
    // Dependency guide 5 (docs/security/README.md): fixable HIGH/CRITICAL in any lockfile block the push; trivy missing = exit 2.
    { id: 'trivy', ci: '(helyi) trivy fs HIGH/CRITICAL --ignore-unfixed (scripts/security/trivy-gate.mjs)', needs: [], steps: [n(['scripts/security/trivy-gate.mjs'])] },
    { id: 'overrides', ci: '(helyi) npm overrides inventory (scripts/security/overrides-audit.mjs)', needs: [], steps: [n(['--test', 'scripts/security/security.test.mjs']), n(['scripts/security/overrides-audit.mjs'])] },
    { id: 'secrets', ci: 'secret scan (gitleaks) on the PR commits', needs: [], steps: [{ cmd: 'gitleaks', args: ['git', '--log-opts', `${base}..HEAD`, '--redact', '--no-banner'], cwd: 'root' }] },
    { id: 'unit-tests', ci: 'Unit Tests', needs: ['typecheck'], heavy: true, steps: [n(['--import', 'tsx', '--test', 'tests/*.test.ts'], 'source')] },
    // Owner decision 2026-12-02: 600 s budget; E2E-REPO-ZAR (12-03): under the REPO lock, not the machine-wide nehez.sh lock.
    { id: 'learning-db', ci: 'DB integrációs tesztek', needs: ['typecheck'], after: ['unit-tests'], heavy: true, steps: [repoLocked([NODE, '--import', 'tsx', 'scripts/run-learning-db-tests.ts'], 'source')] },
    { id: 'native-arch', ci: 'Natív futás (Windows x64)', needs: [], steps: [
      n(['-e', "if (process.platform !== 'win32' || process.arch !== 'x64') process.exit(1); console.log(process.platform, process.arch)"], 'source'),
      n(['scripts/check-native-arch.mjs'], 'source'),
    ] },
    { id: 'build', ci: 'Build (E2E / natív)', needs: ['typecheck'], heavy: true, steps: [
      { shell: 'npm run build', cwd: 'source', env: { NODE_ENV: 'production' } },
    ] },
    // E2E-LOCAL-MODEL-USE S8: the deterministic runner (host lock, free port, 30 min limit, retries 1, flaky = FAIL).
    { id: 'e2e', ci: 'E2E rész 1–6 + Playwright E2E számláló (gate:e2e)', needs: ['build'], after: ['learning-db', 'unit-tests'], steps: [
      // E2E-PR-ERINTETT: `--e2e-erintett` (the PR chain) → only the affected specs + smoke; default = full (merge-one G4.3).
      n(['scripts/qa/gate-e2e.mjs', '--workers', String(o.workers || 4), ...(o.e2eErintett ? ['--erintett'] : [])]),
    ] },
    { id: 'e2e-kiegeszito', ci: 'E2E rész (kiegeszito) (gate:e2e --extra)', needs: ['e2e'], steps: [n(['scripts/qa/gate-e2e.mjs', '--extra'])] },
  ]);
}

// FULL-FAILFAST: measured median of the PASS runs (s; 405 gate:full / gate:gyors run records in D:/tmp/ci-local and
// D:/tmp/*-gyors, 2026-12-09). The plan order is the start priority of runDag.
export const MEASURED_MEDIAN_S = { hygiene: 0.1, 'g1-full-tree': 0.2, secrets: 0.5, 'native-arch': 1.1, audit: 2.2, lint: 10.7, 'lint-ratchet': 20.7,
  'three-phase': 49.2, typecheck: 54.0, build: 34.6, 'unit-tests': 171.7, 'learning-db': 433.4, e2e: 978.7, 'e2e-kiegeszito': 364.7 };

/** Legs without dependencies first (cheapest first), then the dependent legs: the shortest ready one next (topological order). */
export function orderByMeasured(plan, median = MEASURED_MEDIAN_S) {
  const cost = (j) => median[j.id] ?? Number.MAX_SAFE_INTEGER;
  const deps = (j) => [...j.needs, ...(j.after || [])].filter((d) => plan.some((x) => x.id === d));
  const free = plan.filter((j) => !deps(j).length).sort((a, b) => cost(a) - cost(b));
  const out = [...free];
  const left = plan.filter((j) => deps(j).length);
  while (left.length) {
    const ready = left.filter((j) => deps(j).every((d) => out.some((x) => x.id === d)));
    const next = (ready.length ? ready : left).reduce((a, b) => (cost(b) < cost(a) ? b : a));
    out.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return out;
}

export const NOT_RUN = 'NOT RUN';

/**
 * Dependency-graph scheduler: at most `limit` jobs at once; a failed/skipped `needs` job skips its dependents (transitively);
 * `after` only orders (waits for the job to finish, whatever its result).
 * FULL-FAILFAST (`failFast: true`, the gate:full default): after the first FAIL no job starts — every pending job that is not a
 * dependent of the failure is NOT RUN; running jobs get `signal` aborted, finish their current step and start no new one (a job
 * returns NOT_RUN when it stopped before its last step). Nothing is killed mid-step: the steps' own cleanup (Postgres container,
 * E2E lock / port / process tree) must run.
 */
export async function runDag(jobs, { limit = 4, onDone = () => {}, failFast = false } = {}) {
  const results = {};
  const pending = new Map(jobs.map((j) => [j.id, j]));
  const running = new Map();
  const stop = new AbortController();
  let firstFail = null;
  const settle = (id, r) => { results[id] = r; pending.delete(id); onDone(id, r); };
  for (;;) {
    for (let changed = true; changed;) {
      changed = false;
      for (const [id, j] of pending) {
        const bad = j.needs.find((d) => results[d] && (['FAIL', 'ENV-HANG', 'SKIP'].includes(results[d].status)));
        const notRun = j.needs.find((d) => results[d]?.status === NOT_RUN);
        if (bad) settle(id, { status: 'SKIP', ms: 0, reason: `needs ${bad}` });
        else if (notRun) settle(id, { status: NOT_RUN, ms: 0, reason: `needs ${notRun} (${NOT_RUN})` });
        else continue;
        changed = true;
      }
    }
    if (firstFail) for (const id of [...pending.keys()]) settle(id, { status: NOT_RUN, ms: 0, reason: `fail-fast: ${firstFail} ${results[firstFail].status} (--all-legs runs every leg)` });
    for (const [id, j] of pending) {
      if (running.size >= limit) break;
      if (!j.needs.every((d) => results[d]?.status === 'PASS')) continue;
      if (!(j.after || []).every((d) => results[d] || !jobs.some((x) => x.id === d))) continue;
      pending.delete(id);
      const t0 = Date.now();
      running.set(id, Promise.resolve().then(() => j.run({ signal: stop.signal })).catch(() => false).then((ok) => {
        const status = ok === true ? 'PASS' : ok === NOT_RUN || ok === 'ENV-HANG' ? ok : 'FAIL';
        results[id] = { status, ms: Date.now() - t0, ...(status === NOT_RUN ? { reason: `fail-fast: stopped after ${firstFail} ${results[firstFail].status}` } : {}) };
        running.delete(id);
        if ((status === 'FAIL' || status === 'ENV-HANG') && failFast && !firstFail) { firstFail = id; stop.abort(); }
        onDone(id, results[id]);
      }));
    }
    if (running.size === 0) break;
    await Promise.race(running.values());
  }
  return results;
}

/** Runs the steps in order; a stop signal ends the job BEFORE its next step (the running step is never killed). */
export async function runSteps(steps, { exec, signal } = {}) {
  let exit = 0;
  for (const step of steps) {
    if (signal?.aborted) return { exit, stopped: true };
    const code = await exec(step);
    if (code === ENV_HANG || (code !== 0 && !step.allowFail)) { exit = code || 1; break; }
  }
  return { exit, stopped: false };
}

/** gate:full exit: 0 every leg PASS; 1 a test FAIL; 70 hung job; 2 only environment FAILs (leg exit 2); 75 only no-slot FAILs; else 1. */
export function gateExitCode(jobs) {
  const list = Object.values(jobs || {});
  if (list.length && list.every((j) => j.status === 'PASS')) return 0;
  const failed = list.filter((j) => j.status === 'FAIL');
  if (failed.some((j) => j.exit !== 2 && j.exit !== 75)) return 1;
  if (list.some((j) => j.status === 'ENV-HANG')) return ENV_HANG;
  if (failed.some((j) => j.exit === 2)) return 2;
  if (failed.length) return 75;
  return 1;
}

/** runDag options from the gate:full argv: `--jobs N` (4), `--all-legs` turns fail-fast off. */
export function dagOptions(argv) {
  return { limit: Number(arg(argv, '--jobs', 4)), failFast: !argv.includes('--all-legs') };
}

export function evidence({ sha, tree, branch, base, mode, startedAt, ms, cleanAfter, results, plan = [] }) {
  const jobs = {};
  for (const [id, r] of Object.entries(results)) {
    const p = plan.find((j) => j.id === id);
    jobs[id] = { ...r, ci: p?.ci, steps: p?.steps.map((s) => s.shell || [s.cmd === NODE ? 'node' : s.cmd, ...s.args].join(' ')) };
  }
  const allPass = Object.keys(jobs).length > 0 && Object.values(jobs).every((r) => r.status === 'PASS');
  return { tool: 'qa:ci-local', sha, tree, branch, base, mode, startedAt, ms, cleanAfter, allPass, jobs };
}

export function statusArgs(ev, repo = REPO) {
  if (!ev.allPass || !ev.cleanAfter) return null;
  const n = Object.keys(ev.jobs).length;
  const min = Math.round(ev.ms / 6000) / 10;
  return ['api', `repos/${repo}/statuses/${ev.sha}`, '-f', 'state=success', '-f', 'context=ci-local',
    '-f', `description=qa:ci-local ${ev.mode ?? 'full'}: ${n}/${n} jobs PASS in ${min} min (tree ${String(ev.tree).slice(0, 10)})`];
}

/** G2.5 counts from a Playwright JSON report; flaky or unexpected => block. */
export function e2eStats(report) {
  const st = report.stats || {};
  const r = { passed: st.expected ?? 0, failed: st.unexpected ?? 0, flaky: st.flaky ?? 0, skipped: st.skipped ?? 0 };
  return { ...r, block: r.failed > 0 || r.flaky > 0 };
}

function flakyTests(report) {
  const out = [];
  const walk = (suite, titles) => {
    for (const spec of suite.specs || []) for (const t of spec.tests || []) if (t.status === 'flaky') out.push(`${spec.file} › ${[...titles, spec.title].join(' › ')}`);
    for (const s of suite.suites || []) walk(s, s.title && !/\.(spec|test)\.ts$/.test(s.title) ? [...titles, s.title] : titles);
  };
  for (const s of report.suites || []) walk(s, []);
  return out;
}

/** Failed tests of a Playwright JSON report (status `unexpected`), as `file › title path`. */
export function unexpectedTests(report) {
  const out = [];
  const walk = (suite, titles) => {
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        if (t.status === 'unexpected') out.push({ fajl: `tests/${String(spec.file).replace(/\\/g, '/').replace(/^tests\//, '')}`, cim: [...titles, spec.title].join(' › ') });
      }
    }
    for (const s of suite.suites || []) walk(s, s.title && !/\.(spec|test)\.ts$/.test(s.title) ? [...titles, s.title] : titles);
  };
  for (const s of report.suites || []) walk(s, []);
  return out;
}

/** Copy of a Playwright `--list` JSON without the given (known Windows-only, failed) tests — for the counter check. */
export function withoutTests(list, drop) {
  const copy = JSON.parse(JSON.stringify(list));
  const walk = (suite, titles) => {
    suite.specs = (suite.specs || []).filter((spec) => {
      const fajl = `tests/${String(spec.file).replace(/\\/g, '/').replace(/^tests\//, '')}`;
      const cim = [...titles, spec.title].join(' › ');
      return !drop.some((d) => d.fajl === fajl && d.cim === cim);
    });
    for (const s of suite.suites || []) walk(s, s.title && !/\.(spec|test)\.ts$/.test(s.title) ? [...titles, s.title] : titles);
  };
  for (const s of copy.suites || []) walk(s, []);
  return copy;
}

/** The local e2e job passes iff every failed test is a measured Windows-only difference (scripts/qa/ci-local-platform.json). */
export function e2eVerdict(report, platform) {
  const failed = unexpectedTests(report);
  const known = (platform.tesztek || []);
  const isKnown = (f) => known.some((k) => k.fajl === f.fajl && f.cim.endsWith(k.cim));
  return { failed, unknown: failed.filter((f) => !isKnown(f)), known: failed.filter(isKnown) };
}

export function assertCleanTree(porcelain) {
  if (porcelain.trim()) throw new Error(`A fa nem tiszta (clean tree required) — commitold vagy tedd félre:\n${porcelain.trim().split('\n').slice(0, 10).join('\n')}`);
}

function git(args) {
  // Retried: a concurrent git process in a sibling worktree (shared .git, index.lock) made the final
  // `git status` fail once after a fully green 40-minute run (measured 2026-12-02, run 3) and the evidence was lost.
  for (let attempt = 1; ; attempt += 1) {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    } catch (e) {
      if (attempt >= 5) throw e;
      execFileSync(NODE, ['-e', 'setTimeout(() => {}, 2000)']);
    }
  }
}

const E2E_JOBS = new Set(['e2e', 'e2e-kiegeszito']);

/**
 * Per-job hang guard limits: silence CI_LOCAL_SILENCE_MIN (default 20) — e2e jobs CI_LOCAL_E2E_SILENCE_MIN (default 45: gate:e2e
 * prints only once per part, and a part may run up to its 30 min hard limit; CI-LOCAL-JOB-HANG-OR measured the same) — and
 * wall CI_LOCAL_JOB_WALL_MIN (default 240; measured longest e2e job incl. lock waits 134 min). 0 = off.
 */
export function jobGuardLimits(env = process.env, id = '') {
  const silenceMs = E2E_JOBS.has(id) ? minutesEnv(env, 'CI_LOCAL_E2E_SILENCE_MIN', 45) : minutesEnv(env, 'CI_LOCAL_SILENCE_MIN', 20);
  return { silenceMs, wallMs: minutesEnv(env, 'CI_LOCAL_JOB_WALL_MIN', 240) };
}

/** A hung e2e job has no valid report: drop .gate/e2e-results.json so the known-E2E filter (Hermes ismert-e2e-szuro) cannot
 * judge an older run's report (CI-LOCAL-JOB-HANG-OR). Returns true when a file was removed. */
export function clearStaleE2eReport(id, dir = root) {
  if (!E2E_JOBS.has(id)) return false;
  const f = join(dir, '.gate', 'e2e-results.json');
  if (!existsSync(f)) return false;
  rmSync(f, { force: true });
  return true;
}

/**
 * Runs one step; resolves its exit code. With `guard` (createHangGuard) a step that stays silent / overruns the job's run
 * budget is killed as a tree and resolves ENV_HANG (70).
 */
export function runStep(step, log, baseEnv, { guard, pollMs = 5000 } = {}) {
  return new Promise((res) => {
    if (step.ifNonEmpty) {
      let size = 0;
      try { size = readFileSync(step.ifNonEmpty, 'utf8').trim().length; } catch { size = 0; }
      if (!size) { log.write(`\n$ (skipped: ${step.ifNonEmpty} empty)\n`); return res(0); }
    }
    const cwd = step.cwd === 'source' ? join(root, 'source') : root;
    const env = { ...baseEnv, ...(step.env || {}) };
    const label = step.shell || [step.cmd === NODE ? 'node' : step.cmd, ...step.args].join(' ');
    log.write(`\n$ ${label}\n`);
    const detached = process.platform !== 'win32';
    const child = step.shell
      ? spawn(step.shell, { cwd, env, shell: true, windowsHide: true, detached })
      : spawn(step.cmd, step.args, { cwd, env, windowsHide: true, detached });
    const out = step.stdoutTo ? createWriteStream(step.stdoutTo) : null;
    let settled = false;
    child.stdout.on('data', (d) => { if (!settled) (out ? out.write(d) : log.write(d)); });
    child.stderr.on('data', (d) => { if (!settled) log.write(d); });
    // FULL-FAILFAST: the step settles once. A spawn error (command missing) is an environment FAIL (2); the child's late
    // 'close' after it must not write into the job log the job has already ended (ERR_STREAM_WRITE_AFTER_END crashed the gate).
    const finish = (code) => { if (settled) return; settled = true; if (out) out.end(() => res(code)); else res(code); };
    if (guard) {
      superviseChild(child, { guard, pollMs, log: (l) => log.write(`${l}\n`) }).then(({ code, error }) => {
        const exit = error ? 2 : code;
        log.write(`[exit ${exit}]\n`);
        finish(exit);
      });
      return;
    }
    child.on('error', (e) => { if (!settled) log.write(`spawn error: ${e.message}\n`); finish(2); });
    child.on('close', (code) => {
      if (settled) return;
      log.write(`[exit ${code}]\n`);
      finish(code ?? 1);
    });
  });
}

/** passed / failed / skipped of a node:test log (spec or tap reporter), or the e2e stats file. */
function jobCounts(id, logFile, work) {
  if (id === 'e2e') {
    try { const st = JSON.parse(readFileSync(join(root, '.gate', 'e2e-stats.json'), 'utf8')); return { passed: st.passed, failed: st.failed, flaky: st.flaky, scope: st.scope ?? 'teljes' }; } catch { return undefined; }
  }
  if (id !== 'unit-tests' && id !== 'learning-db') return undefined;
  let text = '';
  try { text = readFileSync(logFile, 'utf8'); } catch { return undefined; }
  const num = (k) => { const m = [...text.matchAll(new RegExp(`^(?:#|ℹ) ${k} (\\d+)`, 'gm'))].pop(); return m ? Number(m[1]) : 0; };
  return { passed: num('pass'), failed: num('fail'), skipped: num('skipped') + num('todo') };
}

function arg(argv, name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
}

async function main(argv) {
  if (argv[0] === 'e2e-stats') {
    let report;
    try { report = JSON.parse(readFileSync(argv[1], 'utf8')); } catch { console.log(`no Playwright JSON report: ${argv[1]}`); return 1; }
    const st = e2eStats(report);
    if (argv[2]) writeFileSync(argv[2], JSON.stringify(st));
    const flaky = flakyTests(report);
    if (flaky.length) {
      mkdirSync(join(root, '.gate'), { recursive: true });
      const lines = flaky.map((f) => `| ${new Date().toISOString()} | E2E flaky (passed on retry) | ${f} | gate:full G2.5 BLOCK — find the root cause, then add a TRAP line |`);
      writeFileSync(join(root, '.gate', 'traps-pending.md'), `${lines.join('\n')}\n`, { flag: 'a' });
    }
    console.log(`e2e: ${st.passed} passed, ${st.failed} failed, ${st.flaky} flaky, ${st.skipped} skipped${st.block ? ' → BLOCK' : ''}${flaky.length ? ' (flaky list: .gate/traps-pending.md)' : ''}`);
    return st.block ? 1 : 0;
  }
  if (argv[0] === 'platform-split') {
    const [, listFile, qInv, outInv, outKnown, outList] = argv;
    const list = JSON.parse(readFileSync(listFile, 'utf8'));
    const known = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'ci-local-platform.json'), 'utf8')).tesztek || [];
    const lines = known.map((k) => `${k.fajl.replace(/^tests\//, '')} › ${k.cim}`);
    const base = readFileSync(qInv, 'utf8');
    writeFileSync(outInv, base + lines.map((l) => `${l}\n`).join(''));
    writeFileSync(outKnown, lines.map((l) => `${l}\n`).join(''));
    writeFileSync(outList, JSON.stringify(withoutTests(list, known)));
    console.log(`platform-split: ${known.length} known Windows-only test(s) run non-blocking in e2e-kiegeszito`);
    return 0;
  }
  if (argv[0] === 'e2e-verdict') {
    let report;
    try { report = JSON.parse(readFileSync(argv[1], 'utf8')); } catch { console.log(`no Playwright JSON report: ${argv[1]}`); return 1; }
    const v = e2eVerdict(report, JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'ci-local-platform.json'), 'utf8')));
    for (const f of v.known) console.log(`KNOWN-WINDOWS ${f.fajl} › ${f.cim}`);
    for (const f of v.unknown) console.log(`FAIL ${f.fajl} › ${f.cim}`);
    console.log(`e2e verdict: ${v.failed.length} failed, ${v.known.length} known Windows-only, ${v.unknown.length} blocking`);
    if (argv[2] && argv[3]) writeFileSync(argv[3], JSON.stringify(withoutTests(JSON.parse(readFileSync(argv[2], 'utf8')), v.known)));
    return v.unknown.length ? 1 : 0;
  }
  const t0 = Date.now();
  assertCleanTree(git(['status', '--porcelain']));
  if (!argv.includes('--no-fix')) {
    // eslint --fix on the changed files first (auto-fixable rules only); a fix must be committed before the evidence run.
    const mb = git(['merge-base', 'origin/main', 'HEAD']);
    const files = git(['diff', '--name-only', '--diff-filter=ACMR', `${mb}...HEAD`]).split(/\r?\n/).filter(Boolean);
    execFileSync(NODE, [join(root, 'scripts', 'qa', 'eslint-ratchet.mjs'), 'fix', ...files], { cwd: root, stdio: 'inherit' });
    const after = git(['status', '--porcelain']);
    if (after) {
      console.log(`eslint --fix módosította a változott fájlokat — nézd át, commitold, és futtasd újra:\n${after}`);
      return 3;
    }
  }
  const sha = git(['rev-parse', 'HEAD']);
  const tree = git(['rev-parse', 'HEAD^{tree}']);
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const base = git(['merge-base', 'origin/main', 'HEAD']);
  const outDir = resolve(arg(argv, '--out-dir', process.platform === 'win32' ? 'D:/tmp/ci-local' : join(tmpdir(), 'ci-local')));
  const work = join(outDir, sha);
  mkdirSync(join(work, 'reports'), { recursive: true });
  const mode = 'full'; // G2: always the full local suite (no docs-only shortcut)
  let plan = buildPlan({ mode, workers: Number(arg(argv, '--workers', 4)), base, work, e2eErintett: argv.includes('--e2e-erintett') });
  const only = arg(argv, '--only');
  if (only) {
    const keep = new Set(only.split(','));
    plan = plan.filter((j) => keep.has(j.id)).map((j) => ({ ...j, needs: j.needs.filter((d) => keep.has(d)), after: (j.after || []).filter((d) => keep.has(d)) }));
  }
  const baseEnv = { ...process.env };
  delete baseEnv.DATABASE_URL;
  delete baseEnv.PLAYWRIGHT_BROWSERS_PATH;
  console.log(`qa:ci-local ${sha.slice(0, 10)} tree ${tree.slice(0, 10)} (${branch}) mode=${mode} jobs=${plan.length} → ${work}`);
  const extra = {};
  const slotPolicy = plan.some((j) => j.heavy) ? nehezSlotPolicy({ env: baseEnv }) : { take: false, reason: 'no heavy job' };
  console.log(`ci-local: heavy jobs (${plan.filter((j) => j.heavy).map((j) => j.id).join(', ') || '—'}): ${slotPolicy.reason}`);
  const jobs = plan.map((j) => ({ ...j, run: async ({ signal } = {}) => {
    const logFile = join(work, `${j.id}.log`);
    const log = createWriteStream(logFile);
    let exit = 0;
    let stopped = false;
    const steps = async (env) => {
      const guard = createHangGuard(jobGuardLimits(env, j.id));
      const r = await runSteps(j.steps, { signal, exec: (step) => runStep(step, log, env, { guard }) });
      ({ exit, stopped } = r);
      if (stopped) log.write(`\nci-local ${j.id}: fail-fast stop — the remaining steps were not started\n`);
      return exit === 0 && !stopped;
    };
    if (j.heavy) {
      let refused = null;
      const ok = await withNehezSlot(steps, { env: baseEnv, take: slotPolicy.take, reason: slotPolicy.reason, id: j.id, signal, onRefuse: (c) => { refused = c; },
        log: (l) => { console.log(l); log.write(`${l}\n`); } });
      if (!ok && exit === 0 && !stopped) {
        if (refused === 'aborted') stopped = true; // fail-fast stopped the slot wait
        else exit = refused ?? 2; // 75: no slot within the wait budget; 2: environment
      }
    } else await steps(baseEnv);
    await new Promise((r) => log.end(r));
    if (exit === ENV_HANG) {
      clearStaleE2eReport(j.id);
      extra[j.id] = { exit };
      return 'ENV-HANG';
    }
    extra[j.id] = { exit, counts: stopped ? undefined : jobCounts(j.id, logFile, work) };
    return stopped ? NOT_RUN : exit === 0;
  } }));
  const dag = dagOptions(argv);
  console.log(`ci-local: ${dag.failFast ? 'fail-fast (the first FAIL stops the run; --all-legs runs every leg)' : '--all-legs: every leg runs'}`);
  const results = await runDag(jobs, { ...dag, onDone: (id, r) => {
    console.log(`${r.status.padEnd(4)} ${id.padEnd(15)} ${(r.ms / 1000).toFixed(1).padStart(7)} s${r.reason ? ` (${r.reason})` : ''}`);
  } });
  const cleanAfter = git(['status', '--porcelain']) === '' && git(['rev-parse', 'HEAD']) === sha && git(['rev-parse', 'HEAD^{tree}']) === tree;
  const ev = evidence({ sha, tree, branch, base, mode, startedAt: new Date(t0).toISOString(), ms: Date.now() - t0, cleanAfter, results,
    plan: plan.map((j) => ({ ...j, steps: j.steps.map((s) => ({ ...s, args: s.args?.map((a) => String(a)) })) })) });
  ev.logs = work;
  const file = join(outDir, `${sha}.json`);
  writeFileSync(file, `${JSON.stringify(ev, null, 2)}\n`);
  // Run record for `npm run gate:evidence` (E1): per job status, exit, ms, command and counts; digest-sealed.
  const record = { tool: 'gate:full', sha, tree, base, startedAt: ev.startedAt, finishedAt: new Date().toISOString(), cleanAfter, only: only || null, jobs: {} };
  for (const [id, r] of Object.entries(results)) {
    record.jobs[id] = { status: r.status, exit: r.status === 'SKIP' || r.status === NOT_RUN ? 1 : (extra[id]?.exit ?? (r.status === 'PASS' ? 0 : 1)), ms: r.ms, cmd: (ev.jobs[id]?.steps || []).join(' && '), counts: extra[id]?.counts };
  }
  record.run_digest = digest(record);
  mkdirSync(join(root, '.gate'), { recursive: true });
  writeFileSync(join(root, '.gate', 'full-run.json'), `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${ev.allPass ? 'ZÖLD' : 'PIROS'}: ${(ev.ms / 60000).toFixed(1)} perc, cleanAfter=${cleanAfter} → ${file}`);
  const sArgs = statusArgs(ev);
  if (sArgs && !argv.includes('--no-status') && !only) {
    try {
      execFileSync('gh', sArgs, { stdio: 'ignore' });
      console.log(`commit status ci-local=success → ${sha.slice(0, 10)}`);
    } catch {
      console.log('commit status NOT posted (gh api failed — is the commit pushed?)');
    }
  }
  const code = gateExitCode(record.jobs);
  const notRun = Object.values(results).filter((r) => r.status === NOT_RUN).length;
  if (notRun) console.log(`fail-fast: ${notRun} leg(s) NOT RUN — missing evidence, not PASS (--all-legs runs every leg)`);
  console.log(`gate:full exit ${code} (0 PASS, 1 test FAIL, 2 environment FAIL, 70 hung job, 75 no nehez.sh slot in time)`);
  return code;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 2; });
}
