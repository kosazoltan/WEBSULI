#!/usr/bin/env node
// E2E-LOCAL-MODEL-USE S8 runner = `npm run gate:e2e` (deterministic, no LLM; docs/specs/2026-12-02-gh-g1g2-kapuk.md).
//  - REPO lock `e2e-<repo-slug>.lock` in the OS temp dir (scripts/qa/repo-lock.mjs; E2E spec 1.2.0 S6, E2E-REPO-ZAR): max 1
//    E2E per repo, other repos run in parallel; stale = dead pid or no heartbeat for 45 min.
//  - E2E-UNIT-NEM-FED (owner 2026-12-05): besides the repo lock, the machine-wide nehez.sh lock is held EXCLUSIVELY
//    (NEHEZ_KIZAR=1) — heavy CPU steps under nehez.sh (unit suite, tsc, build) and the E2E never overlap. Per-run flag file.
//  - worker count = min(configured, S6.7 resource budget); low RAM / busy CPU → 1 worker + RESOURCE_LIMITED log line.
//  - free port per run (the harness passes WEBSULI_E2E_PORT to playwright.config.ts webServer/baseURL), 30 min hard limit,
//    the whole process tree is killed on exit / failure / timeout, retries 1, forbidOnly (config).
//  - .gate/e2e-results.json (json reporter), .gate/e2e-summary.txt (≤ 200 lines), .gate/e2e-stats.json (for E1 "e2e").
//  - exit 0 = PASS, 1 = test FAIL (flaky too), 2 = environment FAIL (port, browser, docker, OOM, no report).
//   node scripts/qa/gate-e2e.mjs [--workers N]   the full non-quarantined list (normal + heavy groups, weighted parts) + counter
//   node scripts/qa/gate-e2e.mjs --extra                the kiegeszito configs (blocking) + known/quarantine runs (not)
//   node scripts/qa/gate-e2e.mjs --erintett             PR scope (E2E-PR-ERINTETT-SPECEK, owner 2026-12-04 12:50): only the specs
//     scripts/qa/e2e-erintett.mjs selects for origin/main...HEAD (+ smoke); same lock, same FAIL/flaky rule (S7.3); global
//     change or selection error → the full list; docs-only → no browser, exit 0. `.gate/e2e-scope.json` + stats `scope`.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireOrInheritRepoLock, currentBudget, killTree, lockContentFor, lockInheritance, lockPath, lockState, pidAlive, repoSlug, STALE_MS, waitMinutes } from './repo-lock.mjs';
import { runsInsideNehez } from './proc-tree.mjs';
import { ENV_HANG, minutesEnv, RUN_START_MARK, RUN_WAIT_MARK, superviseChild } from './hang-guard.mjs';
import { erintettParts, selectFromGit, testFilter } from './e2e-erintett.mjs';
import { flattenTests, partition } from './e2e-shards.mjs';

export { erintettParts };

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = join(root, 'source');
const gate = join(root, '.gate');
export const LOCK = lockPath(repoSlug(root));
export { lockState, STALE_MS };
export const HARD_LIMIT_MS = 30 * 60 * 1000;
const ENV_PATTERNS = [/EADDRINUSE/, /Executable doesn't exist/i, /browserType\.launch/i, /heap out of memory/i, /ENOMEM/,
  /Disposable PostgreSQL did not become ready/, /docker.*(not found|cannot connect|error during connect)/i, /Migrations failed/, /E2E seed failed/];

/** `nehez`: this run holds the exclusive nehez.sh lock too — recorded in the lock so only then a child skips asking (#858). */
export function acquireLock({ log = console.log, nehez = false } = {}) {
  return acquireOrInheritRepoLock({ slug: repoSlug(root), worktree: root, repo: 'kosazoltan/WEBSULI', kind: 'e2e', nehez, log });
}

// E2E-UNIT-NEM-FED (owner decision 2026-12-05; measured FLAKE-ADVENT-1205: a full unit suite next to the E2E slowed the tests
// 1.5–13× for ~45 s → 3 flaky): while E2E runs nothing heavy runs under nehez.sh, and vice versa → the machine-wide nehez.sh
// lock (%LOCALAPPDATA%/hermes/cache/websuli-nehez.lock[.N]) is held EXCLUSIVELY (NEHEZ_KIZAR=1 = every slot) for the whole
// gate:e2e, next to the repo lock. Order: nehez (outer) → repo lock (inner): a nehez-wrapped manual test:e2e (one slot, then
// waiting for the repo lock) cannot deadlock with us. gate:e2e must NOT be wrapped in nehez.sh (it would wait for its own
// slot). GATE_E2E_NO_NEHEZ=1 skips it. The flag file is per run (.gate/nehez-held.<pid>.flag): the shared flag let a finishing
// holder delete the next run's flag ("nehez.sh holder exited (0)").
export const NEHEZ_SH = process.env.NEHEZ_SH || 'D:/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh';
const GIT_BASH = 'C:/Program Files/Git/bin/bash.exe';

/** Per-run flag file of the nehez.sh holder (the gate:e2e pid in the name — never shared between runs). */
export function nehezFlag(pid = process.pid, dir = gate) {
  return join(dir, `nehez-held.${pid}.flag`);
}

function readText(file) {
  try { return readFileSync(file, 'utf8'); } catch { return ''; }
}

