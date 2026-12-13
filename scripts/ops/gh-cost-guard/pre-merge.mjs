// GH-COST-GUARD v2 G4 (pre-merge) — docs/specs/2026-12-02-gh-cost-guard-g3g4.md.
// Library (the `gate:merge` steps) + read-only CLI:
//   node scripts/ops/gh-cost-guard/pre-merge.mjs --pr <N> [--dry-run]
// Steps: R7 HALT (same CI failure 3×) → G4.5 owner approval label → G4.1/G4.2 merge simulation of the PR head with origin/main in
// a temporary detached worktree (`git merge --no-commit --no-ff`) → G4.3 strict: `gate:full` + `gate:evidence` on the merge result
// (GH_COST_GUARD_GATE=G4, GH_COST_GUARD_MERGE_RESULT_SHA) and the E1 check; transition: WARN. The branch never moves.
// --dry-run: the simulation runs (cheap), the G4.3 heavy run is reported, not executed.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argValue, createGate, isMain, makeGit, realExec, redact, REDACT_CAP, STATUS } from '../../qa/gates/lib.mjs';
import { approvalReasons, checkEvidence, counterDir, decideApproval, guardMode, haltFile, isHalted, readPkg } from './lib.mjs';

const msg = (e) => String(e?.message ?? e).split('\n')[0];

