// GH-COST-GUARD v2 (docs/specs/2026-12-02-gh-cost-guard-g3g4.md): pure decisions for G3 (pre-PR), G4 (pre-merge) and the
// R7 agent limits. No I/O here except the small file helpers at the bottom — the gates and CLIs inject `exec`.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prSection, SPEC as E1_SPEC } from '../../qa/gate-evidence.mjs';

// One source for the E1 version and the PR section format: the E1 writer (`npm run gate:evidence`, #846).
export const SPEC = E1_SPEC;
export const SECTION_TITLE = '## Helyi kapu eredmény';
export const AGENT_MARKER = '<!-- gh-cost-guard:agent-pr -->';
export const AGENT_LABEL = 'agent';
export const APPROVAL_LABEL = 'tulajdonos-jovahagyta';
/** G3.6 limit. Owner 2026-12-06 (form, #343 follow-up): WEBSULI 2 → 6 open agent PRs (public repo → Actions minutes are free;
 * merges stay strictly one at a time). Override: GH_COST_GUARD_MAX_OPEN_PRS (positive integer; anything else → default). */
export const DEFAULT_MAX_OPEN_AGENT_PRS = 6;
export function maxOpenAgentPrs(env = process.env) {
  const n = Number(env.GH_COST_GUARD_MAX_OPEN_PRS);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_OPEN_AGENT_PRS;
}
export const MAX_OPEN_AGENT_PRS = maxOpenAgentPrs();
/** G2.8 daily push budget of the shared `websuli` agent. Owner 2026-12-04 (#328): 30 (12-03: 20, 12-02: 10). Registry test:
 * scripts/ops/tulajdonosi-dontesek.test.mjs. */
export const MAX_PUSHES_PER_DAY = 30;
export const MAX_DISPATCH_PER_DAY = 5;
export const SAME_CI_FAILURE_LIMIT = 3;
export const EVIDENCE_MAX_AGE_MS = 24 * 3600_000;
export const EXIT = Object.freeze({ PR_WAIT: 75, PUSH_LIMIT: 76, DISPATCH_LIMIT: 77, CI_HALT: 78 });

/** Strict once the repo has a `gate:evidence` script (the E1 producer); `GH_COST_GUARD_MODE` overrides. */
export function guardMode({ pkg, env = process.env }) {
  const o = String(env.GH_COST_GUARD_MODE ?? '').toLowerCase();
  if (o === 'strict' || o === 'transition') return o;
  return pkg?.scripts?.['gate:evidence'] ? 'strict' : 'transition';
}

export function readPkg(root) {
  try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')); } catch { return null; }
}

const SHA = /^[0-9a-f]{40}$/;

/**
 * E1 check (G3.1 / G4.3). `gate` G2 → head_sha must equal `headSha`; G4 → also `merge_result_sha` must equal `mergeResultSha`.
 * @returns {{ ok: boolean, reason: string }}
 */
export function checkEvidence(ev, { headSha, now = Date.now(), maxAgeMs = EVIDENCE_MAX_AGE_MS, gate = 'G2', mergeResultSha = null }) {
  if (!ev || typeof ev !== 'object') return { ok: false, reason: 'nincs .gate/evidence.json (vagy nem olvasható JSON)' };
  if (ev.spec !== SPEC) return { ok: false, reason: `spec ≠ ${SPEC} (${ev.spec ?? '—'})` };
  if (!SHA.test(String(ev.head_sha ?? ''))) return { ok: false, reason: 'head_sha hiányzik / nem 40 hex' };
  if (ev.head_sha !== headSha) return { ok: false, reason: `head_sha ${String(ev.head_sha).slice(0, 12)} ≠ HEAD ${String(headSha).slice(0, 12)}` };
  if (gate === 'G4') {
    if (ev.gate !== 'G4') return { ok: false, reason: `gate=${ev.gate ?? '—'} (G4 kell)` };
    if (ev.merge_result_sha !== mergeResultSha) return { ok: false, reason: `merge_result_sha ${String(ev.merge_result_sha).slice(0, 12)} ≠ ${String(mergeResultSha).slice(0, 12)}` };
  }
  const t = Date.parse(ev.timestamp_utc ?? '');
  if (!Number.isFinite(t)) return { ok: false, reason: 'timestamp_utc hiányzik / érvénytelen' };
  if (t > now + 5 * 60_000) return { ok: false, reason: 'timestamp_utc a jövőben' };
  if (now - t > maxAgeMs) return { ok: false, reason: `régebbi ${Math.round(maxAgeMs / 3600_000)} óránál (${ev.timestamp_utc})` };
  if (!Array.isArray(ev.checks) || !ev.checks.length) return { ok: false, reason: 'checks üres' };
  const bad = ev.checks.filter((c) => c.exit !== 0).map((c) => c.name);
  const e2e = ev.checks.find((c) => c.name === 'e2e');
  if (bad.length) return { ok: false, reason: `nem nulla exit: ${bad.join(', ')}` };
  if (e2e && ((e2e.failed ?? 0) > 0 || (e2e.flaky ?? 0) > 0)) return { ok: false, reason: `e2e failed=${e2e.failed ?? 0} flaky=${e2e.flaky ?? 0}` };
  if (ev.result !== 'PASS') return { ok: false, reason: `result=${ev.result ?? '—'}` };
  return { ok: true, reason: `PASS, ${ev.checks.length} lépés, ${new Date(t).toISOString()}` };
}