/** Removes the flag only while it still carries `owner` (`held <holder pid>`); another run's flag is never touched. */
function removeOwnFlag(flag, owner) {
  if (readText(flag) === owner) rmSync(flag, { force: true });
}

/**
 * Spawn options of the nehez.sh holder. POSIX: its own process group (`detached`), so a timed-out wait can kill the whole
 * holder tree (`kill(-pid)`) — without a group the kill missed and the orphan later took a slot (#858). Windows: taskkill /T.
 */
export function holderSpawnOptions({ env, exclusive = true, platform = process.platform }) {
  return { cwd: root, env: { ...env, NEHEZ_KIZAR: exclusive ? '1' : '0' }, stdio: 'ignore', windowsHide: true, detached: platform !== 'win32' };
}

/** The nehez.sh holder child (exported for the real-nehez tests, which track and stop every holder they start — #858). */
export function defaultSpawnHolder({ nehezSh, flag, env, exclusive = true }) {
  // Git for Windows bash explicitly: a bare `bash` from node may resolve to WSL's System32\bash.exe.
  const sh = process.platform === 'win32' && existsSync(GIT_BASH) ? GIT_BASH : 'bash';
  return spawn(sh, [nehezSh, process.execPath, fileURLToPath(import.meta.url), '--hold', flag, String(process.pid)], holderSpawnOptions({ env, exclusive }));
}

/**
 * Takes every nehez.sh slot through a holder child (`--hold`, running inside nehez.sh) and waits until it reports `held`.
 * CI-LOCAL-NEHEZ-HELY: `exclusive: false` takes ONE normal slot (qa:ci-local heavy jobs: unit / tsc / build).
 * @returns {() => void} release (removes our own flag → the holder exits and nehez.sh frees the slots)
 */
