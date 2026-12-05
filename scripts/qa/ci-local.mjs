#!/usr/bin/env node
// GH-COST-GUARD G2 = `npm run gate:full` (docs/specs/2026-12-02-gh-g1g2-kapuk.md; origin: docs/specs/2026-12-02-ci-local.md): runs the local equivalent of every ci.yml job on this machine,
// independent jobs in parallel (dependency graph), prints PASS/FAIL + time per job, and binds the evidence to the commit
// SHA and the tree hash. Posts the `ci-local` commit status only when every job passed on a clean, unchanged tree.
//
//   npm run gate:full [-- --jobs 4] [--workers 6] [--no-fix] [--no-status] [--out-dir D:/tmp/ci-local] [--only a,b]
// Run record: .gate/full-run.json (+ D:/tmp/ci-local/<sha>.json); `npm run gate:evidence` turns it into .gate/evidence.json (E1).
import { execFileSync, spawn } from 'node:child_process';
// CI-LOCAL-JOB-HANG-OR: per-step output-silence guard (own module — fix/e2e-repo-zar edits the rest of this file).
import { dropStaleE2eReport as dropE2eReport, hangLimitMs, treeSpawnOptions, watchSilence } from './lib/hang-guard.mjs';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from './gate-evidence.mjs';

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
const NEHEZ_SH = process.env.NEHEZ_SH || 'D:/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh';
const GIT_BASH = 'C:/Program Files/Git/bin/bash.exe';

/** A step that holds the machine-wide nehez.sh lock exclusively (NEHEZ_KIZAR=1); plain run where nehez.sh is absent. */
export function heavyExclusive(cmdArgs, cwd) {
  if (process.env.GATE_E2E_NO_NEHEZ === '1' || !existsSync(NEHEZ_SH)) return { cmd: cmdArgs[0], args: cmdArgs.slice(1), cwd };
  return { cmd: process.platform === 'win32' && existsSync(GIT_BASH) ? GIT_BASH : 'bash', args: [NEHEZ_SH, ...cmdArgs], cwd, env: { NEHEZ_KIZAR: '1' } };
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
  return [
    threePhase,
    hygiene,
    { id: 'typecheck', ci: 'Lint & Typecheck (tsc)', needs: [], steps: [
      n(['node_modules/typescript/bin/tsc', '--noEmit'], 'source'),
      n(['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.test.json'], 'source'),
    ] },
    { id: 'lint', ci: 'Lint & Typecheck (eslint)', needs: [], steps: [n(['node_modules/eslint/bin/eslint.js', 'client/src', 'server', '--max-warnings', '0'], 'source')] },
    // Owner 2026-12-02: the local gate also watches the warnings outside the enforced scope — they may only go down.
    { id: 'lint-ratchet', ci: '(helyi) ESLint-racsni a teljes source/-ra', needs: [], steps: [n(['scripts/qa/eslint-ratchet.mjs', 'check'])] },
    // learning-db has a fixed 480 s budget in its harness (measured: 310 s alone, timed out at 494 s next to unit + e2e):
    // the heavy unit and E2E jobs start only `after` it finished (ordering, not success).
    { id: 'g1-full-tree', ci: 'G2.1: G1 checks on the PR range', needs: [], steps: [n(['scripts/qa/gate-commit.mjs', '--range', `${base}..HEAD`, '--no-tsc', '--no-lint'])] },
    { id: 'audit', ci: 'G2.6: npm audit --omit=dev high/critical (named, expiring exceptions only)', needs: [], steps: [n(['scripts/qa/audit-gate.mjs'])] },
    { id: 'secrets', ci: 'secret scan (gitleaks) on the PR commits', needs: [], steps: [{ cmd: 'gitleaks', args: ['git', '--log-opts', `${base}..HEAD`, '--redact', '--no-banner'], cwd: 'root' }] },
    { id: 'unit-tests', ci: 'Unit Tests', needs: ['typecheck'], after: ['learning-db'], steps: [n(['--import', 'tsx', '--test', 'tests/*.test.ts'], 'source')] },
    // Owner decision 2026-12-02: 600 s budget, under the EXCLUSIVE nehez.sh lock (measured 483.8 s timeout on a loaded host).
    { id: 'learning-db', ci: 'DB integrációs tesztek', needs: ['typecheck'], steps: [heavyExclusive([NODE, '--import', 'tsx', 'scripts/run-learning-db-tests.ts'], 'source')] },
    { id: 'native-arch', ci: 'Natív futás (Windows x64)', needs: [], steps: [
      n(['-e', "if (process.platform !== 'win32' || process.arch !== 'x64') process.exit(1); console.log(process.platform, process.arch)"], 'source'),
      n(['scripts/check-native-arch.mjs'], 'source'),
    ] },
    { id: 'build', ci: 'Build (E2E / natív)', needs: ['typecheck'], steps: [
      { shell: 'npm run build', cwd: 'source', env: { NODE_ENV: 'production' } },
    ] },
    // E2E-LOCAL-MODEL-USE S8: the deterministic runner (host lock, free port, 30 min limit, retries 1, flaky = FAIL).
    { id: 'e2e', ci: 'E2E rész 1–6 + Playwright E2E számláló (gate:e2e)', needs: ['build'], after: ['learning-db', 'unit-tests'], steps: [
      n(['scripts/qa/gate-e2e.mjs', '--workers', String(o.workers || 4)]),
    ] },
    { id: 'e2e-kiegeszito', ci: 'E2E rész (kiegeszito) (gate:e2e --extra)', needs: ['e2e'], steps: [n(['scripts/qa/gate-e2e.mjs', '--extra'])] },
  ];
}

