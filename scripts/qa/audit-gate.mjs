#!/usr/bin/env node
// G2.6 audit gate (docs/specs/2026-12-02-gh-g1g2-kapuk.md): `npm audit --omit=dev` high/critical items fail unless a named,
// unexpired exception (package + every advisory ID) exists in scripts/qa/audit-exceptions.json (owner decision 2026-12-02).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MAX_LEJARAT = '2027-01-01';

/** High/critical items of an `npm audit --json` report: [{ package, severity, advisories[] }]. */
export function highItems(audit) {
  return Object.values(audit.vulnerabilities || {})
    .filter((v) => v.severity === 'high' || v.severity === 'critical')
    .map((v) => ({
      package: v.name,
      severity: v.severity,
      advisories: [...new Set(v.via.filter((x) => typeof x === 'object').map((x) => String(x.url || '').split('/').pop()))].sort(),
      // npm audit: `fixAvailable` is false when no fixed version is reachable, otherwise true / { name, version, isSemVerMajor }.
      fixable: Boolean(v.fixAvailable),
    }));
}

/** Problems (empty = PASS): uncovered package, fixable item under an exception, new advisory, expired / over-long / malformed exception. */
export function auditProblems(items, exceptions, today = new Date().toISOString().slice(0, 10)) {
  const out = [];
  for (const it of items) {
    const e = exceptions.find((x) => x.package === it.package);
    if (!e) { out.push(`${it.severity} ${it.package} (${it.advisories.join(', ') || 'transitive'}) has no exception`); continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.lejarat || '') || e.lejarat > MAX_LEJARAT) { out.push(`${it.package}: exception without a valid lejarat ≤ ${MAX_LEJARAT}`); continue; }
    if (e.lejarat < today) { out.push(`${it.package}: exception expired on ${e.lejarat}`); continue; }
    // Dependency guide 0.4 (docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md): suppress only what has NO fixed version.
    if (it.fixable) { out.push(`${it.package}: a fix exists (npm audit fixAvailable) — exception not allowed, upgrade instead`); continue; }
    const fresh = it.advisories.filter((a) => !(e.advisories || []).includes(a));
    if (fresh.length) out.push(`${it.package}: new advisory ${fresh.join(', ')} not in the exception`);
  }
  return out;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  // --package-lock-only: the lockfile is what production installs; a worktree's node_modules may be stale or a junction to
  // another checkout's tree (measured 2026-12-03: 3 phantom items from a stale node_modules after #813).
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['audit', '--package-lock-only', '--omit=dev', '--json'],
    { cwd: join(root, 'source'), encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  let audit;
  try { audit = JSON.parse(r.stdout); } catch { console.error(`audit: npm audit produced no JSON (exit ${r.status})`); process.exit(2); }
  const items = highItems(audit);
  const ex = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'audit-exceptions.json'), 'utf8')).kivetelek;
  const problems = auditProblems(items, ex);
  for (const p of problems) console.log(`AUDIT FAIL ${p}`);
  console.log(`audit: ${items.length} high/critical item(s), ${items.length - problems.length} under a named exception, ${problems.length} blocking`);
  process.exit(problems.length ? 1 : 0);
}