export async function holdNehez({ log = console.log, env = process.env, nehezSh = NEHEZ_SH, flag = nehezFlag(), spawnHolder = defaultSpawnHolder,
  waitMs = waitMinutes(env, ['GATE_E2E_LOCK_WAIT_MIN']) * 60e3, pollMs = 1000, kill = killTree, exclusive = true, label = 'gate:e2e', signal } = {}) {
  const what = exclusive ? 'nehez.sh exclusive lock' : 'nehez.sh slot';
  if ((exclusive && env.GATE_E2E_NO_NEHEZ === '1') || !existsSync(nehezSh)) {
    log(`${label}: ${what} skipped (${existsSync(nehezSh) ? 'GATE_E2E_NO_NEHEZ=1' : `${nehezSh} missing`})`);
    return Object.assign(() => {}, { skipped: true });
  }
  mkdirSync(dirname(flag), { recursive: true });
  rmSync(flag, { force: true }); // our own per-run file (a leftover of a dead run with the same pid)
  const holder = spawnHolder({ nehezSh, flag, env, exclusive });
  const t0 = Date.now();
  let logged = t0;
  let owner = '';
  while (!(owner = readText(flag)).startsWith('held')) {
    // FULL-FAILFAST: a stopped wait (gate:full fail-fast) ends like a timed-out one — the waiting holder tree is killed (no
    // orphan nehez.sh) and our flag removed — but it is no failure of its own.
    if (signal?.aborted) {
      kill(holder.pid);
      rmSync(flag, { force: true });
      throw Object.assign(new Error(`${what} wait stopped (fail-fast)`), { aborted: true });
    }
    if (holder.exitCode !== null) throw Object.assign(new Error(`nehez.sh holder exited (${holder.exitCode})`), { env: true });
    if (Date.now() - t0 > waitMs) {
      kill(holder.pid);
      rmSync(flag, { force: true }); // our per-run file: a holder that got the slot just now must not leave it behind
      throw Object.assign(new Error(`${what} not granted in time`), { env: true, lockTimeout: true });
    }
    if (Date.now() - logged > 300e3) { log(`${label}: waiting for the ${what} (${exclusive ? 'heavy steps' : 'an E2E / other heavy steps'} must finish first)`); logged = Date.now(); }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  log(`${label}: ${what} held after ${Math.round((Date.now() - t0) / 1000)} s (${flag})`);
  return () => { removeOwnFlag(flag, owner); setTimeout(() => kill(holder.pid), 5000).unref(); };
}

/**
 * Keeps OUR nehez.sh slots fresh: nehez.sh frees a slot older than NEHEZ_STALE_S (5400 s) even if its holder lives, and a full
 * E2E runs 1.5–3 h. A slot is ours when its `cmd` names our flag file. @returns {number} refreshed slots
 */
export function refreshNehezSlots(flag, { base = process.env.NEHEZ_LOCK || join(process.env.LOCALAPPDATA || '/tmp', 'hermes', 'cache', 'websuli-nehez.lock'),
  slots = Number(process.env.NEHEZ_SLOTS || 2), now = Date.now } = {}) {
  let n = 0;
  for (let i = 1; i <= slots; i++) {
    const dir = i === 1 ? base : `${base}.${i}`;
    if (!readText(join(dir, 'cmd')).includes(flag)) continue;
    try { writeFileSync(join(dir, 'start'), `${Math.floor(now() / 1000)}\n`); n++; } catch { /* slot just released */ }
  }
  return n;
}

/**
 * `--hold <flag> <parent pid>`: runs inside nehez.sh; holds the slots until our flag is removed (or taken over by another
 * holder) or the parent dies. Deletes the flag only while it is still ours.
 */
export async function hold(flag, parent, { pid = process.pid, isAlive = pidAlive, sleep = () => new Promise((r) => setTimeout(r, 2000)),
  refresh = () => refreshNehezSlots(flag), refreshMs = 60e3 } = {}) {
  const owner = `held ${pid}`;
  writeFileSync(flag, owner);
  let refreshed = 0;
  while (readText(flag) === owner && isAlive(Number(parent))) {
    if (Date.now() - refreshed >= refreshMs) { refresh(); refreshed = Date.now(); }
    await sleep();
  }
  removeOwnFlag(flag, owner);
  return 0;
}

/**
 * True when this run inherits the repo lock from a live holder that ALSO holds the exclusive nehez.sh lock (`nehez: true`).
 * A `repo-lock run` holder has the repo lock only — under it gate:e2e still asks for the nehez lock (#858).
 */
export function nehezInherited({ env = process.env, content = lockContentFor({ slug: repoSlug(root), env }) } = {}) {
  return lockInheritance({ env, content }).nehez;
}

function inheritsRepoLock() {
  return nehezInherited();
}

/**
 * The exclusive nehez.sh lock for gate:e2e. Inside a nehez.sh slot it stops at once (environment error): the exclusive lock
 * would wait for its own slot until the wait limit (#858: a nehez-wrapped gate:full). Unknown ancestry → asks as before.
 */
export async function gateNehez({ env = process.env, nehezSh = NEHEZ_SH, insideNehez = () => runsInsideNehez(), hold = holdNehez, log = console.log } = {}) {
  if (env.GATE_E2E_NO_NEHEZ !== '1' && existsSync(nehezSh)) {
    const inside = insideNehez();
    if (inside === true) {
      throw Object.assign(new Error('gate:e2e runs inside a nehez.sh slot — its exclusive nehez.sh lock would wait for that very slot; run gate:e2e / gate:full without the nehez.sh wrapper'), { env: true });
    }
    if (inside === null) log('gate:e2e: nehez.sh ancestry unknown (process table unreadable) — asking for the exclusive lock as usual');
  }
  if (env.GATE_E2E_NO_NEHEZ === '1') return hold({ env, log, nehezSh, exclusive: true }); // holdNehez logs + skips it
  return hold({ env, log, nehezSh, exclusive: e2eNehezExclusive(env) });
}

/**
 * E2E-PARHUZAMOS (owner 2026-12-14 #399, docs/specs/2026-12-14-e2e-parhuzamos.md): 2–3 chains run side by side, so an E2E
 * takes ONE normal nehez.sh slot; `E2E_NEHEZ_KIZAR=1` restores the 12-05 exclusive lock (E2E-UNIT-NEM-FED).
 */
export function e2eNehezExclusive(env = process.env) { return env.E2E_NEHEZ_KIZAR === '1'; }

/**
 * Both locks for one gate:e2e run: nehez.sh exclusive (outer), then the repo lock (inner). `lockedAt` is taken after BOTH
 * (extraDeadline(lockedAt): waiting for either lock never eats the 30 min --extra limit).
 */
export async function acquireE2eLocks({ nehez = gateNehez, repo = acquireLock, inheritedRun = inheritsRepoLock, now = Date.now } = {}) {
  const inherited = inheritedRun();
  const releaseNehez = inherited ? () => {} : await nehez();
  let release;
  try { release = await repo({ nehez: inherited || !releaseNehez.skipped }); } catch (e) { releaseNehez(); throw e; }
  return { release, releaseNehez, lockedAt: now() };
}

/** The harness's own disposable Postgres containers (by name, from its log) — stopped by name if a kill skipped its cleanup. */
export function harnessContainers(out) {
  return [...new Set([...String(out).matchAll(/Disposable PostgreSQL 17 ready: container (websuli-e2e-[0-9a-f]+)/g)].map((m) => m[1]))];
}

function stopOwnContainers(out) {
  for (const name of harnessContainers(out)) {
    try { execFileSync(process.platform === 'win32' ? 'docker.exe' : 'docker', ['stop', '--time', '2', name], { stdio: 'ignore' }); } catch { /* already gone */ }
  }
}

/** IDOKERET-LOGRASOR S3: an E2E part silent this long is hung (GATE_E2E_SILENCE_MIN, default 20; 0 = off). */
export function silenceLimitMs(env = process.env) {
  return minutesEnv(env, 'GATE_E2E_SILENCE_MIN', 20);
}

/**
 * Run one child with the hard limit (from the child start, i.e. after the locks) and the silence guard; resolves
 * {code, timedOut, hang, out}. hang = 'silence' → the tree was killed for lack of output (ENV-HANG, not a test FAIL).
 */
export function runChild(args, env, limitMs, logFile, { silenceMs = silenceLimitMs(env), pollMs = 5000, stopContainers = stopOwnContainers } = {}) {
  return new Promise((res) => {
    const child = spawn(process.execPath, args, { cwd: source, env, windowsHide: true, detached: process.platform !== 'win32' });
    let out = '';
    const write = (d) => { out += d; if (out.length > 4e6) out = out.slice(-2e6); writeFileSync(logFile, d, { flag: 'a' }); };
    const onExit = () => killTree(child.pid);
    process.once('exit', onExit);
    const onSig = () => { onExit(); process.exit(2); };
    process.once('SIGINT', onSig);
    process.once('SIGTERM', onSig);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, limitMs);
    superviseChild(child, { silenceMs, pollMs, onData: write, log: (l) => { console.log(`gate:e2e ${l}`); write(`${l}\n`); } }).then(({ code, hang, error }) => {
      clearTimeout(timer);
      killTree(child.pid);
      if (timedOut || hang || code !== 0) stopContainers(out);
      process.removeListener('exit', onExit);
      process.removeListener('SIGINT', onSig);
      process.removeListener('SIGTERM', onSig);
      res({ code: error ? 2 : hang ? ENV_HANG : (code ?? 1), timedOut, hang, out: error ? String(error) : out });
    });
  });
}

