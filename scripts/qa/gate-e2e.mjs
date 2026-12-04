#!/usr/bin/env node
// E2E-LOCAL-MODEL-USE S8 runner = `npm run gate:e2e` (deterministic, no LLM; docs/specs/2026-12-02-gh-g1g2-kapuk.md).
//  - REPO lock `e2e-<repo-slug>.lock` in the OS temp dir (scripts/qa/repo-lock.mjs; E2E spec 1.2.0 S6, E2E-REPO-ZAR): max 1
//    E2E per repo, other repos run in parallel; stale = dead pid or no heartbeat for 45 min. No host-wide / exclusive lock.
//  - worker count = min(configured, S6.7 resource budget); low RAM / busy CPU → 1 worker + RESOURCE_LIMITED log line.
//  - free port per run (the harness passes WEBSULI_E2E_PORT to playwright.config.ts webServer/baseURL), 30 min hard limit,
//    the whole process tree is killed on exit / failure / timeout, retries 1, forbidOnly (config).
//  - .gate/e2e-results.json (json reporter), .gate/e2e-summary.txt (≤ 200 lines), .gate/e2e-stats.json (for E1 "e2e").
//  - exit 0 = PASS, 1 = test FAIL (flaky too), 2 = environment FAIL (port, browser, docker, OOM, no report).
//   node scripts/qa/gate-e2e.mjs [--workers N]   the full non-quarantined list (normal + heavy groups, weighted parts) + counter
//   node scripts/qa/gate-e2e.mjs --extra                the kiegeszito configs (blocking) + known/quarantine runs (not)
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireOrInheritRepoLock, currentBudget, lockPath, lockState, repoSlug, STALE_MS } from './repo-lock.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = join(root, 'source');
const gate = join(root, '.gate');
export const LOCK = lockPath(repoSlug(root));
export { lockState, STALE_MS };
export const HARD_LIMIT_MS = 30 * 60 * 1000;
const ENV_PATTERNS = [/EADDRINUSE/, /Executable doesn't exist/i, /browserType\.launch/i, /heap out of memory/i, /ENOMEM/,
  /Disposable PostgreSQL did not become ready/, /docker.*(not found|cannot connect|error during connect)/i, /Migrations failed/, /E2E seed failed/];