/**
 * Dependency-graph scheduler: at most `limit` jobs at once; a failed/skipped `needs` job skips its dependents;
 * `after` only orders (waits for the job to finish, whatever its result).
 */
export async function runDag(jobs, { limit = 4, onDone = () => {} } = {}) {
  const results = {};
  const pending = new Map(jobs.map((j) => [j.id, j]));
  const running = new Map();
  for (;;) {
    for (const [id, j] of pending) {
      const bad = j.needs.find((d) => results[d] && results[d].status !== 'PASS');
      if (bad) {
        results[id] = { status: 'SKIP', ms: 0, reason: `needs ${bad}` };
        pending.delete(id);
        onDone(id, results[id]);
      }
    }
    for (const [id, j] of pending) {
      if (running.size >= limit) break;
      if (!j.needs.every((d) => results[d]?.status === 'PASS')) continue;
      if (!(j.after || []).every((d) => results[d] || !jobs.some((x) => x.id === d))) continue;
      pending.delete(id);
      const t0 = Date.now();
      running.set(id, Promise.resolve().then(() => j.run()).catch(() => false).then((ok) => {
        results[id] = { status: ok ? 'PASS' : 'FAIL', ms: Date.now() - t0 };
        running.delete(id);
        onDone(id, results[id]);
      }));
    }
    if (running.size === 0) break;
    await Promise.race(running.values());
  }
  return results;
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

/** CI-LOCAL-JOB-HANG-OR: HANG reason per job id (set by runStep when a step was killed for silence). */
export const jobHangs = new Map();

/** Every step gets its job id and the job's silence limit (hangLimitMs: e2e 45 min, others 20 min, env-overridable). */
export function withHangLimits(plan, env = process.env) {
  return plan.map((j) => ({ ...j, steps: j.steps.map((s) => ({ ...s, job: j.id, hangMs: hangLimitMs(j.id, env) })) }));
}

/** The summary line of a hung job (`FAIL <job> HANG: no output for N min`), or null. */
export function hangSummary(id) {
  return jobHangs.has(id) ? `FAIL ${id} ${jobHangs.get(id)}` : null;
}

/** An E2E job HANG leaves no valid report: drop a stale one so the chain's known-E2E filter cannot reuse it. */
export function dropStaleE2eReport(id, gateDir = join(root, '.gate')) {
  return dropE2eReport(id, gateDir);
}

export function runStep(step, log, baseEnv) {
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
    const child = step.shell
      ? spawn(step.shell, { cwd, env, shell: true, windowsHide: true, ...treeSpawnOptions() })
      : spawn(step.cmd, step.args, { cwd, env, windowsHide: true, ...treeSpawnOptions() });
    const guard = step.hangMs ? watchSilence(child, { limitMs: step.hangMs, onHang: (reason) => {
      if (step.job) jobHangs.set(step.job, reason);
      log.write(`\n${reason} — killing the process tree of pid ${child.pid}\n`);
    } }) : null;
    const out = step.stdoutTo ? createWriteStream(step.stdoutTo) : null;
    child.stdout.on('data', (d) => (out ? out.write(d) : log.write(d)));
    child.stderr.on('data', (d) => log.write(d));
    child.on('error', (e) => { guard?.stop(); log.write(`spawn error: ${e.message}\n`); res(1); });
    child.on('close', (code) => {
      guard?.stop();
      const rc = guard?.hung() ? 124 : (code ?? 1); // a killed hung step never counts as success
      log.write(`[exit ${code}]${guard?.hung() ? ' HANG' : ''}\n`);
      if (out) out.end(() => res(rc)); else res(rc);
    });
  });
}

