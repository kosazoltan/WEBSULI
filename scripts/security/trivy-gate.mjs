#!/usr/bin/env node
// Trivy vulnerability gate (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 5: machine gate before push / PR).
//   trivy fs --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 <repo>
// on the repository's own tree only: .claude/ (80+ agent worktrees with their own lockfiles) and node_modules are skipped —
// measured 2026-12-03: scanning the main checkout root with worktrees reports 3492 HIGH / 158 CRITICAL instead of 18 / 2.
// Exit: 0 = no fixable HIGH/CRITICAL, 1 = findings (blocks), 2 = environment error (trivy missing / no JSON).
// Suppression only for advisories without a fixed version (--ignore-unfixed already drops those); a `.trivyignore.yaml`
// entry needs `statement` + `expired_at` (checked here).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SKIP_DIRS = ['.claude', 'node_modules', 'source/node_modules', '.gate', 'source/dist', 'dist'];

export function trivyArgs(target, { format = 'json' } = {}) {
  const args = ['fs', '--quiet', '--scanners', 'vuln', '--severity', 'HIGH,CRITICAL', '--ignore-unfixed', '--exit-code', '1',
    '--format', format];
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

/** `.trivyignore.yaml` rules without statement / expiry, or already expired (text check, no YAML dependency). */
export function ignoreFileProblems(text, today = new Date().toISOString().slice(0, 10)) {
  const problems = [];
  const blocks = text.split(/\n\s*-\s+id:\s*/).slice(1);
  for (const b of blocks) {
    const id = b.split(/\s/)[0];
    const exp = /expired_at:\s*"?(\d{4}-\d{2}-\d{2})/.exec(b)?.[1];
    if (!/statement:\s*\S/.test(b)) problems.push(`${id}: no statement (reason)`);
    if (!exp) problems.push(`${id}: no expired_at`);
    else if (exp < today) problems.push(`${id}: expired on ${exp}`);
  }
  return problems;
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
  const ign = join(target, '.trivyignore.yaml');
  const ignProblems = existsSync(ign) ? ignoreFileProblems(readFileSync(ign, 'utf8')) : [];
  for (const p of ignProblems) console.log(`TRIVY FAIL .trivyignore.yaml ${p}`);
  const r = runTrivy(target);
  if (r.env) { console.error(`TRIVY ENV ${r.env}`); process.exit(2); }
  for (const f of r.items) console.log(`TRIVY FAIL ${f.severity} ${f.pkg} ${f.installed} -> ${f.fixed} ${f.id} [${f.target}]`);
  const crit = r.items.filter((f) => f.severity === 'CRITICAL').length;
  console.log(`trivy: ${r.items.length} fixable HIGH/CRITICAL (${r.items.length - crit} HIGH, ${crit} CRITICAL), trivy exit ${r.status}`);
  process.exit(r.items.length || r.status !== 0 || ignProblems.length ? 1 : 0);
}
