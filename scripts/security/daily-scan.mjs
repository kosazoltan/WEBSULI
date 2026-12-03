#!/usr/bin/env node
// Daily local dependency + secret scan (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 5: at most once a day, locally, never
// per commit in CI). Scans a `git archive` export of origin/main (no worktrees, no node_modules) with
//   trivy (fixable HIGH/CRITICAL), osv-scanner (all ecosystems, lockfile-based), npm audit (full tree + --omit=dev),
// and gitleaks on the repository history. Output: <out>/<YYYY-MM-DD>/napi/{trivy.json,osv.json,npm-audit*.json,gitleaks.json,
// summary.json}. The cron is set up by the main session (docs/security/README.md); this script only scans and reports.
//
// Usage: node scripts/security/daily-scan.mjs [--ref origin/main] [--out D:/tmp/fuggoseg-biztonsag] [--force] [--no-fetch]
// Exit: 0 clean (or already ran today), 1 findings (fixable HIGH/CRITICAL, leaks, prod audit high), 2 environment error.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NPM, defaultOutRoot, exportTree, run, today } from './lib.mjs';
import { findings, trivyArgs } from './trivy-gate.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };

/** Summary numbers from the raw reports (pure, unit-tested). */
export function summarize({ trivy, osv, auditFull, auditProd, leaks }) {
  const t = findings(trivy);
  const osvVulns = (osv?.results || []).flatMap((r) => (r.packages || []).flatMap((p) => (p.vulnerabilities || []).map((v) => ({ pkg: p.package?.name, eco: p.package?.ecosystem, id: v.id }))));
  const meta = (a) => a?.metadata?.vulnerabilities || {};
  return {
    trivyFixableHighCritical: t.length,
    trivyCritical: t.filter((f) => f.severity === 'CRITICAL').length,
    trivyPackages: [...new Set(t.map((f) => `${f.pkg}@${f.installed}`))].sort(),
    osvVulnerabilities: osvVulns.length,
    osvEcosystems: [...new Set(osvVulns.map((v) => v.eco))].sort(),
    npmAuditFull: meta(auditFull),
    npmAuditProd: meta(auditProd),
    gitleaksLeaks: Array.isArray(leaks) ? leaks.length : null,
  };
}

export function verdict(s) {
  const reasons = [];
  if (s.trivyFixableHighCritical) reasons.push(`trivy ${s.trivyFixableHighCritical} fixable HIGH/CRITICAL`);
  if ((s.npmAuditProd.high || 0) + (s.npmAuditProd.critical || 0)) reasons.push(`npm audit --omit=dev ${s.npmAuditProd.high || 0} high / ${s.npmAuditProd.critical || 0} critical (exceptions: scripts/qa/audit-exceptions.json)`);
  if (s.gitleaksLeaks) reasons.push(`gitleaks ${s.gitleaksLeaks} leak(s)`);
  return reasons;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const ref = arg('--ref', 'origin/main');
  const dir = join(arg('--out', defaultOutRoot('fuggoseg-biztonsag')), today(), 'napi');
  if (existsSync(join(dir, 'summary.json')) && !process.argv.includes('--force')) {
    console.log(`daily-scan: already ran today -> ${join(dir, 'summary.json')} (use --force to repeat)`); process.exit(0);
  }
  for (const tool of ['trivy', 'osv-scanner', 'gitleaks']) {
    if (run(tool, ['--version']).code === null && run(tool, ['version']).code === null) { console.error(`daily-scan: ${tool} missing — environment error`); process.exit(2); }
  }
  mkdirSync(dir, { recursive: true });
  if (!process.argv.includes('--no-fetch')) run('git', ['fetch', 'origin', '--quiet'], { cwd: root });
  let sha;
  try { sha = exportTree(root, ref, join(dir, 'src')); } catch (e) { console.error(`daily-scan: ${e.message}`); process.exit(2); }
  const src = join(dir, 'src');
  const save = (name, text) => { writeFileSync(join(dir, name), text); return text; };
  const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const trivy = json(save('trivy.json', run('trivy', trivyArgs('.'), { cwd: src }).stdout));
  const osv = json(save('osv.json', run('osv-scanner', ['scan', '--recursive', '--format', 'json', '.'], { cwd: src }).stdout));
  const auditFull = json(save('npm-audit-full.json', run(NPM, ['audit', '--package-lock-only', '--json'], { cwd: join(src, 'source') }).stdout));
  const auditProd = json(save('npm-audit-prod.json', run(NPM, ['audit', '--package-lock-only', '--omit=dev', '--json'], { cwd: join(src, 'source') }).stdout));
  const gl = run('gitleaks', ['git', '--redact', '--no-banner', '--report-format', 'json', '--report-path', join(dir, 'gitleaks.json'), '--log-opts', ref], { cwd: root });
  const leaks = existsSync(join(dir, 'gitleaks.json')) ? json(readFileSync(join(dir, 'gitleaks.json'), 'utf8')) : null;
  if (!trivy || !osv || !auditFull || !auditProd || leaks === null) {
    console.error(`daily-scan: a scanner produced no JSON (trivy ${!!trivy}, osv ${!!osv}, audit ${!!auditFull}/${!!auditProd}, gitleaks ${gl.code})`); process.exit(2);
  }
  const s = { date: today(), ref, sha, ...summarize({ trivy, osv, auditFull, auditProd, leaks }) };
  s.reasons = verdict(s);
  writeFileSync(join(dir, 'summary.json'), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`daily-scan ${sha.slice(0, 8)}: trivy ${s.trivyFixableHighCritical} (${s.trivyCritical} CRITICAL), osv ${s.osvVulnerabilities}, npm audit prod ${s.npmAuditProd.high || 0}H/${s.npmAuditProd.critical || 0}C, full ${s.npmAuditFull.total || 0}, gitleaks ${s.gitleaksLeaks} -> ${s.reasons.length ? `FINDINGS: ${s.reasons.join('; ')}` : 'CLEAN'}`);
  process.exit(s.reasons.length ? 1 : 0);
}