/** passed / failed / skipped of a node:test log (spec or tap reporter), or the e2e stats file. */
function jobCounts(id, logFile, work) {
  if (id === 'e2e') {
    try { const st = JSON.parse(readFileSync(join(root, '.gate', 'e2e-stats.json'), 'utf8')); return { passed: st.passed, failed: st.failed, flaky: st.flaky }; } catch { return undefined; }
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
  let plan = buildPlan({ mode, workers: Number(arg(argv, '--workers', 4)), base, work });
  const only = arg(argv, '--only');
  if (only) {
    const keep = new Set(only.split(','));
    plan = plan.filter((j) => keep.has(j.id)).map((j) => ({ ...j, needs: j.needs.filter((d) => keep.has(d)), after: (j.after || []).filter((d) => keep.has(d)) }));
  }
  plan = withHangLimits(plan); // CI-LOCAL-JOB-HANG-OR
  const baseEnv = { ...process.env };
  delete baseEnv.DATABASE_URL;
  delete baseEnv.PLAYWRIGHT_BROWSERS_PATH;
  console.log(`qa:ci-local ${sha.slice(0, 10)} tree ${tree.slice(0, 10)} (${branch}) mode=${mode} jobs=${plan.length} → ${work}`);
  const extra = {};
  const jobs = plan.map((j) => ({ ...j, run: async () => {
    const logFile = join(work, `${j.id}.log`);
    const log = createWriteStream(logFile);
    let exit = 0;
    for (const step of j.steps) {
      const code = await runStep(step, log, baseEnv);
      if (code !== 0 && !step.allowFail) { exit = code || 1; break; }
    }
    await new Promise((r) => log.end(r));
    extra[j.id] = { exit, counts: jobCounts(j.id, logFile, work) };
    return exit === 0;
  } }));
  const results = await runDag(jobs, { limit: Number(arg(argv, '--jobs', 4)), onDone: (id, r) => {
    if (jobHangs.has(id) && r.status === 'FAIL') { r.reason = jobHangs.get(id); dropStaleE2eReport(id); }
    console.log(`${r.status.padEnd(4)} ${id.padEnd(15)} ${(r.ms / 1000).toFixed(1).padStart(7)} s${r.reason ? ` (${r.reason})` : ''}`);
    if (r.status === 'FAIL' && jobHangs.has(id)) console.log(hangSummary(id));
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
    record.jobs[id] = { status: r.status, exit: r.status === 'SKIP' ? 1 : (extra[id]?.exit ?? (r.status === 'PASS' ? 0 : 1)), ms: r.ms, cmd: (ev.jobs[id]?.steps || []).join(' && '), counts: extra[id]?.counts };
    if (r.status === 'FAIL' && jobHangs.has(id)) Object.assign(record.jobs[id], { hang: true, reason: jobHangs.get(id) });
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
  return ev.allPass ? 0 : 1;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 2; });
}
