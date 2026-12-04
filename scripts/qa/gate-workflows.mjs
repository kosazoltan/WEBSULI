#!/usr/bin/env node
// GH-COST-GUARD R6 static workflow audit (docs/specs/2026-12-02-gh-cost-guard-ci.md, GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md).
// Usage: node scripts/qa/gate-workflows.mjs [--no-actionlint] [--dir .github/workflows] [file.yml …]   (npm run gate:workflows)
// Also E2E-LOCAL-MODEL-USE S2.2 (no E2E anywhere in a workflow). Output: table {file, check, PASS|FAIL|WARN}; any FAIL ⇒ exit 1. Called by the G1.9 pre-commit hook when .github/workflows/** changes.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOCS_PATHS } from './ci-docs-only.mjs';
import { headerComment, parseWorkflowYaml, stripComment } from './workflow-yaml.mjs';

/** Branch-protection required check names (human-owned, R0.6) — both ci.yml and ci-docs.yml must be able to report them. */
export const REQUIRED_CHECKS = ['Háromfázisú rend', 'Lint & Typecheck', 'Unit Tests', 'Playwright E2E'];
export const CONCURRENCY_GROUP = '${{ github.workflow }}-${{ github.ref }}';
/** The R5.17 evidence jobs: they must ALWAYS run (a skipped required check is treated as a failure by the local merge gate). */
export const ALWAYS_RUN_JOBS = ['verify-evidence', 'unit-evidence'];
/** Required name → evidence job id + `verify-evidence.mjs --check` mode (owner decision 2026-12-02: unit and E2E only locally). */
export const EVIDENCE_JOBS = { 'Playwright E2E': ['verify-evidence', 'e2e'], 'Unit Tests': ['unit-evidence', 'unit'] };
/** R7.1 (spec v2.1.0): requesting a Copilot code review by any means is forbidden. */
const COPILOT_REVIEW_PATTERN = /--(?:add-)?reviewer[=\s]+['"]?@?copilot|copilot-pull-request-reviewer|requested_reviewers|requestReviewers|requestReviews|@copilot\s+review|copilot_code_review/gi;
const E2E_PATTERN = /playwright|cypress|selenium|puppeteer|test:e2e|webdriver/i;
const S22_PATTERN = /playwright|cypress|selenium|puppeteer|webdriver|test:e2e|run-e2e-tests|e2e-shards\.mjs\s+(?:plan|check|quarantine)|ms-playwright/gi;
const INSTALL_PATTERN = /\b(?:npm ci|npm install|npm i\s|pnpm i(?:nstall)?\b|yarn install)\b/;

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const str = (v) => (v == null ? '' : String(v));
const isDeploy = (id, job) => /deploy/i.test(`${id} ${str(job?.name)} ${str(job?.environment?.name ?? job?.environment)}`);

/** Normalises `on:` (string / list / map) to a map. */
export function triggers(wf) {
  const on = wf.on ?? wf.true;
  if (typeof on === 'string') return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((e) => [e, null]));
  return on ?? {};
}

/** true if the cron expression fires at most once per day. */
export function cronAtMostDaily(expr) {
  const f = str(expr).trim().split(/\s+/);
  if (f.length !== 5) return false;
  return /^\d+$/.test(f[0]) && /^\d+$/.test(f[1]);
}

function matrixCombos(matrix) {
  if (matrix == null) return 1;
  if (typeof matrix === 'string') return Infinity; // dynamic (fromJSON) — unknown size
  let n = 1; let any = false;
  for (const [k, v] of Object.entries(matrix)) {
    if (k === 'include' || k === 'exclude') continue;
    if (Array.isArray(v)) { n *= v.length; any = true; } else if (typeof v === 'string' && v.includes('${{')) return Infinity;
  }
  // Review #844 (Vercel): `include` entries may ADD combinations — count each as a possible extra job (upper bound, fail-closed).
  return (any ? Math.max(0, n - asArray(matrix.exclude).length) : 0) + asArray(matrix.include).length;
}

function draftBotGuard(cond) {
  const c = str(cond).replace(/\s+/g, ' ');
  const draft = /github\.event\.pull_request\.draft (?:!= true|== false)/.test(c);
  const bot = /github\.actor != '(?:github-actions\[bot\])'/.test(c);
  return draft && bot;
}