/** Windows-only exemptions must carry `lejarat` (YYYY-MM-DD, ≤ mert + 30 days); expired or missing → blocking. */
export function expiredExemptions(list, today = new Date().toISOString().slice(0, 10)) {
  return list.filter((k) => !/^\d{4}-\d{2}-\d{2}$/.test(k.lejarat || '') || k.lejarat < today
    || Date.parse(k.lejarat) - Date.parse(k.mert) > 30 * 864e5);
}

/** S5 F10: per test id, consecutive failing runs (failed or flaky); a passing run resets it. */
export function updateFailHistory(history, report, head) {
  const next = { ...history };
  eachTest(report, (spec, t, title) => {
    const id = `${spec.file}:${spec.line} › ${title}`;
    if (t.status === 'unexpected' || t.status === 'flaky') next[id] = { count: (next[id]?.count || 0) + 1, last_head: head };
    else if (t.status === 'expected') delete next[id];
  });
  return next;
}

/** Copy of a Playwright `--list` JSON keeping only the specs for which `keep(spec)` is true. */
export function keepTests(list, keep) {
  const copy = JSON.parse(JSON.stringify(list));
  const walk = (suite) => { suite.specs = (suite.specs || []).filter(keep); for (const s of suite.suites || []) walk(s); };
  for (const s of copy.suites || []) walk(s);
  return copy;
}

/**
 * Copy of a Playwright `--list` JSON keeping the tests for which `keep(loadedFile, specTitle)` is true; `loadedFile` is the top
 * suite's file (the spec Playwright loaded — tests declared in a support module report that module as `spec.file`).
 */
export function keepByFile(list, keep) {
  const copy = JSON.parse(JSON.stringify(list));
  const walk = (suite, file) => { suite.specs = (suite.specs || []).filter((spec) => keep(file, spec.title)); for (const s of suite.suites || []) walk(s, file); };
  for (const s of copy.suites || []) walk(s, String(s.file || s.title).replace(/\\/g, '/'));
  return copy;
}

const countTests = (list) => { let n = 0; const walk = (s) => { for (const sp of s.specs || []) n += (sp.tests || []).length || 1; for (const c of s.suites || []) walk(c); }; for (const s of list.suites || []) walk(s); return n; };

/** Several part reports → one report (stats summed, suites concatenated). */
export function mergeReports(reports) {
  const stats = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  const suites = [];
  for (const r of reports) {
    for (const k of Object.keys(stats)) stats[k] += r.stats?.[k] ?? 0;
    suites.push(...(r.suites || []));
  }
  return { stats, suites };
}

export function e2eStats(report) {
  const st = report.stats || {};
  const r = { passed: st.expected ?? 0, failed: st.unexpected ?? 0, flaky: st.flaky ?? 0, skipped: st.skipped ?? 0 };
  return { ...r, block: r.failed > 0 || r.flaky > 0 };
}

function eachTest(report, fn) {
  const walk = (suite, titles) => {
    for (const spec of suite.specs || []) for (const t of spec.tests || []) fn(spec, t, [...titles, spec.title].join(' › '));
    for (const s of suite.suites || []) walk(s, s.title && !/\.(spec|test)\.ts$/.test(s.title) ? [...titles, s.title] : titles);
  };
  for (const s of report.suites || []) walk(s, []);
}

/** S4.2 summary: failed ids (file:line + title), ≤ 30 error lines each, max 5 tests, artefact PATHS, flaky list; ≤ 200 lines. */
/** E2E-ZAR-STALE-HIBA (measured 12-04, #849): the --extra hard limit starts when the repo lock is held — the lock wait
 * (another chain's full E2E, up to hours) must not eat the 30 min budget of the run itself. */
/**
 * GATE-E2E-EXTRA-DOCS (docs/specs/2026-12-11-gate-e2e-extra-docs-only.md): the `--extra` plan. A docs-only head (the main E2E
 * wrote `scope=nincs` for THIS head) skips the supplement; a missing invert list is built by the listing instead of handing a
 * non-existent file to the harness (ENOENT -> FAIL on revteljes / secaudit, 12-11).
 */
export function extraPlan({ gate: dir, head }) {
  const summary = join(dir, 'e2e-summary.txt');
  const text = existsSync(summary) ? readFileSync(summary, 'utf8') : '';
  // Stable per-head marker: another E2E run may replace or delete the shared summary; the marker is only written / removed by the scope decision.
  const marker = join(dir, 'e2e-docs-only-head.txt');
  const marked = Boolean(head) && existsSync(marker) && readFileSync(marker, 'utf8').trim() === head;
  if (head && (marked || (text.includes(`head=${head} `) && /\bscope=nincs\b/.test(text)))) return { skip: true, needList: false, invert: null };
  const qInv = join(dir, 'e2e-quarantine-invert.txt');
  const pInv = join(dir, 'e2e-local-invert.txt');
  const invert = existsSync(qInv) ? qInv : existsSync(pInv) ? pInv : null;
  return { skip: false, needList: !invert, invert };
}
export function extraDeadline(lockedAt, limit = HARD_LIMIT_MS) {
  return lockedAt + limit;
}