/** G3.4 section from a valid E1 file: exactly the E1 writer's `.gate/pr-section.md` text (read by #844 verify-evidence). */
export function sectionFromEvidence(ev) { return prSection(ev); }

/** Rows for the PR-body section from an E1 file. */
export function rowsFromEvidence(ev) {
  const rows = (ev.checks ?? []).map((c) => ({ name: c.name, status: c.exit === 0 ? 'PASS' : 'FAIL', seconds: c.duration_s ?? null }));
  const e = (ev.checks ?? []).find((c) => c.name === 'e2e');
  const e2e = e ? { passed: e.passed ?? 0, total: (e.passed ?? 0) + (e.failed ?? 0) } : null;
  return { rows, e2e };
}

/** Rows from the gate runner results (`{ name, status, ms }`) — transition mode, no E1 yet. */
export function rowsFromGate(results) {
  const rows = results.map((r) => ({ name: r.name, status: r.status, seconds: Number.isFinite(r.ms) ? r.ms / 1000 : null }));
  const b = results.filter((r) => /^böngészős út/.test(r.name) && r.status !== 'SKIP');
  return { rows, e2e: null, browserSteps: { passed: b.filter((r) => r.status === 'PASS').length, total: b.length } };
}

export function renderGateSection({ headSha, mode, source, rows, e2e, browserSteps = null, at = new Date().toISOString() }) {
  const lines = [SECTION_TITLE, '', `- head_sha: \`${headSha}\``, `- mód: ${mode === 'strict' ? 'SZIGORÚ (E1 evidence)' : 'ÁTMENET (nincs gate:evidence szkript — a gate:push / gate:pr saját rekordja)'}`,
    `- forrás: ${source}`, `- idő (UTC): ${at}`];
  lines.push(e2e ? `- e2e: ${e2e.passed}/${e2e.total} passed`
    : `- e2e: n/a (E1 nélkül${browserSteps ? `; böngészős út lépések ${browserSteps.passed}/${browserSteps.total} PASS` : ''})`);
  lines.push('', '| Ellenőrzés | Eredmény | Idő |', '|---|---|---|');
  for (const r of rows) lines.push(`| ${String(r.name).replace(/\|/g, '/')} | ${r.status} | ${r.seconds == null ? '—' : `${r.seconds.toFixed(1)} s`} |`);
  // `- result:` line as in the E1 section (#844 verify-evidence); the transition marker above still fails that check.
  lines.push('', `- result: ${rows.length && rows.every((r) => r.status === 'PASS' || r.status === 'SKIP') ? 'PASS' : 'FAIL'}`);
  return lines.join('\n');
}