/** true if a job's (static) name can evaluate to `name` (literal, or as a quoted literal inside an expression). */
function nameCandidates(job, id) {
  const n = str(job?.name ?? id);
  if (!n.includes('${{')) return [n];
  return [...n.matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

/**
 * Audits one workflow file.
 * @returns {{file: string, check: string, status: 'PASS'|'FAIL'|'WARN', note: string}[]}
 */
export function auditWorkflow(file, text) {
  const rows = [];
  const add = (check, status, note = '') => rows.push({ file, check, status, note });
  let wf;
  try { wf = parseWorkflowYaml(text); } catch (e) { add('YAML', 'FAIL', e.message); return rows; }
  const jobs = wf.jobs ?? {};
  const jobIds = Object.keys(jobs);
  const on = triggers(wf);
  const hasPR = 'pull_request' in on || 'pull_request_target' in on;
  const hasSchedule = 'schedule' in on;
  const deployWorkflow = jobIds.some((id) => isDeploy(id, jobs[id]));
  if (!jobIds.length) add('YAML', 'FAIL', 'nincs jobs: blokk');

  // A1 — timeout-minutes ≤ 15 (deploy ≤ 20); R5.5: scheduled workflows ≤ 10.
  const bad1 = [];
  for (const id of jobIds) {
    const t = jobs[id]?.['timeout-minutes'];
    const limit = isDeploy(id, jobs[id]) ? 20 : hasSchedule ? 10 : 15;
    if (typeof t !== 'number' || t > limit || t <= 0) bad1.push(`${id}: ${t ?? 'hiányzik'} (max ${limit})`);
    for (const s of asArray(jobs[id]?.steps)) {
      const st = s?.['timeout-minutes'];
      if (st != null && (typeof st !== 'number' || st > limit)) bad1.push(`${id} / ${s.name ?? s.uses}: lépés ${st}`);
    }
  }
  add('A1 timeout-minutes', bad1.length ? 'FAIL' : 'PASS', bad1.join('; '));

  // A2 — concurrency group (R5.2 exact form) + cancel-in-progress.
  const c = wf.concurrency;
  const group = typeof c === 'string' ? c : c?.group;
  const cancel = typeof c === 'object' ? c?.['cancel-in-progress'] : undefined;
  if (!c) add('A2 concurrency', 'FAIL', 'nincs workflow-szintű concurrency');
  else if (str(group).replace(/\s+/g, ' ').trim() !== CONCURRENCY_GROUP) add('A2 concurrency', 'FAIL', `group ≠ ${CONCURRENCY_GROUP} (${group})`);
  else if (cancel !== (deployWorkflow ? false : true)) add('A2 concurrency', 'FAIL', `cancel-in-progress: ${cancel} (elvárt: ${deployWorkflow ? 'false (deploy)' : 'true'})`);
  else add('A2 concurrency', 'PASS');

  // A3 — cron ≤ 1/day (a single schedule entry, fixed minute + hour).
  const crons = asArray(on.schedule).map((s) => s?.cron);
  if (!crons.length) add('A3 cron ≤ 1/nap', 'PASS', 'nincs schedule');
  else if (crons.length > 1) add('A3 cron ≤ 1/nap', 'FAIL', `${crons.length} cron-bejegyzés`);
  else add('A3 cron ≤ 1/nap', cronAtMostDaily(crons[0]) ? 'PASS' : 'FAIL', crons[0]);

  // A4 — paths-ignore excludes docs/memory/kanban on push / pull_request; a docs companion lists exactly the ignored set in `paths`.
  const bad4 = [];
  let companion = false;
  for (const ev of ['push', 'pull_request', 'pull_request_target']) {
    if (!(ev in on)) continue;
    const cfg = on[ev] ?? {};
    const ignore = asArray(cfg['paths-ignore']);
    const paths = asArray(cfg.paths);
    if (paths.length && ev === 'pull_request' && !('push' in on) && JSON.stringify([...paths].sort()) === JSON.stringify([...DOCS_PATHS].sort())) { companion = true; continue; }
    const missing = DOCS_PATHS.filter((p) => !ignore.includes(p));
    if (missing.length) bad4.push(`${ev}: paths-ignore hiányzik: ${missing.join(', ')}`);
  }
  add('A4 paths-ignore', bad4.length ? 'FAIL' : 'PASS', companion ? 'docs-társ workflow (paths = kizárt lista)' : bad4.join('; '));

  // A5 — no push trigger on feature branches next to pull_request (push only to main/master).
  const bad5 = [];
  if ('push' in on) {
    const br = asArray(on.push?.branches);
    if (on.push?.['branches-ignore']) bad5.push('push: branches-ignore (minden más ágon fut)');
    else if (!br.length && !on.push?.tags) bad5.push('push: nincs branches szűrő');
    else if (br.some((b) => !['main', 'master'].includes(b))) bad5.push(`push: nem csak main (${br.join(', ')})`);
  }
  add('A5 push csak main', bad5.length ? 'FAIL' : 'PASS', bad5.join('; '));

  // A6 — runs-on ubuntu unless justified.
  const bad6 = jobIds.filter((id) => !/ubuntu/.test(str(jobs[id]?.['runs-on'])) || str(jobs[id]?.['runs-on']).includes('${{'));
  add('A6 ubuntu', bad6.length ? 'WARN' : 'PASS', bad6.map((id) => `${id}: ${str(jobs[id]?.['runs-on'])}`).join('; '));

  // A7 — matrix ≤ 2 on PR, fail-fast true, max-parallel ≤ 2.
  const bad7 = [];
  for (const id of jobIds) {
    const strat = jobs[id]?.strategy;
    if (!strat) continue;
    const n = matrixCombos(strat.matrix);
    if (hasPR && n > 2) bad7.push(`${id}: ${n} kombináció`);
    if (strat['fail-fast'] === false) bad7.push(`${id}: fail-fast: false`);
    if (strat['max-parallel'] != null && strat['max-parallel'] > 2) bad7.push(`${id}: max-parallel ${strat['max-parallel']}`);
    if (strat.matrix && strat['max-parallel'] == null && n > 2) bad7.push(`${id}: max-parallel hiányzik`);
  }
  add('A7 matrix', bad7.length ? 'FAIL' : 'PASS', bad7.join('; '));

  // A8 — no PAT / App-token push.
  const flat = text.replace(/\r\n?/g, '\n');
  const bad8 = [];
  if (/create-github-app-token|tibdex\/github-app-token/.test(flat)) bad8.push('GitHub App token action');
  for (const m of flat.matchAll(/^\s*(?:token|github-token|GH_TOKEN|GITHUB_TOKEN):\s*\$\{\{\s*secrets\.([A-Za-z0-9_]+)\s*\}\}/gm)) {
    if (m[1] !== 'GITHUB_TOKEN') bad8.push(`secrets.${m[1]} tokenként`);
  }
  if (/https:\/\/[^\s@]*\$\{\{\s*secrets\.(?!GITHUB_TOKEN\b)[A-Za-z0-9_]+\s*\}\}@github\.com/.test(flat)) bad8.push('PAT a push-URL-ben');
  add('A8 nincs PAT/App push', bad8.length ? 'FAIL' : 'PASS', bad8.join('; '));

  // A9 — bot commits carry [skip ci].
  const bad9 = [];
  for (const id of jobIds) {
    for (const s of asArray(jobs[id]?.steps)) {
      const run = str(s?.run);
      if (/\bgit\s+commit\b/.test(run) && !run.includes('[skip ci]')) bad9.push(`${id} / ${s.name ?? 'run'}`);
    }
  }
  add('A9 [skip ci]', bad9.length ? 'FAIL' : 'PASS', bad9.join('; '));

  // A10 — upload-artifact only on failure(), retention-days ≤ 3 (R5.11).
  const bad10 = [];
  for (const id of jobIds) {
    for (const s of asArray(jobs[id]?.steps)) {
      if (!/actions\/upload-artifact/.test(str(s?.uses))) continue;
      const r = s?.with?.['retention-days'];
      if (typeof r !== 'number' || r > 3) bad10.push(`${id} / ${s.name ?? 'upload'}: retention ${r ?? 'hiányzik'}`);
      if (!/failure\(\)/.test(str(s?.if))) bad10.push(`${id} / ${s.name ?? 'upload'}: if ≠ failure()`);
    }
  }
  add('A10 artifact', bad10.length ? 'FAIL' : 'PASS', bad10.join('; '));

  // A11 — header comment (R5.14).
  const head = headerComment(text);
  const missing11 = ['CEL', 'TRIGGER', 'BECSULT_KOLTSEG', 'FELELOS'].filter((k) => !new RegExp(`^${k}\\s*:\\s*\\S`, 'm').test(head));
  add('A11 fejléc', missing11.length ? 'FAIL' : 'PASS', missing11.length ? `hiányzik: ${missing11.join(', ')}` : '');

  // A12 — dependency cache when dependencies are installed.
  const bad12 = [];
  for (const id of jobIds) {
    const steps = asArray(jobs[id]?.steps);
    if (!steps.some((s) => INSTALL_PATTERN.test(str(s?.run)))) continue;
    const cached = steps.some((s) => (/actions\/setup-node/.test(str(s?.uses)) && s?.with?.cache) || /actions\/cache/.test(str(s?.uses)));
    if (!cached) bad12.push(id);
  }
  add('A12 cache', bad12.length ? 'WARN' : 'PASS', bad12.join('; '));

  // A13 — no e2e / browser job (R2.3, R5.16). Job NAMES are not inspected: the required "Playwright E2E" check is the
  // evidence verifier (R5.17); only what the job runs counts.
  const bad13 = [];
  for (const id of jobIds) {
    for (const s of asArray(jobs[id]?.steps)) {
      if (E2E_PATTERN.test(`${str(s?.run)} ${str(s?.uses)}`)) bad13.push(`${id} / ${s.name ?? s.uses ?? 'run'}`);
    }
    for (const svc of Object.values(jobs[id]?.services ?? {})) if (E2E_PATTERN.test(str(svc?.image))) bad13.push(`${id}: service ${svc.image}`);
  }
  add('A13 nincs E2E', bad13.length ? 'FAIL' : 'PASS', bad13.join('; '));

  // E2E-LOCAL-MODEL-USE S2.2 — E2E MUST NOT execute in GitHub Actions / Copilot / cloud runners: besides A13 (steps / services),
  // the whole workflow text (comments and `name:` lines excluded — the required "Playwright E2E" check is only a name) must not
  // reference a browser-test tool, an E2E script, a browser cache or the shard planner (env, with:, matrix, inline scripts).
  const code = flat.split('\n').map((l) => stripComment(l)).filter((l) => !/^\s*-?\s*name:/.test(l)).join('\n');
  const s22 = [...new Set([...code.matchAll(S22_PATTERN)].map((m) => m[0]))];
  add('S2.2 E2E sehol', s22.length ? 'FAIL' : 'PASS', s22.length ? `E2E-hivatkozás: ${s22.join(', ')}` : '');

  // R5.4 — no run on draft PRs / for the Actions bot (directly or through `needs`); the evidence verifier always runs.
  if (hasPR) {
    const guarded = new Map();
    const isGuarded = (id, seen = new Set()) => {
      if (guarded.has(id)) return guarded.get(id);
      if (seen.has(id)) return false;
      seen.add(id);
      const j = jobs[id] ?? {};
      const ok = draftBotGuard(j.if) || asArray(j.needs).some((n) => isGuarded(n, seen));
      guarded.set(id, ok);
      return ok;
    };
    const bad = jobIds.filter((id) => !ALWAYS_RUN_JOBS.includes(id) && !isGuarded(id));
    add('R5.4 draft/bot', bad.length ? 'FAIL' : 'PASS', bad.join('; '));
  }

  // R7.1 — no Copilot code review request anywhere in a workflow (comments excluded).
  const r71 = [...new Set([...flat.split('\n').map((l) => stripComment(l)).join('\n').matchAll(COPILOT_REVIEW_PATTERN)].map((m) => m[0]))];
  add('R7.1 nincs Copilot-review', r71.length ? 'FAIL' : 'PASS', r71.length ? `Copilot reviewer-kérés: ${r71.join(', ')}` : '');

  // R5.13 — least privilege.
  const perms = wf.permissions;
  if (perms == null) add('R5.13 permissions', 'FAIL', 'nincs workflow-szintű permissions');
  else if (perms === 'write-all' || (typeof perms === 'object' && perms.contents === 'write')) add('R5.13 permissions', 'FAIL', 'contents: write / write-all');
  else {
    const writes = [perms, ...jobIds.map((id) => jobs[id]?.permissions)].filter((p) => p && typeof p === 'object')
      .flatMap((p) => Object.entries(p).filter(([, v]) => v === 'write').map(([k]) => k));
    const jobContentsWrite = jobIds.some((id) => jobs[id]?.permissions?.contents === 'write' || jobs[id]?.permissions === 'write-all');
    if (jobContentsWrite) add('R5.13 permissions', 'FAIL', 'job-szintű contents: write');
    else {
      // Writes granted only at job level (top level read-only) are least privilege; a top-level write is a warning.
      const topWrites = typeof perms === 'object' ? Object.entries(perms).filter(([, v]) => v === 'write').map(([k]) => k) : [];
      add('R5.13 permissions', topWrites.length ? 'WARN' : 'PASS', topWrites.length ? `workflow-szintű írás: ${topWrites.join(', ')}`
        : writes.length ? `csak job-szintű írás: ${[...new Set(writes)].join(', ')}` : '');
    }
  }

  return rows;
}

/** Cross-file rules: the required names are reportable by ci.yml and (for docs-only PRs) by ci-docs.yml; ignore lists agree. */
export function auditRequired(files) {
  const rows = [];
  const parsed = new Map();
  for (const [f, t] of files) { try { parsed.set(basename(f), parseWorkflowYaml(t)); } catch { /* reported per file */ } }
  for (const name of ['ci.yml', 'ci-docs.yml']) {
    const wf = parsed.get(name);
    if (!wf) { rows.push({ file: name, check: 'KÖTELEZŐ checkek', status: 'FAIL', note: 'a workflow hiányzik' }); continue; }
    const names = Object.entries(wf.jobs ?? {}).flatMap(([id, j]) => nameCandidates(j, id));
    const missing = REQUIRED_CHECKS.filter((n) => !names.includes(n));
    const dup = REQUIRED_CHECKS.filter((n) => names.filter((x) => x === n).length > 1);
    rows.push({ file: name, check: 'KÖTELEZŐ checkek', status: missing.length || dup.length ? 'FAIL' : 'PASS', note: [missing.length ? `hiányzik: ${missing.join(', ')}` : '', dup.length ? `többször: ${dup.join(', ')}` : ''].filter(Boolean).join('; ') });
  }
  const ci = parsed.get('ci.yml');
  if (ci) {
    for (const [name, [id, mode]] of Object.entries(EVIDENCE_JOBS)) {
      const job = ci.jobs?.[id];
      const runs = asArray(job?.steps).map((st) => str(st?.run)).join('\n');
      const ok = job && str(job.name) === name && job.if == null && new RegExp(`verify-evidence\\.mjs --check ${mode}\\b`).test(runs);
      rows.push({ file: 'ci.yml', check: `R5.17 ${name}`, status: ok ? 'PASS' : 'FAIL', note: ok ? `${id} mindig fut (nincs if), --check ${mode}` : `a „${name}” job (${id}) a verify-evidence.mjs --check ${mode}-ot futtassa, if nélkül` });
    }
  }
  return rows;
}

function findActionlint() {
  const cands = [process.env.ACTIONLINT, 'actionlint'].filter(Boolean);
  for (const c of cands) {
    const r = spawnSync(c, ['-version'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  return null;
}

export function runActionlint(paths) {
  const bin = findActionlint();
  if (!bin) return [{ file: '*', check: 'actionlint', status: 'WARN', note: 'actionlint nem elérhető (PATH / ACTIONLINT) — telepítés: winget install rhysd.actionlint' }];
  const r = spawnSync(bin, ['-no-color', '-oneline', ...paths], { encoding: 'utf8' });
  if (r.status === 0) return [{ file: '*', check: 'actionlint', status: 'PASS', note: '' }];
  const lines = `${r.stdout}${r.stderr}`.trim().split(/\r?\n/).filter(Boolean);
  return [{ file: '*', check: 'actionlint', status: 'FAIL', note: lines.slice(0, 8).join(' | ') }];
}

export function formatTable(rows) {
  const w = [Math.max(4, ...rows.map((r) => r.file.length)), Math.max(5, ...rows.map((r) => r.check.length)), 6];
  const line = (a, b, c, d) => `${a.padEnd(w[0])}  ${b.padEnd(w[1])}  ${c.padEnd(w[2])}  ${d}`.trimEnd();
  return [line('file', 'check', 'status', 'note'), ...rows.map((r) => line(r.file, r.check, r.status, r.note))].join('\n');
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const noLint = argv.includes('--no-actionlint');
  const di = argv.indexOf('--dir');
  const dir = resolve(di >= 0 ? argv[di + 1] : join(process.cwd(), '.github', 'workflows'));
  const explicit = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--dir');
  const paths = explicit.length ? explicit.map((p) => resolve(p))
    : existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort().map((f) => join(dir, f)) : [];
  if (!paths.length) { log('[gate:workflows] nincs workflow-fájl'); return 0; }
  const files = paths.map((p) => [p, readFileSync(p, 'utf8')]);
  const rows = files.flatMap(([p, t]) => auditWorkflow(basename(p), t));
  if (!explicit.length) rows.push(...auditRequired(files));
  if (!noLint) rows.push(...runActionlint(paths));
  log(formatTable(rows));
  const fails = rows.filter((r) => r.status === 'FAIL').length;
  const warns = rows.filter((r) => r.status === 'WARN').length;
  log(`[gate:workflows] ${fails ? 'FAIL' : 'PASS'} — ${paths.length} workflow, ${fails} FAIL, ${warns} WARN (GH-COST-GUARD R6)`);
  return fails ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main());