export function summarize(report, { head = '', durationS = 0, extra = [], exit } = {}, maxLines = 200) {
  const st = e2eStats(report);
  const verdict = exit === undefined ? (st.block ? 'FAIL' : 'PASS') : exit === 0 ? 'PASS' : exit === 2 ? 'ENV-FAIL' : exit === ENV_HANG ? 'ENV-HANG' : 'FAIL';
  const lines = [`gate:e2e ${verdict} head=${head} passed=${st.passed} failed=${st.failed} flaky=${st.flaky} skipped=${st.skipped} duration_s=${durationS}`, ...extra];
  const failed = [];
  const flaky = [];
  eachTest(report, (spec, t, title) => {
    const id = `${spec.file}:${spec.line} › ${title}`;
    if (t.status === 'unexpected') failed.push({ id, t });
    if (t.status === 'flaky') flaky.push(id);
  });
  for (const { id, t } of failed.slice(0, 5)) {
    lines.push('', `FAILED ${id}`);
    const last = (t.results || []).at(-1) || {};
    const msg = String(last.error?.message || last.errors?.[0]?.message || '').replace(/\u001b\[[0-9;]*m/g, '');
    lines.push(...msg.split(/\r?\n/).slice(0, 30).map((l) => `  ${l}`));
    for (const a of last.attachments || []) if (a.path) lines.push(`  artefact: ${a.name} ${a.path}`);
  }
  if (failed.length > 5) lines.push('', `… ${failed.length - 5} more failed test(s) — see .gate/e2e-results.json`);
  if (flaky.length) lines.push('', 'FLAKY (passed only on retry = FAIL):', ...flaky.map((f) => `  ${f}`));
  return lines.slice(0, maxLines).join('\n') + '\n';
}

export function classifyExit({ code, timedOut, hang, out, report }) {
  if (timedOut) return 1; // S6.6: exceeding the hard limit is a FAIL
  if (hang) return ENV_HANG; // IDOKERET-LOGRASOR S3: a silent (hung) part is an environment state, not a test FAIL
  if (!report) return ENV_PATTERNS.some((re) => re.test(out)) || code !== 0 ? 2 : 2;
  if (ENV_PATTERNS.some((re) => re.test(out)) && (report.stats?.expected ?? 0) === 0) return 2;
  return e2eStats(report).block || code !== 0 ? 1 : 0;
}

function node(args, opts = {}) {
  return execFileSync(process.execPath, args, { cwd: source, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts });
}

async function main(argv) {
  if (argv[0] === '--hold') return hold(argv[1], argv[2]);
  const t0 = Date.now();
  mkdirSync(gate, { recursive: true });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const env = { ...process.env };
  for (const k of ['CI', 'DATABASE_URL', 'PLAYWRIGHT_BROWSERS_PATH']) delete env[k];
  const logFile = join(gate, argv.includes('--extra') ? 'e2e-extra.log' : 'e2e.log');
  // E2E-PR-ERINTETT: the PR scope is decided before any lock (git only); any doubt → the full suite.
  let sel = { scope: 'teljes', reason: 'teljes készlet (alapmód)' };
  if (argv.includes('--erintett') && !argv.includes('--extra')) {
    try { sel = selectFromGit({ base: process.env.E2E_ERINTETT_BASE || 'origin/main' }); } catch (e) { sel = { scope: 'teljes', reason: `kiválasztási hiba (${String(e.message).slice(0, 160)}) → teljes készlet` }; }
    writeFileSync(join(gate, 'e2e-scope.json'), `${JSON.stringify(sel, null, 2)}\n`);
    if (sel.scope === 'nincs') writeFileSync(join(gate, 'e2e-docs-only-head.txt'), `${head}\n`);
    else rmSync(join(gate, 'e2e-docs-only-head.txt'), { force: true });
    console.log(`gate:e2e --erintett: scope=${sel.scope} — ${sel.reason}`);
    for (const u of sel.uncovered || []) console.log(`gate:e2e --erintett: LEFEDETLEN (csak smoke): ${u}`);
    if (sel.scope === 'nincs') {
      rmSync(join(gate, 'e2e-results.json'), { force: true });
      writeFileSync(join(gate, 'e2e-summary.txt'), `gate:e2e PASS head=${head} passed=0 failed=0 flaky=0 skipped=0 duration_s=0 scope=nincs — ${sel.reason}\n`);
      writeFileSync(join(gate, 'e2e-stats.json'), JSON.stringify({ passed: 0, failed: 0, flaky: 0, skipped: 0, block: false, exit: 0, duration_s: 0, scope: 'nincs' }));
      console.log('gate:e2e exit 0 (scope nincs: documentation only, no E2E)');
      return 0;
    }
  }
  // A default full main run supersedes an earlier docs-only scoped run: drop its marker so the supplement is not skipped.
  if (!argv.includes('--erintett') && !argv.includes('--extra')) rmSync(join(gate, 'e2e-docs-only-head.txt'), { force: true });
  if (argv.includes('--extra')) {
    // Docs-only head: skip BEFORE the locks / GPU release / exemption check (nothing to run, nothing to wait for). Own log file: the
    // active run's e2e-extra.log must not be truncated without the lock (#858).
    const early = extraPlan({ gate, head });
    if (early.skip) {
      const msg = 'gate:e2e --extra: SKIPPED — the main E2E found a documentation-only change for this head (scope nincs)';
      writeFileSync(join(gate, 'e2e-extra-skip.log'), `${msg}\n`);
      console.log(msg);
      return 0;
    }
  }
  let locks;
  try {
    console.log(`gate:e2e: acquiring the nehez + repo locks ${RUN_WAIT_MARK}`);
    locks = await acquireE2eLocks();
    releaseGpu();
    // IDOKERET-LOGRASOR S3: the run starts now; an outer hang guard (ci-local e2e job) restarts its run budget on this mark
    console.log(`gate:e2e: locks held ${RUN_START_MARK}`);
    // The harness children (run-e2e-tests.ts) inherit this lock instead of waiting for it (test:e2e takes the same lock).
    if (!locks.release.inherited) env.GATE_E2E_LOCK_HELD = String(process.pid);
  } catch (e) { locks?.release(); locks?.releaseNehez(); console.log(`gate:e2e ENV: ${e.message}`); return 2; }
  const { release, releaseNehez, lockedAt } = locks;
  writeFileSync(logFile, ''); // only now: a run waiting for the locks must not truncate the active run's log (#858)
  // S6.7: the worker budget is measured with our own lock already held (it counts as one active run).
  const budget = await currentBudget();
  console.log(`gate:e2e: repo lock ${LOCK}; budget ${budget.workers} worker(s) (${budget.cores} cores, ${budget.active} active E2E run(s))${budget.limited ? ` — ${budget.limited}` : ''}`);
  try {
    const list = join(gate, 'e2e-list.json');
    const qList = join(gate, 'e2e-quarantine.txt');
    const qInv = join(gate, 'e2e-quarantine-invert.txt');
    const allKnown = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'ci-local-platform.json'), 'utf8')).tesztek || [];
    const expired = expiredExemptions(allKnown);
    if (expired.length) {
      writeFileSync(join(gate, 'e2e-summary.txt'), `gate:e2e FAIL head=${head} expired Windows-only exemption(s): ${expired.map((k) => `${k.fajl} › ${k.cim} (lejarat ${k.lejarat})`).join('; ')}\n`);
      console.log('gate:e2e FAIL: expired Windows-only exemption — fix the test or renew it with a fresh measurement');
      return 1;
    }
    const known = process.platform === 'win32' ? allKnown : []; // only Windows hosts are exempt
    const knownLines = known.map((k) => `${k.fajl.replace(/^tests\//, '')} › ${k.cim}`);
    const pKnown = join(gate, 'e2e-platform-known.txt');
    const pInv = join(gate, 'e2e-local-invert.txt');
    const harness = ['--import', 'tsx', 'scripts/run-e2e-tests.ts'];
    if (argv.includes('--extra')) {
      const plan = extraPlan({ gate, head });
      if (plan.skip) { console.log('gate:e2e --extra: SKIPPED — documentation-only head (scope nincs)'); return 0; }
      if (plan.needList) {
        try {
          writeFileSync(list, node(['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'], { env }));
          node(['../scripts/qa/e2e-shards.mjs', 'quarantine-list', '--list', list, '--quarantine', 'tests/e2e-karanten.json', '--out', qList, '--invert-out', qInv], { env });
          writeFileSync(pInv, readFileSync(qInv, 'utf8') + knownLines.map((l) => `${l}\n`).join(''));
          writeFileSync(pKnown, knownLines.map((l) => `${l}\n`).join(''));
          console.log('gate:e2e --extra: invert list was missing — built by the listing');
        } catch (e) {
          console.log(`gate:e2e ENV: --extra test listing failed: ${String(e.message).slice(0, 300)}`);
          return 2;
        }
      }
      // Own list (the CI no longer runs E2E, so ci.yml is not a source for it — audit 2026-12-02).
      const configs = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8')).configs;
      let fail = 0;
      const deadline = extraDeadline(lockedAt);
      for (const c of configs) {
        const r = await runChild([...harness, '--config', c, '--test-list-invert', existsSync(pInv) ? pInv : qInv, '--retries', '1'], env, Math.max(1000, deadline - Date.now()), logFile);
        console.log(`gate:e2e --extra ${c}: exit ${r.code}${r.timedOut ? ' (30 min limit)' : ''}`);
        if (r.timedOut) return 1;
        if (r.hang) return fail === 1 ? 1 : ENV_HANG;
        if (r.code !== 0) fail = ENV_PATTERNS.some((re) => re.test(r.out)) ? Math.max(fail, 2) : 1;
      }
      for (const f of [pKnown, qList]) {
        if (existsSync(f) && readFileSync(f, 'utf8').trim()) {
          const r = await runChild([...harness, '--test-list', f, '--retries', '1'], env, Math.max(1000, deadline - Date.now()), logFile);
          console.log(`gate:e2e --extra non-blocking ${f}: exit ${r.code}`);
        }
      }
      return fail;
    }
    try {
      writeFileSync(list, node(['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'], { env }));
      node(['../scripts/qa/e2e-shards.mjs', 'quarantine-list', '--list', list, '--quarantine', 'tests/e2e-karanten.json', '--out', qList, '--invert-out', qInv], { env });
    } catch (e) {
      console.log(`gate:e2e ENV: test listing failed: ${String(e.message).slice(0, 300)}`);
      return 2;
    }
    writeFileSync(pInv, readFileSync(qInv, 'utf8') + knownLines.map((l) => `${l}\n`).join(''));
    writeFileSync(pKnown, knownLines.map((l) => `${l}\n`).join(''));
    const { withoutTests } = await import('./ci-local.mjs');
    let fullList = JSON.parse(readFileSync(list, 'utf8'));
    if (sel.scope === 'erintett') {
      const picked = keepByFile(fullList, testFilter(sel));
      const n = countTests(picked);
      if (n === 0) sel = { ...sel, scope: 'teljes', reason: `${sel.reason}; a szűrt lista üres → teljes készlet` };
      else fullList = picked;
      console.log(`gate:e2e --erintett: ${sel.scope === 'erintett' ? `${n} test(s) of ${countTests(JSON.parse(readFileSync(list, 'utf8')))}` : 'fallback to the full list'}`);
    }
    const localList = join(gate, 'e2e-list.local.json');
    writeFileSync(localList, JSON.stringify(withoutTests(fullList, known)));
    const results = join(gate, 'e2e-results.json');
    rmSync(results, { force: true });
    const dir = join(gate, 'e2e-reports');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const wi = argv.indexOf('--workers');
    const workers = wi >= 0 ? argv[wi + 1] : (process.env.E2E_WORKERS || '4');
    // Measured 2026-12-02: the WebGL games and the timing-sensitive specs lose their GPU context ("A grafika megakadt" →
    // pause dialog) or miss timers with 4+ parallel browsers on this host; the rest is stable with 4. Two groups, each in
    // weighted parts under its own 30 min hard limit (S6.6): `heavy` (scripts/qa/e2e-local-configs.json) with fewer workers.
    const cfg = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8'));
    const heavyRe = new RegExp(cfg.heavy.pattern);
    const groups = [
      { name: 'normal', keep: (f) => !heavyRe.test(f), parts: cfg.normal.parts, workers: Math.min(wi >= 0 ? Number(workers) : cfg.normal.workers, budget.workers) },
      { name: 'heavy', keep: (f) => heavyRe.test(f), parts: cfg.heavy.parts, workers: Math.min(cfg.heavy.workers, budget.workers) },
    ];
    const r = { code: 0, timedOut: false, hang: null, out: '' };
    const reports = [];
    let partFailed = false;
    let idx = 0;
    const weights = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-shard-weights.json'), 'utf8'));
    for (const g of groups) {
      const gList = join(gate, `e2e-list.${g.name}.json`);
      const gJson = keepTests(fullList, (spec) => g.keep(String(spec.file).replace(/\\/g, '/')));
      writeFileSync(gList, JSON.stringify(gJson));
      if (sel.scope === 'erintett') {
        // Fewer tests → fewer parts (each part = one build + DB): ceil(weighted serial-equivalent / 20 min), no empty part.
        const tests = flattenTests(gJson);
        if (!tests.length) { console.log(`gate:e2e ${g.name}: no selected test — skipped`); continue; }
        const sec = tests.reduce((a, t) => a + (weights.files?.[t.file] ?? weights.defaultSecPerTest ?? 3.2), 0) / g.workers;
        let parts = erintettParts(sec, g.parts);
        while (parts > 1 && partition(tests, weights, parts).some((b) => !b.tests.length)) parts -= 1;
        g.parts = parts;
      }
      for (let k = 1; k <= g.parts && !partFailed && !r.timedOut && !r.hang; k += 1) {
        idx += 1;
        const partFile = join(gate, `e2e-part-${idx}.txt`);
        try {
          node(['../scripts/qa/e2e-shards.mjs', 'plan', '--list', gList, '--weights', '../scripts/qa/e2e-shard-weights.json', '--total', String(g.parts), '--part', String(k), '--out', partFile, '--quarantine', 'tests/e2e-karanten.json'], { env });
        } catch (e) {
          console.log(`gate:e2e ENV: shard plan failed: ${String(e.message).slice(0, 300)}`);
          return 2;
        }
        const keep = readFileSync(partFile, 'utf8').split(/\r?\n/).filter((l) => l && !knownLines.some((kl) => l.endsWith(kl.split(' › ').slice(1).join(' › ')) && l.includes(kl.split(' › ')[0])));
        writeFileSync(partFile, keep.map((l) => `${l}\n`).join(''));
        const partJson = join(dir, `e2e-report-${idx}.json`);
        const pr = await runChild([...harness, '--test-list', partFile, '--retries', '1', '--workers', String(g.workers), '--reporter=list,json'],
          { ...env, PLAYWRIGHT_JSON_OUTPUT_NAME: partJson }, HARD_LIMIT_MS, logFile);
        r.out += pr.out.slice(-200000);
        r.timedOut ||= pr.timedOut;
        r.hang ||= pr.hang;
        if (pr.code !== 0) r.code = pr.code;
        let rep = null;
        try { rep = JSON.parse(readFileSync(partJson, 'utf8')); } catch { rep = null; }
        console.log(`gate:e2e ${g.name} part ${k}/${g.parts} (${g.workers} workers): exit ${pr.code}${pr.timedOut ? ' (30 min limit)' : ''}${rep ? ` — ${rep.stats?.expected ?? 0} passed, ${rep.stats?.unexpected ?? 0} failed, ${rep.stats?.flaky ?? 0} flaky, ${Math.round((rep.stats?.duration ?? 0) / 1000)} s` : ' — no report'}`);
        if (!rep) { partFailed = true; break; }
        reports.push(rep);
      }
    }
    const parts = idx;
    let report = reports.length && !partFailed && !r.hang ? mergeReports(reports) : null;
    if (report) writeFileSync(results, JSON.stringify(report));
    let code = classifyExit({ ...r, report });
    const extra = [];
    if (r.timedOut) extra.push('HARD LIMIT: 30 min exceeded — process tree killed (S6.6)');
    if (r.hang) extra.push(`ENV-HANG: no output for ${silenceLimitMs(env) / 60e3} min — process tree killed (exit ${ENV_HANG}, not a test FAIL)`);
    if (report && code !== 2) {
      try {
        node(['../scripts/qa/e2e-shards.mjs', 'check', '--list', localList, '--reports', dir, '--total', String(parts), '--quarantine', 'tests/e2e-karanten.json'], { env, stdio: 'pipe' });
      } catch (e) {
        extra.push(`counter check FAILED: ${String(e.stdout || e.message).split('\n').filter((l) => /HIBA|ELTÉR|nem ment/.test(l)).slice(0, 5).join(' | ')}`);
        if (code === 0) code = 1;
      }
    }
    if (report) {
      const hf = join(gate, 'e2e-fail-history.json');
      let hist = {};
      try { hist = JSON.parse(readFileSync(hf, 'utf8')); } catch { hist = {}; }
      hist = updateFailHistory(hist, report, head);
      writeFileSync(hf, JSON.stringify(hist, null, 2));
      const halt = Object.entries(hist).filter(([, v]) => v.count >= 3);
      if (halt.length) {
        extra.push(`HALT (S5 F10): ${halt.length} test(s) failed in 3+ consecutive runs — no push, root cause + TRAP: ${halt.slice(0, 5).map(([id]) => id).join(' | ')}`);
        writeFileSync(join(gate, 'traps-pending.md'), halt.map(([id, v]) => `| ${new Date().toISOString()} | E2E HALT: ${v.count}× failing | ${id} | stop iterating; root cause first |\n`).join(''), { flag: 'a' });
        if (code === 0) code = 1;
      }
    }
    const durationS = Math.round((Date.now() - t0) / 1000);
    if (!report) extra.push(`no JSON report (environment): ${r.out.split(/\r?\n/).filter((l) => ENV_PATTERNS.some((re) => re.test(l))).slice(0, 5).join(' | ') || 'see .gate/e2e.log'}`);
    if (sel.scope !== 'teljes' || argv.includes('--erintett')) extra.unshift(`scope=${sel.scope} — ${sel.reason}`);
    const summary = summarize(report || {}, { head, durationS, extra, exit: code });
    writeFileSync(join(gate, 'e2e-summary.txt'), summary);
    const st = report ? e2eStats(report) : { passed: 0, failed: 0, flaky: 0, skipped: 0 };
    writeFileSync(join(gate, 'e2e-stats.json'), JSON.stringify({ ...st, exit: code, duration_s: durationS, scope: sel.scope }));
    if (report) {
      const flaky = [];
      eachTest(report, (spec, t, title) => { if (t.status === 'flaky') flaky.push(`${spec.file}:${spec.line} › ${title}`); });
      if (flaky.length) writeFileSync(join(gate, 'traps-pending.md'), flaky.map((f) => `| ${new Date().toISOString()} | E2E flaky (passed on retry) | ${f} | gate:e2e BLOCK — root cause first, then a TRAP line |\n`).join(''), { flag: 'a' });
    }
    console.log(summary.split('\n')[0]);
    console.log(`gate:e2e exit ${code} (0 PASS, 1 test FAIL, 2 environment) — summary: .gate/e2e-summary.txt`);
    return code;
  } finally {
    release();
    releaseNehez();
  }
}