export function acquireLock({ log = console.log } = {}) {
  return acquireOrInheritRepoLock({ slug: repoSlug(root), worktree: root, repo: 'kosazoltan/WEBSULI', kind: 'e2e', log });
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch { /* already gone */ }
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

/** Run one child with the hard limit; resolves {code, timedOut, out}. */
function runChild(args, env, limitMs, logFile) {
  return new Promise((res) => {
    const child = spawn(process.execPath, args, { cwd: source, env, windowsHide: true, detached: process.platform !== 'win32' });
    let out = '';
    const write = (d) => { out += d; if (out.length > 4e6) out = out.slice(-2e6); writeFileSync(logFile, d, { flag: 'a' }); };
    child.stdout.on('data', write);
    child.stderr.on('data', write);
    const onExit = () => killTree(child.pid);
    process.once('exit', onExit);
    process.once('SIGINT', () => { onExit(); process.exit(2); });
    process.once('SIGTERM', () => { onExit(); process.exit(2); });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, limitMs);
    child.on('close', (code) => { clearTimeout(timer); killTree(child.pid); if (timedOut || code !== 0) stopOwnContainers(out); process.removeListener('exit', onExit); res({ code: code ?? 1, timedOut, out }); });
    child.on('error', (e) => { clearTimeout(timer); res({ code: 2, timedOut, out: String(e) }); });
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
export function extraDeadline(lockedAt, limit = HARD_LIMIT_MS) {
  return lockedAt + limit;
}

export function summarize(report, { head = '', durationS = 0, extra = [], exit } = {}, maxLines = 200) {
  const st = e2eStats(report);
  const verdict = exit === undefined ? (st.block ? 'FAIL' : 'PASS') : exit === 0 ? 'PASS' : exit === 2 ? 'ENV-FAIL' : 'FAIL';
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

export function classifyExit({ code, timedOut, out, report }) {
  if (timedOut) return 1; // S6.6: exceeding the hard limit is a FAIL
  if (!report) return ENV_PATTERNS.some((re) => re.test(out)) || code !== 0 ? 2 : 2;
  if (ENV_PATTERNS.some((re) => re.test(out)) && (report.stats?.expected ?? 0) === 0) return 2;
  return e2eStats(report).block || code !== 0 ? 1 : 0;
}

function node(args, opts = {}) {
  return execFileSync(process.execPath, args, { cwd: source, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts });
}

async function main(argv) {
  const t0 = Date.now();
  mkdirSync(gate, { recursive: true });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const env = { ...process.env };
  for (const k of ['CI', 'DATABASE_URL', 'PLAYWRIGHT_BROWSERS_PATH']) delete env[k];
  const logFile = join(gate, argv.includes('--extra') ? 'e2e-extra.log' : 'e2e.log');
  writeFileSync(logFile, '');
  let release;
  let lockedAt = Date.now();
  try {
    release = await acquireLock();
    releaseGpu();
    // The harness children (run-e2e-tests.ts) inherit this lock instead of waiting for it (test:e2e takes the same lock).
    if (!release.inherited) env.GATE_E2E_LOCK_HELD = String(process.pid);
    lockedAt = Date.now();
  } catch (e) { release?.(); console.log(`gate:e2e ENV: ${e.message}`); return 2; }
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
      // Own list (the CI no longer runs E2E, so ci.yml is not a source for it — audit 2026-12-02).
      const configs = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8')).configs;
      let fail = 0;
      const deadline = extraDeadline(lockedAt);
      for (const c of configs) {
        const r = await runChild([...harness, '--config', c, '--test-list-invert', existsSync(qInv) ? qInv : pInv, '--retries', '1'], env, Math.max(1000, deadline - Date.now()), logFile);
        console.log(`gate:e2e --extra ${c}: exit ${r.code}${r.timedOut ? ' (30 min limit)' : ''}`);
        if (r.timedOut) return 1;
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
    const localList = join(gate, 'e2e-list.local.json');
    writeFileSync(localList, JSON.stringify(withoutTests(JSON.parse(readFileSync(list, 'utf8')), known)));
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
    const r = { code: 0, timedOut: false, out: '' };
    const reports = [];
    let partFailed = false;
    let idx = 0;
    const fullList = JSON.parse(readFileSync(list, 'utf8'));
    for (const g of groups) {
      const gList = join(gate, `e2e-list.${g.name}.json`);
      writeFileSync(gList, JSON.stringify(keepTests(fullList, (spec) => g.keep(String(spec.file).replace(/\\/g, '/')))));
      for (let k = 1; k <= g.parts && !partFailed && !r.timedOut; k += 1) {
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
        if (pr.code !== 0) r.code = pr.code;
        let rep = null;
        try { rep = JSON.parse(readFileSync(partJson, 'utf8')); } catch { rep = null; }
        console.log(`gate:e2e ${g.name} part ${k}/${g.parts} (${g.workers} workers): exit ${pr.code}${pr.timedOut ? ' (30 min limit)' : ''}${rep ? ` — ${rep.stats?.expected ?? 0} passed, ${rep.stats?.unexpected ?? 0} failed, ${rep.stats?.flaky ?? 0} flaky, ${Math.round((rep.stats?.duration ?? 0) / 1000)} s` : ' — no report'}`);
        if (!rep) { partFailed = true; break; }
        reports.push(rep);
      }
    }
    const parts = idx;
    let report = reports.length && !partFailed ? mergeReports(reports) : null;
    if (report) writeFileSync(results, JSON.stringify(report));
    let code = classifyExit({ ...r, report });
    const extra = [];
    if (r.timedOut) extra.push('HARD LIMIT: 30 min exceeded — process tree killed (S6.6)');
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
    const summary = summarize(report || {}, { head, durationS, extra, exit: code });
    writeFileSync(join(gate, 'e2e-summary.txt'), summary);
    const st = report ? e2eStats(report) : { passed: 0, failed: 0, flaky: 0, skipped: 0 };
    writeFileSync(join(gate, 'e2e-stats.json'), JSON.stringify({ ...st, exit: code, duration_s: durationS }));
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