function ghJson(exec, root, args) {
  const r = exec('gh', args, { cwd: root, timeoutMs: 120_000 });
  if (r.code !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')}: ${(r.stderr || '').trim().split('\n')[0]}`);
  return JSON.parse(r.stdout || 'null');
}

export function haltStep({ n, dir = counterDir() }) {
  if (!isHalted(dir, n)) return { status: STATUS.PASS, note: 'nincs HALT' };
  let why = '';
  try { why = JSON.parse(readFileSync(haltFile(dir, n), 'utf8')).sig ?? ''; } catch { /* unreadable halt file still halts */ }
  return { status: STATUS.FAIL, note: `CI-HALT: ugyanaz a CI-hiba 3× egymás után (${why}) — emberi diagnózis kell; feloldás: push-szamlalo.mjs ci-hiba ok --pr ${n}` };
}

/** G4.5: changed files (with patches) + labels from the REST API. Fail-closed. */
export function approvalStep({ exec, root, n }) {
  try {
    const pages = ghJson(exec, root, ['api', '--paginate', '--slurp', `repos/{owner}/{repo}/pulls/${n}/files?per_page=100`]);
    // Review #843 (Vercel): a rename keeps its old path too — moving a protected file out must not bypass G4.5.
    const files = (Array.isArray(pages?.[0]) ? pages.flat() : pages ?? []).flatMap((f) => [{ path: f.filename, patch: f.patch },
      ...(f.previous_filename ? [{ path: f.previous_filename, patch: f.patch }] : [])]);
    const labels = (ghJson(exec, root, ['api', `repos/{owner}/{repo}/issues/${n}/labels`]) ?? []).map((l) => l.name);
    const d = decideApproval({ n, reasons: approvalReasons(files), labels });
    return { status: d.ok ? STATUS.PASS : STATUS.FAIL, note: d.note };
  } catch (e) {
    return { status: STATUS.FAIL, note: `G4.5 nem ellenőrizhető (fail-closed): ${msg(e)}` };
  }
}

const GIT_ID = { GIT_AUTHOR_NAME: 'gh-cost-guard', GIT_AUTHOR_EMAIL: 'gh-cost-guard@localhost', GIT_COMMITTER_NAME: 'gh-cost-guard', GIT_COMMITTER_EMAIL: 'gh-cost-guard@localhost',
  // fixed dates → the merge-result sha is deterministic for the same head + base (the G4 evidence cache key)
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z' };

/** G43-ERINTETT-E2E (review #871): with GH_COST_GUARD_G43_E2E=teljes an affected-scope G4 cache entry must not pass the
 * full-suite request — the gate reruns with the full suite. Missing scope = full (old runs). */
export function g43CacheUsable(ev, env = process.env) {
  if (env.GH_COST_GUARD_G43_E2E !== 'teljes') return true;
  const e2e = (ev?.checks || []).find((c) => c?.name === 'e2e');
  return !e2e || (e2e.e2eScope || 'teljes') === 'teljes';
}

/**
 * Review #895: `redact()` keeps only the last REDACT_CAP characters (capTail), so a gate output over 8 KiB lost its beginning —
 * with it an early FAIL row, from both the retained log and the note. Here the whole output is redacted in line chunks of at
 * most REDACT_CAP characters (each chunk is under the cap, so nothing is cut); a chunk never ends on a line whose last word is
 * `Bearer` (or on blank lines after one), so the token on a following line is still masked. A single line over the cap keeps its tail (redact's own rule).
 */
export function redactWhole(text) {
  const out = [];
  let buf = [];
  let n = 0;
  const flush = () => { if (buf.length) out.push(redact(buf.join('\n'))); buf = []; n = 0; };
  for (const line of String(text ?? '').split('\n')) {
    if (line.length >= REDACT_CAP) { flush(); out.push(redact(line)); continue; }
    if (n + line.length + 1 > REDACT_CAP) {
      // Review #895 (P1): `Bearer` may be followed by blank / whitespace-only lines before the credential — carry the whole
      // run (the Bearer line and the blank lines after it) into the next chunk.
      let k = buf.length;
      while (k > 0 && /^\s*$/.test(buf[k - 1])) k--;
      const carry = k > 0 && /\bBearer\s*$/i.test(buf[k - 1]) ? buf.splice(k - 1) : [];
      flush();
      for (const c of carry) { buf.push(c); n += c.length + 1; }
    }
    buf.push(line);
    n += line.length + 1;
  }
  flush();
  return out.join('\n');
}

/**
 * Default G4.3 runner: full local gate + E1 writer in the merge-result worktree (HEAD = merge result, clean tree — gate:full
 * requires both). `--no-fix`: the eslint autofix must not touch the simulation; `--no-status`: the merge result is not pushed.
 * `--e2e-erintett` (G43-ERINTETT-E2E, docs/specs/2026-12-10-g43-erintett-e2e.md): only the affected E2E specs + smoke.
 */
export function runFullGate({ exec, wt, mergeResultSha, headSha }) {
  const env = { ...process.env, GH_COST_GUARD_GATE: 'G4', GH_COST_GUARD_MERGE_RESULT_SHA: mergeResultSha, GH_COST_GUARD_PR_HEAD_SHA: headSha };
  // G43-ERINTETT-E2E (owner 2026-12-10): only the affected E2E specs on the merge result; the full suite runs nightly on main.
  // GH_COST_GUARD_G43_E2E=teljes restores the full suite.
  const scope = process.env.GH_COST_GUARD_G43_E2E === 'teljes' ? [] : ['--e2e-erintett'];
  const warnings = [];
  for (const [s, extra] of [['gate:full', ['--', '--no-fix', '--no-status', ...scope]], ['gate:evidence', []]]) {
    const r = exec('npm', ['run', s, ...extra], { cwd: wt, env, timeoutMs: 4 * 3600_000 });
    // G43-NAPLO (#834 12-13): the full output survives the temp worktree cleanup (G4_REPORT_FILES), and a failure names
    // the failing sub-gate rows — "kilépési kód 1" alone made the retry a blind round.
    // Review #895: redacted like every gate output (no e-mail / token in the retained report or the note).
    const text = redactWhole(`${r.stdout ?? ''}${r.stderr ? `\n${r.stderr}` : ''}`);
    try {
      const gateDir = join(wt, '.gate');
      mkdirSync(gateDir, { recursive: true });
      const logPath = join(gateDir, `g43-${s.replace(':', '-')}.log`);
      // Review #895: a tracked symlink at the log path must not redirect the write — unlink it, then create with O_EXCL ('wx').
      try { unlinkSync(logPath); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
      writeFileSync(logPath, text, { flag: 'wx' });
    } catch (e) { warnings.push(`g43-${s.replace(':', '-')}.log nem írható: ${msg(e)}`); /* never masks the gate result, but is reported */ }
    if (r.code !== 0) {
      // Review #895: terminal control characters (ESC / OSC / C1) are stripped from the echoed rows.
      const rows = text.split(/\r?\n/).filter((l) => /^\s*FAIL\s+\S/.test(l)).slice(0, 3)
        .map((l) => [...l].map((c) => (c.charCodeAt(0) < 32 || (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159) ? ' ' : c)).join('').replace(/\s+/g, ' ').trim().slice(0, 160));
      return { ok: false, warnings, note: `npm run ${s} kilépési kód ${r.code}${rows.length ? ` — ${rows.join(' ; ')}` : ''}${warnings.length ? ` [${warnings.join('; ')}]` : ''}` };
    }
  }
  let ev = null;
  try { ev = JSON.parse(readFileSync(join(wt, '.gate', 'evidence.json'), 'utf8')); } catch { /* missing → checkEvidence reports */ }
  return { ok: null, ev, warnings };
}

/** G4-TAKARITAS-SZUK (docs/specs/2026-12-10-g4-takaritas-szuk.md): the G4 reports survive the temp worktree cleanup (measured
 * #815: the flaky test could not be named). Copies `<wt>/.gate/<file>` → `<dest>/<file>`; never throws. → the copied names; copy errors are pushed
 * into the optional `errors` array (the caller turns them into a WARN). */
export const G4_REPORT_FILES = ['e2e-summary.txt', 'e2e-results.json', 'e2e-stats.json', 'e2e-fail-history.json', 'evidence.json', 'g43-gate-full.log', 'g43-gate-evidence.log'];
export function keepGateReports({ wt, dest, fs = {}, errors = [] }) {
  const f = { existsSync, mkdirSync, copyFileSync, ...fs };
  const kept = [];
  for (const name of G4_REPORT_FILES) {
    try {
      const src = join(wt, '.gate', name);
      if (!f.existsSync(src)) continue;
      f.mkdirSync(dest, { recursive: true });
      f.copyFileSync(src, join(dest, name));
      kept.push(name);
    } catch (e) { errors.push(`${name}: ${msg(e)}`); /* best effort: a report copy must not fail the gate */ }
  }
  return kept;
}

/**
 * G4.1–G4.3. Detached temporary worktree at the PR head, `merge --no-commit --no-ff <base>`, merge-result SHA as an unreferenced
 * commit object. Cleanup is attempted (merge --abort, junction unlinked BEFORE the worktree removal, worktree removed);
 * every cleanup failure is reported as a WARN step.
 */
export function simulateMerge({ exec, root, n, headSha, base = 'origin/main', mode, dryRun = false, runGate = runFullGate, clock = Date.now, cacheDir = null,
  fsx = {} }) {
  const fsc = { existsSync, rmSync, ...fsx }; // G4-TAKARITAS-SZUK: injectable for the cleanup test
  const git = (args, cwd = root, env) => exec('git', args, { cwd, timeoutMs: 600_000, env: env ? { ...process.env, ...env } : undefined });
  const steps = [];
  const wt = mkdtempSync(join(tmpdir(), `g4-${n}-`));
  rmSync(wt, { recursive: true, force: true });
  const add = git(['worktree', 'add', '--detach', wt, headSha]);
  if (add.code !== 0) return [{ name: 'G4.1 PR-fej helyben', status: STATUS.FAIL, note: `worktree add ${headSha.slice(0, 12)}: ${(add.stderr || '').trim().split('\n')[0]}` }];
  const junction = join(wt, 'source', 'node_modules');
  let ranSha = null; // the merge-result sha the G4.3 gate ran on (its reports are kept before the cleanup)
  try {
    const h = git(['rev-parse', 'HEAD'], wt).stdout.trim();
    steps.push({ name: 'G4.1 PR-fej helyben', status: h === headSha ? STATUS.PASS : STATUS.FAIL, note: `HEAD ${h.slice(0, 12)} ${h === headSha ? '==' : '≠'} PR head ${headSha.slice(0, 12)}` });
    if (h !== headSha) return steps;
    const m = git(['merge', '--no-commit', '--no-ff', base], wt, GIT_ID);
    if (m.code !== 0) {
      const u = git(['diff', '--name-only', '--diff-filter=U'], wt).stdout.trim().split('\n').filter(Boolean);
      steps.push({ name: 'G4.2 merge-szimuláció', status: STATUS.FAIL, note: `ütközés ${base}-nel: ${u.slice(0, 5).join(', ') || (m.stderr || m.stdout).trim().split('\n')[0]}` });
      return steps;
    }
    const merging = git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], wt).code === 0;
    let sha = headSha;
    if (merging) {
      const tree = git(['write-tree'], wt).stdout.trim();
      sha = git(['commit-tree', tree, '-p', headSha, '-p', base, '-m', `gh-cost-guard G4 merge simulation #${n}`], wt, GIT_ID).stdout.trim();
    }
    if (merging) {
      // gate:full needs a clean tree whose HEAD is the commit it runs on (#846): leave the merge state, stand on the result.
      git(['merge', '--abort'], wt);
      const co = git(['checkout', '-q', '--detach', sha], wt);
      if (co.code !== 0) { steps.push({ name: 'G4.2 merge-szimuláció', status: STATUS.FAIL, note: `checkout ${sha.slice(0, 12)}: ${(co.stderr || '').trim().split('\n')[0]}` }); return steps; }
    }
    steps.push({ name: 'G4.2 merge-szimuláció', status: STATUS.PASS, note: `ütközésmentes; merge_result_sha ${sha.slice(0, 12)}${merging ? '' : ` (a PR-fej már tartalmazza a ${base}-t)`}` });
    if (mode !== 'strict') {
      steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: STATUS.WARN, note: 'ÁTMENET: nincs gate:evidence szkript — a gate:full / E1 a szkript megjelenésekor kötelező' });
      return steps;
    }
    if (dryRun) {
      steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: STATUS.SKIP, note: `DRY: npm run gate:full && npm run gate:evidence (GH_COST_GUARD_MERGE_RESULT_SHA=${sha.slice(0, 12)})` });
      return steps;
    }
    const cached = cacheDir ? join(cacheDir, `${sha}.json`) : null;
    if (cached && existsSync(cached)) {
      let cev = null;
      try { cev = JSON.parse(readFileSync(cached, 'utf8')); } catch { /* corrupt cache → rerun */ }
      const cc = checkEvidence(cev, { headSha, gate: 'G4', mergeResultSha: sha, now: clock() });
      if (cc.ok && g43CacheUsable(cev)) { steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: STATUS.PASS, note: `E1 (G4, ugyanerre a merge-eredményre már lefutott): ${cc.reason}` }); return steps; }
    }
    if (!existsSync(junction) && existsSync(join(root, 'source', 'node_modules'))) symlinkSync(join(root, 'source', 'node_modules'), junction, 'junction');
    ranSha = sha;
    const g = runGate({ exec, wt, mergeResultSha: sha, headSha });
    if (g.ok === false) { steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: STATUS.FAIL, note: g.note }); return steps; }
    // Review #843 (Codex P2): the time AFTER the (≈100 min) full run — the entry time would make fresh evidence look future.
    const c = checkEvidence(g.ev, { headSha, gate: 'G4', mergeResultSha: sha, now: clock() });
    steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: c.ok ? STATUS.PASS : STATUS.FAIL, note: `E1 (G4): ${c.reason}` });
    if (g.warnings?.length) steps.push({ name: 'G4.3 naplófájl', status: STATUS.WARN, note: g.warnings.join('; ') });
    if (c.ok && cached) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cached, `${JSON.stringify(g.ev, null, 2)}
`); }
    return steps;
  } finally {
    // G4-TAKARITAS-SZUK: nothing in here may throw — an exception from `finally` replaces the returned result (measured #815:
    // a G4.3 run became "adatgyűjtés FAIL EPERM"). Failures become one WARN step on the same `steps` array.
    const notes = [];
    const guarded = (what, fn) => { try { fn(); } catch (e) { notes.push(`${what}: ${msg(e)}`); } };
    if (ranSha && cacheDir) guarded('jelentések', () => {
      // one distinct directory per run: retries / concurrent runs of the same merge-result SHA never mix their reports
      const dest = join(`${cacheDir}-jelentes`, ranSha, `${Date.now()}-${process.pid}`);
      const errs = [];
      const kept = keepGateReports({ wt, dest, errors: errs });
      if (kept.length) notes.push(`G4 jelentések megőrizve: ${dest} (${kept.join(', ')})`);
      if (errs.length) notes.push(`jelentés-megőrzési hiba: ${errs.join('; ')}`);
    });
    guarded('merge --abort', () => git(['merge', '--abort'], wt));
    try { unlinkSync(junction); } catch (e) { if (e?.code !== 'ENOENT') notes.push(`junction: ${msg(e)}`); }
    guarded('worktree remove', () => { const r = git(['worktree', 'remove', '--force', wt]); if (r.code !== 0 && fsc.existsSync(wt)) notes.push(`worktree remove: ${(r.stderr || '').trim().split('\n')[0]}`); });
    guarded('rmSync', () => { if (fsc.existsSync(wt)) fsc.rmSync(wt, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); });
    guarded('worktree prune', () => { const r = git(['worktree', 'prune']); if (r.code !== 0) notes.push(`worktree prune: ${(r.stderr || '').trim().split('\n')[0]}`); });
    const left = (() => { try { return fsc.existsSync(wt); } catch { return true; } })();
    if (notes.length && (left || notes.some((x) => !x.startsWith('G4 jelentések')))) {
      steps.push({ name: 'G4 temp-munkafa takarítása', status: STATUS.WARN, note: `${notes.join('; ')}${left ? ` — maradt: ${wt}` : ''}` });
    } else if (notes.length) steps.push({ name: 'G4 jelentések', status: STATUS.PASS, note: notes.join('; ') });
  }
}

