#!/usr/bin/env node
// GH-COST-GUARD E1 (docs/specs/2026-12-02-gh-g1g2-kapuk.md): `.gate/evidence.json` from the run record that
// `npm run gate:full` wrote (`.gate/full-run.json`). Mechanical conversion only (E1.2): the record must belong to the
// current HEAD and tree, be ≤ 24 h old and carry an intact digest; nothing is ever written by hand.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SPEC = 'GH-COST-GUARD/2.1.0';
export const REQUIRED_CHECKS = ['lint', 'typecheck', 'unit', 'build', 'e2e', 'audit', 'secrets'];
// local job id -> E1 check name (required first, then the extra local jobs under their own names)
const MAP = { lint: 'lint', typecheck: 'typecheck', 'unit-tests': 'unit', build: 'build', e2e: 'e2e', audit: 'audit', secrets: 'secrets', 'learning-db': 'integration' };

function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

export function digest(run) {
  const { run_digest: _d, ...rest } = run;
  return createHash('sha256').update(canonical(rest)).digest('hex');
}

export function checkRun(run, { head, tree, now = Date.now() }) {
  const p = [];
  if (run.sha !== head) p.push(`run head ${String(run.sha).slice(0, 10)} != HEAD ${String(head).slice(0, 10)} — run gate:full again`);
  if (run.tree !== tree) p.push('run tree != HEAD^{tree}');
  const age = now - Date.parse(run.finishedAt || run.startedAt);
  if (!(age >= 0 && age <= 24 * 3600e3)) p.push('run older than 24 h');
  if (run.run_digest !== digest(run)) p.push('run_digest mismatch: the run record was edited (E1.2/E1.3)');
  return p;
}

export function toEvidence(run, { repo = 'kosazoltan/WEBSULI', host = hostname(), agent = process.env.GATE_AGENT || 'hermes-subagent', now = new Date() } = {}) {
  const checks = [];
  const add = (name, j) => {
    const c = { name, cmd: j?.cmd ?? '(not run)', exit: j ? (Number.isInteger(j.exit) ? j.exit : j.status === 'PASS' ? 0 : 1) : 1, duration_s: j ? Math.round(j.ms / 100) / 10 : 0 };
    if (name === 'unit') Object.assign(c, { passed: j?.counts?.passed ?? 0, failed: j?.counts?.failed ?? 0, skipped: j?.counts?.skipped ?? 0 });
    if (name === 'e2e') Object.assign(c, { passed: j?.counts?.passed ?? 0, failed: j?.counts?.failed ?? (j ? 0 : 1), flaky: j?.counts?.flaky ?? 0 });
    checks.push(c);
  };
  const byName = Object.fromEntries(Object.entries(run.jobs || {}).map(([id, j]) => [MAP[id] || id, j]));
  for (const name of REQUIRED_CHECKS) add(name, byName[name]);
  for (const [name, j] of Object.entries(byName)) if (!REQUIRED_CHECKS.includes(name)) add(name, j);
  const e2e = checks.find((c) => c.name === 'e2e');
  const pass = checks.every((c) => c.exit === 0) && e2e.failed === 0 && e2e.flaky === 0;
  return { spec: SPEC, repo, gate: 'G2', head_sha: run.sha, merge_result_sha: null, timestamp_utc: now.toISOString(), host, agent, checks, result: pass ? 'PASS' : 'FAIL' };
}

/** The PR-body section (G3.4) in the format #844's verify-evidence reads: head_sha, e2e p/t, result. */
export function prSection(ev) {
  const e2e = ev.checks.find((c) => c.name === 'e2e');
  const total = (e2e?.passed ?? 0) + (e2e?.failed ?? 0) + (e2e?.flaky ?? 0);
  return ['## Helyi kapu eredmény', `- head_sha: ${ev.head_sha}`, `- e2e: ${e2e?.passed ?? 0}/${total} (flaky ${e2e?.flaky ?? 0})`,
    ...ev.checks.map((c) => `- ${c.name}: ${c.exit === 0 ? 'PASS' : 'FAIL'} (${c.duration_s} s)`), `- result: ${ev.result}`].join('\n');
}

export function validateEvidence(ev) {
  const p = [];
  const keys = ['spec', 'repo', 'gate', 'head_sha', 'merge_result_sha', 'timestamp_utc', 'host', 'agent', 'checks', 'result'];
  if (JSON.stringify(Object.keys(ev)) !== JSON.stringify(keys)) p.push('keys differ from E1');
  if (ev.spec !== SPEC) p.push('spec');
  if (!/^[0-9a-f]{40}$/.test(ev.head_sha)) p.push('head_sha');
  for (const n of REQUIRED_CHECKS) if (!ev.checks.some((c) => c.name === n)) p.push(`check ${n} missing`);
  if (!['PASS', 'FAIL'].includes(ev.result)) p.push('result');
  return p;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const git = (a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  let run;
  try { run = JSON.parse(readFileSync(join(root, '.gate', 'full-run.json'), 'utf8')); } catch { console.error('no .gate/full-run.json — run `npm run gate:full` first'); process.exit(1); }
  const problems = checkRun(run, { head: git(['rev-parse', 'HEAD']), tree: git(['rev-parse', 'HEAD^{tree}']) });
  if (problems.length) { for (const x of problems) console.error(`E1 BLOCK: ${x}`); process.exit(1); }
  const ev = toEvidence(run);
  const v = validateEvidence(ev);
  if (v.length) { console.error(`E1 schema: ${v.join(', ')}`); process.exit(1); }
  mkdirSync(join(root, '.gate'), { recursive: true });
  writeFileSync(join(root, '.gate', 'evidence.json'), `${JSON.stringify(ev, null, 2)}\n`);
  writeFileSync(join(root, '.gate', 'pr-section.md'), `${prSection(ev)}\n`);
  console.log(`.gate/evidence.json: ${ev.result} head ${ev.head_sha.slice(0, 10)} (${ev.checks.length} checks); PR section: .gate/pr-section.md`);
  process.exit(ev.result === 'PASS' ? 0 : 1);
}
