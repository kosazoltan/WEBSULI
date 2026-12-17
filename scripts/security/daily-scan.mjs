#!/usr/bin/env node
// Daily local dependency + secret scan (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md 5: at most once a day, locally, never
// per commit in CI). Scans a private checkout-index export of origin/main (no worktrees, no node_modules) with
//   trivy (fixable HIGH/CRITICAL), osv-scanner (all ecosystems, lockfile-based), npm audit (full tree + --omit=dev),
// and gitleaks on the repository history. Output: <out>/<YYYY-MM-DD>/napi/{trivy.json,osv.json,npm-audit*.json,gitleaks.json,
// summary.json}. The cron is set up by the main session (docs/security/README.md); this script only scans and reports.
//
// Usage: node scripts/security/daily-scan.mjs [--ref origin/main] [--out D:/tmp/fuggoseg-biztonsag] [--force] [--no-fetch]
// Exit: 0 clean, 1 findings, 2 environment error or unusable report. Cached reports retain their status.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NPM, defaultOutRoot, run, today, withExportedTree } from './lib.mjs';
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

const count = (n) => Number.isSafeInteger(n) && n >= 0;
const auditCounts = (a) => count(a?.high) && count(a.critical) && count(a.total);

/** A repeated invocation must not turn a finding, an interrupted scan or a malformed summary into success. */
export function dailyReportCode(s, date, ref) {
  if (!s || s.error || s.date !== date || s.ref !== ref || typeof s.sha !== 'string' || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(s.sha)) return 2;
  if (![s.reasons, s.trivyPackages, s.osvEcosystems].every(Array.isArray)) return 2;
  if (![s.trivyFixableHighCritical, s.trivyCritical, s.osvVulnerabilities, s.gitleaksLeaks].every(count) ||
      s.trivyCritical > s.trivyFixableHighCritical || !auditCounts(s.npmAuditProd) || !auditCounts(s.npmAuditFull)) return 2;
  return s.reasons.length || verdict(s).length ? 1 : 0;
}

function scan({ sha, src, scratch }, dir, exec) {
  const report = (name, result, text = result.stdout) => {
    writeFileSync(join(dir, name), text);
    if (![0, 1].includes(result.code)) throw new Error(`${name}: scanner failed (exit ${result.code})`);
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`${name}: invalid JSON`); }
    if (!data || data.error) throw new Error(`${name}: scanner returned an error`);
    return data;
  };
  const t = exec('trivy', trivyArgs('.'), { cwd: src });
  const trivy = report('trivy.json', t);
  const osv = report('osv.json', exec('osv-scanner', ['scan', '--recursive', '--format', 'json', '.'], { cwd: src }));
  const audit = (...flags) => exec(NPM, ['audit', '--package-lock-only', ...flags, '--json'], { cwd: join(src, 'source') });
  const auditFull = report('npm-audit-full.json', audit());
  const auditProd = report('npm-audit-prod.json', audit('--omit=dev'));
  // An old output file must never stand in for the current gitleaks run.
  const path = join(scratch, 'gitleaks.json');
  const gl = exec('gitleaks', ['git', '--redact', '--no-banner', '--report-format', 'json', '--report-path', path, '--log-opts', sha], { cwd: root });
  const leaks = report('gitleaks.json', gl, readFileSync(path, 'utf8'));
  if (!Array.isArray(trivy.Results) || !Array.isArray(osv.results) || !Array.isArray(leaks) ||
      (t.code === 1 && !findings(trivy).length) || (gl.code === 1 && !leaks.length)) throw new Error('incomplete scanner reports');
  return { sha, ...summarize({ trivy, osv, auditFull, auditProd, leaks }) };
}

export function dailyScan({ dir, ref, date, force, noFetch }, exec = run) {
  const file = join(dir, 'summary.json');
  try {
    if (!force && existsSync(file)) {
      const code = dailyReportCode(JSON.parse(readFileSync(file, 'utf8')), date, ref);
      console.log(`daily-scan: previous result ${code} -> ${file} (use --force to repeat)`);
      return code;
    }
    mkdirSync(dir, { recursive: true });
    // Claim this day exclusively unless forced. Even an interrupted forced rerun invalidates the previous verdict.
    writeFileSync(file, JSON.stringify({ date, ref, error: 'scan incomplete' }) + '\n', { flag: force ? 'w' : 'wx' });
    for (const tool of ['trivy', 'osv-scanner', 'gitleaks']) {
      if (exec(tool, ['--version']).code === null && exec(tool, ['version']).code === null) throw new Error(`${tool} missing`);
    }
    if (!noFetch && exec('git', ['fetch', 'origin', '--quiet'], { cwd: root }).code !== 0) throw new Error('git fetch failed');
    const s = { date, ref, ...withExportedTree(root, ref, dir, (tree) => scan(tree, dir, exec), exec) };
    s.reasons = verdict(s);
    const code = dailyReportCode(s, date, ref);
    if (code === 2) throw new Error('invalid daily summary');
    writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`);
    console.log(`daily-scan ${s.sha.slice(0, 8)}: trivy ${s.trivyFixableHighCritical} (${s.trivyCritical} CRITICAL), osv ${s.osvVulnerabilities}, npm audit prod ${s.npmAuditProd.high}H/${s.npmAuditProd.critical}C, full ${s.npmAuditFull.total}, gitleaks ${s.gitleaksLeaks} -> ${s.reasons.length ? `FINDINGS: ${s.reasons.join('; ')}` : 'CLEAN'}`);
    return code;
  } catch (e) { console.error(`daily-scan: ${e.message}`); return 2; }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const date = today();
  process.exitCode = dailyScan({
    dir: join(arg('--out', defaultOutRoot('fuggoseg-biztonsag')), date, 'napi'),
    ref: arg('--ref', 'origin/main'), date, force: process.argv.includes('--force'), noFetch: process.argv.includes('--no-fetch'),
  });
}
