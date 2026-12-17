#!/usr/bin/env node
// Trivy vulnerability gate (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 5: machine gate before push / PR).
//   trivy fs --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 <repo>
// on the repository's own tree only: .claude/ (80+ agent worktrees with their own lockfiles) and node_modules are skipped —
// measured 2026-12-03: scanning the main checkout root with worktrees reports 3492 HIGH / 158 CRITICAL instead of 18 / 2.
// Exit: 0 = no fixable HIGH/CRITICAL, 1 = findings (blocks), 2 = environment error (trivy missing / no JSON).
// Suppression only for advisories without a fixed version (--ignore-unfixed already drops those); a `.trivyignore.yaml`
// entry needs `statement` + `expired_at` (checked here).
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SKIP_DIRS = ['.claude', 'node_modules', 'source/node_modules', '.gate', 'source/dist', 'dist'];

export function trivyArgs(target, { format = 'json' } = {}) {
  const args = ['fs', '--quiet', '--scanners', 'vuln', '--severity', 'HIGH,CRITICAL', '--ignore-unfixed', '--exit-code', '1',
    // Never let an implicit project ignore file hide a fixable finding, including in the daily scan.
    '--ignorefile=', '--format', format];
  for (const d of SKIP_DIRS) args.push('--skip-dirs', d);
  args.push(target);
  return args;
}

/** [{ target, pkg, installed, fixed, severity, id }] from a trivy JSON report. */
export function findings(report) {
  const out = [];
  for (const r of report?.Results || []) {
    for (const v of r.Vulnerabilities || []) {
      out.push({ target: r.Target, pkg: v.PkgName, installed: v.InstalledVersion, fixed: v.FixedVersion, severity: v.Severity, id: v.VulnerabilityID });
    }
  }
  return out;
}

// Parse complete YAML records so field order, comments and multiline values cannot hide missing metadata.
export function ignoreFileProblems(text, today = new Date().toISOString().slice(0, 10)) {
  let sections;
  try {
    const { parse } = createRequire(join(root, 'source', 'package.json'))('yaml');
    sections = parse(text, { maxAliasCount: 0, uniqueKeys: true });
  } catch {
    return ['invalid YAML or missing YAML parser'];
  }
  if (!sections || typeof sections !== 'object' || Array.isArray(sections)) return ['expected a mapping of exception lists'];
  const problems = [];
  for (const [section, rules] of Object.entries(sections)) {
    if (!Array.isArray(rules)) { problems.push(section + ': expected a list'); continue; }
    for (const rule of rules) {
      if (typeof rule?.id !== 'string' || !rule.id.trim()) { problems.push(section + ': missing id'); continue; }
      const { id, statement, expired_at: exp } = rule;
      if (typeof statement !== 'string' || !statement.trim()) problems.push(id + ': no statement (reason)');
      if (typeof exp !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(exp) || !Number.isFinite(Date.parse(exp)) ||
          new Date(exp).toISOString().slice(0, 10) !== exp) problems.push(id + ': missing or invalid expired_at');
      else if (exp < today) problems.push(id + ': expired on ' + exp);
    }
  }
  return problems;
}

export function ignorePolicyProblems(target) {
  const issues = [];
  if (existsSync(join(target, '.trivyignore'))) issues.push('.trivyignore is not permitted');
  const yaml = join(target, '.trivyignore.yaml');
  if (existsSync(yaml)) {
    for (const problem of ignoreFileProblems(readFileSync(yaml, 'utf8'))) issues.push('.trivyignore.yaml ' + problem);
  }
  return issues;
}

export function runTrivy(target = root, spawn = spawnSync) {
  const r = spawn('trivy', trivyArgs(target), { cwd: target, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status === null) return { env: `trivy not runnable (${r.error?.code || 'no exit code'}) — install trivy (winget install AquaSecurity.Trivy)` };
  let report;
  try { report = JSON.parse(r.stdout); } catch { return { env: `trivy produced no JSON (exit ${r.status}): ${String(r.stderr).slice(0, 300)}` }; }
  return { status: r.status, items: findings(report) };
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const target = process.argv[2] ? resolve(process.argv[2]) : root;
  const ignProblems = ignorePolicyProblems(target);
  for (const problem of ignProblems) console.log('TRIVY FAIL ' + problem);
  const r = runTrivy(target);
  if (r.env) { console.error(`TRIVY ENV ${r.env}`); process.exit(2); }
  for (const f of r.items) console.log(`TRIVY FAIL ${f.severity} ${f.pkg} ${f.installed} -> ${f.fixed} ${f.id} [${f.target}]`);
  const crit = r.items.filter((f) => f.severity === 'CRITICAL').length;
  console.log(`trivy: ${r.items.length} fixable HIGH/CRITICAL (${r.items.length - crit} HIGH, ${crit} CRITICAL), trivy exit ${r.status}`);
  process.exit(r.items.length || r.status !== 0 || ignProblems.length ? 1 : 0);
}