/** Insert / replace the section (before the last `Független ellenőr:` line if present) and put the agent marker once at the end. */
export function upsertGateSection(body, section) {
  const nl = body.includes('\r\n') ? '\r\n' : '\n';
  let text = body.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== AGENT_MARKER).join('\n');
  // Only a heading LINE is the section — the title quoted inside other text (e.g. an acceptance item) must stay (review #843).
  const all = text.split('\n');
  const start = all.findIndex((l) => l.trim() === SECTION_TITLE);
  if (start >= 0) {
    let end = start + 1;
    while (end < all.length && !/^(## |Független ellenőr:)/.test(all[end])) end += 1;
    all.splice(start, end - start);
    text = all.join('\n');
  }
  text = text.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
  const lines = text.split('\n');
  const li = lines.findLastIndex((l) => /^Független ellenőr:/.test(l));
  if (li >= 0) lines.splice(li, 0, section, '');
  else lines.push('', section);
  return `${lines.join('\n')}\n\n${AGENT_MARKER}\n`.replace(/\n/g, nl);
}

export function isAgentPr(pr) {
  return (pr.labels ?? []).some((l) => (l?.name ?? l) === AGENT_LABEL) || String(pr.body ?? '').includes(AGENT_MARKER);
}

/** G3.6: `existing` (the branch already has an open PR — no new opening), `ok`, or `wait` (≥ max agent PRs open). */
export function decideOpenSlot({ openPrs, branch, max = MAX_OPEN_AGENT_PRS }) {
  if (openPrs.some((p) => p.headRefName === branch)) return { action: 'existing', count: null, numbers: [] };
  const agent = openPrs.filter(isAgentPr).map((p) => p.number);
  return { action: agent.length >= max ? 'wait' : 'ok', count: agent.length, numbers: agent };
}

// ---- G4.5 human approval -------------------------------------------------------------------------------------------
export const APPROVAL_RULES = [
  { re: /^\.github\/workflows\//, why: 'workflow-fájl' },
  { re: /^source\/migrations\//, why: 'migráció' },
  { re: /^source\/server\/(?:.*\/)?[^/]*(?:auth|oauth)[^/]*$/i, why: 'auth-kód' },
  { re: /^source\/shared\/run-budget\.ts$|^source\/server\/studio\/gates\/run-budget/, why: 'pénz / költségplafon (futáskeret)' },
  { re: /(?:^|\/)render\.yaml$|(?:^|\/)vercel\.json$/, why: 'deploy-konfig' },
];
// Money lines (measured on the 51 open PRs, 2026-12-02): a bare `budget` hit length / word budgets (#805, #815) — only USD amounts,
// cost ceilings, billing and the run-budget API count; comment-only lines do not.
const MONEY_LINE = /\b(?:[A-Za-z]*Usd[A-Za-z]*|USD|costCeiling|costCap|billing[A-Za-z]*|runBudget|budgetAlerts?|budgetVerdict|trialBudget[A-Za-z]*)\b/;
const COMMENT_LINE = /^[+-]\s*(?:\/\/|\/?\*)/;
const MONEY_SCOPE = /^source\/(?:server|shared)\/(?!.*(?:\.test\.|\/tests?\/|fixtures?\/)).*\.(?:ts|mts|js|mjs)$/;

/** @param files [{ path, patch? }] → distinct reasons (`<ok>: <fájl>`), first file per reason. */
export function approvalReasons(files) {
  const out = new Map();
  for (const f of files) {
    for (const r of APPROVAL_RULES) if (r.re.test(f.path) && !out.has(r.why)) out.set(r.why, f.path);
    if (!out.has('pénz / költségplafon') && MONEY_SCOPE.test(f.path) && typeof f.patch === 'string'
      && f.patch.split('\n').some((l) => /^[+-](?![+-])/.test(l) && !COMMENT_LINE.test(l) && MONEY_LINE.test(l))) out.set('pénz / költségplafon', f.path);
  }
  return [...out].map(([why, path]) => `${why}: ${path}`);
}

export function decideApproval({ n, reasons, labels }) {
  if (!reasons.length) return { ok: true, note: 'nem érint workflow / migráció / auth / pénz / deploy fájlt' };
  if (labels.includes(APPROVAL_LABEL)) return { ok: true, note: `jóváhagyva (${APPROVAL_LABEL}): ${reasons.join('; ')}` };
  return { ok: false, note: `JOVAHAGYAS-KELL #${n}: ${reasons.join('; ')} — a „${APPROVAL_LABEL}” címke hiányzik` };
}

// ---- R7 counters -----------------------------------------------------------------------------------------------------
export function counterDir(env = process.env) { return env.GH_COST_GUARD_DIR || 'D:/tmp/gh-push-szamlalo'; }
export function localDay(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** Log line: `<iso>\t<kind>\t<repo>\t<agent>\t<detail>` */
export function countEntries(text, { kind, repo, agent = null }) {
  return String(text ?? '').split('\n').map((l) => l.split('\t'))
    .filter((c) => c.length >= 4 && c[1] === kind && c[2] === repo && (agent == null || c[3] === agent)).length;
}
export function limitFor(kind) { return kind === 'dispatch' ? MAX_DISPATCH_PER_DAY : MAX_PUSHES_PER_DAY; }

/** Same CI failure N× in a row on one PR → HALT. `history` = earlier signatures (oldest first). */
export function ciFailDecision(history, sig, limit = SAME_CI_FAILURE_LIMIT) {
  let run = 1;
  for (let i = history.length - 1; i >= 0 && history[i] === sig; i -= 1) run += 1;
  return { halt: run >= limit, run };
}

export function readText(path) { try { return readFileSync(path, 'utf8'); } catch { return ''; } }
export function appendLine(path, line) {
  mkdirSync(join(path, '..'), { recursive: true });
  appendFileSync(path, `${line}\n`);
}
export function haltFile(dir, n) { return join(dir, 'halt', `pr-${n}.json`); }
export function isHalted(dir, n) { return existsSync(haltFile(dir, n)); }