/**
 * E2E-GPU-FELSZABADITAS (owner decision 2026-12-03): unload the local Ollama models for the E2E run so the browsers do not
 * share the GPU with them. Not reloaded afterwards — the next model call loads them again. A missing / stopped Ollama is
 * not an error. GATE_E2E_KEEP_GPU=1 skips it. `run` is injectable for the unit test.
 */
export const GPU_MODELS = ['gemma4:26b', 'mxbai-embed-large'];
export function releaseGpu({ run = (args) => execFileSync('ollama', args, { encoding: 'utf8', timeout: 30_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), log = console.log, env = process.env, models = GPU_MODELS } = {}) {
  if (env.GATE_E2E_KEEP_GPU === '1') { log('gate:e2e GPU: kept (GATE_E2E_KEEP_GPU=1)'); return []; }
  let ps;
  try { ps = String(run(['ps'])); } catch { log('gate:e2e GPU: ollama not available or not running — nothing to unload'); return []; }
  const loaded = ps.split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
  const stopped = [];
  for (const name of loaded) {
    if (!models.some((m) => name === m || name === `${m}:latest`)) continue;
    try { run(['stop', name]); stopped.push(name); } catch (e) { log(`gate:e2e GPU: ollama stop ${name} failed (${String(e.message).slice(0, 120)}) — continuing`); }
  }
  log(`gate:e2e GPU: ${stopped.length ? `unloaded ${stopped.join(', ')}` : 'no local model loaded'}`);
  return stopped;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(`gate:e2e ENV: ${e.message}`); process.exit(2); });
}