/** All GH-COST-GUARD merge steps for `gate:merge` (`headSha` = the PR head already read by the gate). */
export function costGuardMergeSteps({ exec, root, n, headSha, dryRun = false, env = process.env, dir = counterDir(env), runGate, prerequisitesOk = true }) {
  const mode = guardMode({ pkg: readPkg(root), env });
  const out = [];
  const h = haltStep({ n, dir });
  out.push({ name: 'R7 azonos CI-hiba HALT', ...h });
  const a = approvalStep({ exec, root, n });
  out.push({ name: 'G4.5 emberi jóváhagyás (workflow / migráció / auth / pénz / deploy)', ...a });
  if (!prerequisitesOk || h.status === STATUS.FAIL || a.status === STATUS.FAIL) {
    out.push({ name: `G4.1–G4.3 merge-szimuláció + teljes kapu (${mode})`, status: STATUS.SKIP, note: 'a merge-kapu más lépése bukott / vár — a szimuláció és a teljes kapu csak zöld előfeltételekkel fut' });
    return out;
  }
  const f = exec('git', ['fetch', '-q', 'origin', 'main', `+refs/pull/${n}/head:refs/gh-cost-guard/pr-${n}`], { cwd: root, timeoutMs: 300_000 });
  if (f.code !== 0) out.push({ name: 'G4.1 PR-fej helyben', status: STATUS.FAIL, note: `git fetch: ${(f.stderr || '').trim().split('\n')[0]}` });
  else out.push(...simulateMerge({ exec, root, n, headSha, mode, dryRun, runGate, cacheDir: join(dir, 'g4') }).map((s) => ({ ...s, name: `${s.name} (${mode})` })));
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const n = argValue(args, '--pr');
  if (!/^\d+$/.test(String(n))) { console.error('Használat: pre-merge.mjs --pr <N> [--dry-run]'); process.exit(2); }
  const root = makeGit(realExec, process.cwd()).top();
  const head = ghJson(realExec, root, ['pr', 'view', n, '--json', 'headRefOid']).headRefOid;
  const gate = createGate('gh-cost-guard pre-merge');
  for (const s of costGuardMergeSteps({ exec: realExec, root, n, headSha: head, dryRun: args.includes('--dry-run') })) gate.add(s.name, s.status, s.note);
  process.exit(gate.finish());
}

if (isMain(import.meta.url)) main();
