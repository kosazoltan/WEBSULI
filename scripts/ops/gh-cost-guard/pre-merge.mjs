// GH-COST-GUARD v2 G4 (pre-merge) — docs/specs/2026-12-02-gh-cost-guard-g3g4.md.
// Library (the `gate:merge` steps) + read-only CLI:
//   node scripts/ops/gh-cost-guard/pre-merge.mjs --pr <N> [--dry-run]
// Steps: R7 HALT (same CI failure 3×) → G4.5 owner approval label → G4.1/G4.2 merge simulation of the PR head with origin/main in
// a temporary detached worktree (`git merge --no-commit --no-ff`) → G4.3 strict: `gate:full` + `gate:evidence` on the merge result
// (GH_COST_GUARD_GATE=G4, GH_COST_GUARD_MERGE_RESULT_SHA) and the E1 check; transition: WARN. The branch never moves.
// --dry-run: the simulation runs (cheap), the G4.3 heavy run is reported, not executed.
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { argValue, createGate, isMain, makeGit, realExec, STATUS } from '../../qa/gates/lib.mjs';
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
 * Default G4.3 runner: full local gate + E1 writer in the merge-result worktree (HEAD = merge result, clean tree — gate:full
 * requires both). `--no-fix`: the eslint autofix must not touch the simulation; `--no-status`: the merge result is not pushed.
 * `--e2e-erintett` (G43-ERINTETT-E2E, docs/specs/2026-12-10-g43-erintett-e2e.md): only the affected E2E specs + smoke.
 */
export function runFullGate({ exec, wt, mergeResultSha, headSha }) {
  const env = { ...process.env, GH_COST_GUARD_GATE: 'G4', GH_COST_GUARD_MERGE_RESULT_SHA: mergeResultSha, GH_COST_GUARD_PR_HEAD_SHA: headSha };
  // G43-ERINTETT-E2E (owner 2026-12-10): only the affected E2E specs on the merge result; the full suite runs nightly on main.
  // GH_COST_GUARD_G43_E2E=teljes restores the full suite.
  const scope = process.env.GH_COST_GUARD_G43_E2E === 'teljes' ? [] : ['--e2e-erintett'];
  for (const [s, extra] of [['gate:full', ['--', '--no-fix', '--no-status', ...scope]], ['gate:evidence', []]]) {
    const r = exec('npm', ['run', s, ...extra], { cwd: wt, env, timeoutMs: 4 * 3600_000 });
    if (r.code !== 0) return { ok: false, note: `npm run ${s} kilépési kód ${r.code}` };
  }
  let ev = null;
  try { ev = JSON.parse(readFileSync(join(wt, '.gate', 'evidence.json'), 'utf8')); } catch { /* missing → checkEvidence reports */ }
  return { ok: null, ev };
}

// ---- #860 (docs/specs/2026-12-07-g4-takaritas-eperm.md): the temp worktree cleanup never fails the gate ----
const NODE_FS = { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync };
/** Windows file locks (AV scan, indexer, a stray child of the full gate) are usually short: 3 tries, back-off between them. */
export const CLEANUP_BACKOFF_MS = [1000, 3000];
/** An unmarked leftover (older code, or the marker write failed) is stale only after the longest possible G4.3 run
 *  (gate:full 4 h + gate:evidence 4 h runner timeouts) + 1 h margin — a live run is never swept. */
export const STALE_UNMARKED_MS = 9 * 3600_000;
const G4_TMP = /^g4-\d+-[A-Za-z0-9]+$/;
const G4_OWNER = /^(g4-\d+-[A-Za-z0-9]+)\.owner$/;

export const sleepSync = (ms) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}
const samePath = (a, b) => {
  const norm = (x) => resolve(String(x ?? '')).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

/** G4-JELENTES (docs/specs/2026-12-07-g4-takaritas-eperm.md, 2026-12-10 kiegészítés): measured 12-10 — the #815 G4.3 run failed on 1 flaky test, and its
 * report lived only in the temp worktree, which the cleanup deleted: the flaky test could not be named. The G4 reports are kept
 * (`<dest>/<file>`) before the cleanup. Never throws. → the copied file names. */
export const G4_REPORT_FILES = ['e2e-summary.txt', 'e2e-results.json', 'e2e-stats.json', 'e2e-fail-history.json', 'evidence.json'];
export function keepGateReports({ wt, dest, fs = {} }) {
  const f = { existsSync, mkdirSync, copyFileSync, ...fs };
  const kept = [];
  for (const name of G4_REPORT_FILES) {
    try {
      const src = join(wt, '.gate', name);
      if (!f.existsSync(src)) continue;
      f.mkdirSync(dest, { recursive: true });
      f.copyFileSync(src, join(dest, name));
      kept.push(name);
    } catch { /* best effort: a missing report must not fail the gate */ }
  }
  return kept;
}

/**
 * Removes a temp worktree step by step — every step guarded, so a Windows file lock (EPERM / EBUSY) can never escape as an
 * exception: merge --abort, junction unlink (BEFORE the removal: never recurse into the main node_modules), then up to
 * `backoffMs.length + 1` tries of `git worktree remove --force` + `rmSync` (with its own short retries), `git worktree prune`.
 * Review #870: the junction is checked with lstat (never followed); a link that cannot be detached stops the removal before
 * it starts (ok: false — the next run retries). The owner marker is removed only when the folder is gone. → { ok, tries, errors }.
 */
export function removeTempWorktree({ git, wt, junction = null, fs = {}, sleep = sleepSync, backoffMs = CLEANUP_BACKOFF_MS }) {
  const f = { ...NODE_FS, ...fs };
  const errors = [];
  const guarded = (label, fn) => { try { fn(); return true; } catch (e) { errors.push(`${label}: ${msg(e)}`); return false; } };
  const present = () => { try { return f.existsSync(wt); } catch { return true; } };
  if (present()) guarded('merge --abort', () => git(['merge', '--abort'], wt));
  const isLink = (p) => { try { return f.lstatSync(p).isSymbolicLink(); } catch (e) { if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return false; throw e; } };
  if (junction && !guarded('junction unlink', () => { if (isLink(junction)) f.unlinkSync(junction); })) return { ok: false, tries: 0, errors };
  let tries = 0;
  for (let i = 0; i <= backoffMs.length; i += 1) {
    tries += 1;
    guarded('git worktree remove', () => {
      const r = git(['worktree', 'remove', '--force', wt]);
      if (r && r.code !== 0 && present()) throw new Error((r.stderr || r.stdout || '').trim().split('\n')[0] || `exit ${r.code}`);
    });
    guarded('rmSync', () => { if (present()) f.rmSync(wt, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); });
    if (!present()) break;
    if (i < backoffMs.length) guarded('sleep', () => sleep(backoffMs[i]));
  }
  guarded('git worktree prune', () => git(['worktree', 'prune']));
  const ok = !present();
  if (ok) guarded('owner marker', () => f.rmSync(`${wt}.owner`, { force: true }));
  return { ok, tries, errors };
}

/**
 * Review #870 (T8): is `p` provably a worktree of the repo whose common git dir is `commonDir`? Two-way link, the same data
 * `git worktree list` reads: `<p>/.git` is a real file whose `gitdir:` is `<commonDir>/worktrees/<id>`, and that admin dir's
 * `gitdir` file points back to `<p>/.git`. → 'own' | 'none' (no .git entry at all) | 'foreign' (anything else).
 */
export function worktreeOwnership({ p, commonDir, fs = {} }) {
  const f = { ...NODE_FS, ...fs };
  const dotGit = join(p, '.git');
  let st;
  try { st = f.lstatSync(dotGit); } catch (e) { return e?.code === 'ENOENT' ? 'none' : 'foreign'; }
  try {
    const m = st.isFile() && commonDir ? /^gitdir:\s*(.+?)\s*$/m.exec(f.readFileSync(dotGit, 'utf8')) : null;
    if (!m) return 'foreign';
    const admin = resolve(p, m[1]);
    if (!samePath(dirname(admin), join(commonDir, 'worktrees'))) return 'foreign';
    return samePath(resolve(admin, f.readFileSync(join(admin, 'gitdir'), 'utf8').trim()), dotGit) ? 'own' : 'foreign';
  } catch { return 'foreign'; }
}

/**
 * Start of a run: removes the `g4-<n>-*` leftovers in `tmpRoot` without a live user — owner marker of THIS repo with a dead pid,
 * or no marker and older than STALE_UNMARKED_MS. A live owner, a young unmarked folder and another repo's folder stay.
 * Review #870: the shared temp folder may hold other repos' / processes' `g4-*` folders — a candidate is examined with lstat
 * (a link is never followed: no git command, no removal), an unmarked one is removed only as a proven worktree of this repo,
 * a marked one only if its `.git` (when still present) points to this repo; the rest stay and are reported in `skipped`.
 * The removal detaches `source/node_modules` (a junction to the main checkout) first. Never throws. → { removed, left, skipped }.
 */
export function sweepStaleWorktrees({ git, root, tmpRoot = tmpdir(), fs = {}, isAlive = pidAlive, now = Date.now(), sleep = sleepSync }) {
  const f = { ...NODE_FS, ...fs };
  const removed = [];
  const left = [];
  const skipped = [];
  let names = [];
  try { names = f.readdirSync(tmpRoot); } catch { return { removed, left, skipped }; }
  const owner = (p) => { try { return JSON.parse(f.readFileSync(`${p}.owner`, 'utf8')); } catch { return null; } };
  let commonDir;
  const common = () => {
    if (commonDir === undefined) {
      try { const r = git(['rev-parse', '--git-common-dir']); commonDir = r?.code === 0 ? resolve(root, String(r.stdout).trim()) : null; } catch { commonDir = null; }
    }
    return commonDir;
  };
  for (const name of names) {
    const p = join(tmpRoot, name);
    try {
      const orphan = name.match(G4_OWNER);
      if (orphan) { // a marker whose folder is gone and whose owner is dead
        const o = owner(join(tmpRoot, orphan[1]));
        if (!f.existsSync(join(tmpRoot, orphan[1])) && o && samePath(o.root, root) && !isAlive(Number(o.pid))) f.rmSync(p, { force: true });
        continue;
      }
      if (!G4_TMP.test(name)) continue;
      const st = f.lstatSync(p);
      if (st.isSymbolicLink()) { skipped.push(p); continue; }
      if (!st.isDirectory()) continue;
      const o = owner(p);
      if (o ? !samePath(o.root, root) || isAlive(Number(o.pid)) : now - st.mtimeMs < STALE_UNMARKED_MS) continue;
      const own = worktreeOwnership({ p, commonDir: common(), fs });
      if (o ? own === 'foreign' : own !== 'own') { skipped.push(p); continue; }
      (removeTempWorktree({ git, wt: p, junction: join(p, 'source', 'node_modules'), fs, sleep, backoffMs: [] }).ok ? removed : left).push(p);
    } catch { /* one unreadable entry must not stop the sweep */ }
  }
  return { removed, left, skipped };
}

/**
 * After the real G4.3 run: stops the processes still holding the temp worktree (their command line carries its path — e.g.
 * a dev server / worker of gate:full that outlived the npm shell spawnSync waited for). Such a process keeps the folder
 * locked on Windows (EPERM on removal). → the number of stopped process trees. Limitation: a process whose only tie is its
 * cwd is not visible here — the retrying removal and the next-run sweep cover it.
 */
export function reapWorktreeProcesses({ wt, exec = realExec, platform = process.platform }) {
  const needles = [...new Set([String(wt), String(wt).replace(/\\/g, '/')].map((x) => x.toLowerCase()))];
  let pids = [];
  if (platform === 'win32') {
    const list = needles.map((x) => `'${x.replace(/'/g, "''")}'`).join(',');
    const script = `$n=@(${list}); Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and ($c=$_.CommandLine.ToLower()) -and ($n | Where-Object { $c.Contains($_) }) } | ForEach-Object { $_.ProcessId }`;
    const r = exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 120_000 });
    if (r.code !== 0) throw new Error(`process list: ${(r.stderr || '').trim().split('\n')[0] || `exit ${r.code}`}`);
    pids = (r.stdout || '').split(/\s+/).map(Number).filter((x) => Number.isInteger(x) && x > 0 && x !== process.pid);
    for (const pid of pids) exec('taskkill', ['/PID', String(pid), '/T', '/F'], { timeoutMs: 60_000 });
  } else {
    const r = exec('ps', ['-eo', 'pid=,args='], { timeoutMs: 60_000 });
    if (r.code !== 0) throw new Error(`ps: exit ${r.code}`);
    pids = (r.stdout || '').split('\n').map((l) => l.trim().match(/^(\d+)\s+(.*)$/)).filter(Boolean)
      .filter(([, , a]) => needles.some((x) => a.toLowerCase().includes(x))).map(([, pid]) => Number(pid)).filter((x) => x !== process.pid);
    for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  }
  return pids.length;
}

/**
 * G4.1–G4.3. Detached temporary worktree at the PR head, `merge --no-commit --no-ff <base>`, merge-result SHA as an unreferenced
 * commit object. Always cleaned up (merge --abort, junction unlinked BEFORE the worktree removal, worktree removed); a cleanup
 * that cannot finish (Windows lock) is a WARN step, never an exception (#860), and the next run sweeps the leftover.
 */
export function simulateMerge({ exec, root, n, headSha, base = 'origin/main', mode, dryRun = false, runGate = runFullGate, clock = Date.now, cacheDir = null,
  fs = {}, sleep = sleepSync, tmpRoot = tmpdir(), isAlive = pidAlive, backoffMs = CLEANUP_BACKOFF_MS,
  reapStrays = runGate === runFullGate ? reapWorktreeProcesses : () => 0 }) {
  const f = { ...NODE_FS, ...fs };
  const git = (args, cwd = root, env) => exec('git', args, { cwd, timeoutMs: 600_000, env: env ? { ...process.env, ...env } : undefined });
  const steps = [];
  // #860: the leftovers of an earlier run whose cleanup failed (Windows lock) — only those without a live user.
  const sw = sweepStaleWorktrees({ git, root, tmpRoot, fs, isAlive, now: clock(), sleep });
  if (sw.removed.length || sw.left.length || sw.skipped.length) {
    steps.push({ name: 'G4 korábbi temp-munkafa maradványa', status: sw.left.length || sw.skipped.length ? STATUS.WARN : STATUS.PASS,
      note: `${sw.removed.length} eltávolítva${sw.left.length ? `; nem törölhető (a következő futás újra próbálja): ${sw.left.join(', ')}` : ''}${
        sw.skipped.length ? `; kihagyva, érintetlen (link, vagy nem bizonyítottan e repó munkafája — kézi átnézés): ${sw.skipped.join(', ')}` : ''}` });
  }
  const wt = f.mkdtempSync(join(tmpRoot, `g4-${n}-`));
  try { f.writeFileSync(`${wt}.owner`, `${JSON.stringify({ pid: process.pid, root, n: Number(n), started: new Date(clock()).toISOString() })}\n`); } catch { /* unmarked: swept by age */ }
  f.rmSync(wt, { recursive: true, force: true });
  const add = git(['worktree', 'add', '--detach', wt, headSha]);
  if (add.code !== 0) {
    try { if (!f.existsSync(wt)) f.rmSync(`${wt}.owner`, { force: true }); } catch { /* swept by the next run */ }
    return [...steps, { name: 'G4.1 PR-fej helyben', status: STATUS.FAIL, note: `worktree add ${headSha.slice(0, 12)}: ${(add.stderr || '').trim().split('\n')[0]}` }];
  }
  const junction = join(wt, 'source', 'node_modules');
  let gateRan = false;
  let ranSha = null; // the merge-result sha the full gate ran on (its reports are kept before the cleanup)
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
    gateRan = true;
    ranSha = sha;
    const g = runGate({ exec, wt, mergeResultSha: sha, headSha });
    if (g.ok === false) { steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: STATUS.FAIL, note: g.note }); return steps; }
    // Review #843 (Codex P2): the time AFTER the (≈100 min) full run — the entry time would make fresh evidence look future.
    const c = checkEvidence(g.ev, { headSha, gate: 'G4', mergeResultSha: sha, now: clock() });
    steps.push({ name: 'G4.3 teljes kapu a merge-eredményen', status: c.ok ? STATUS.PASS : STATUS.FAIL, note: `E1 (G4): ${c.reason}` });
    if (c.ok && cached) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cached, `${JSON.stringify(g.ev, null, 2)}
`); }
    return steps;
  } finally {
    // #860: nothing in here may throw — an exception from `finally` replaces the result (a G4.3 PASS became "adatgyűjtés FAIL").
    // `steps` is the array already returned above: the WARN is appended to the same result.
    const notes = [];
    if (gateRan) {
      try {
        const k = reapStrays({ wt, exec });
        if (k > 0) notes.push(`árva folyamat leállítva: ${k} (a teljes kapu gyereke a kapu után is élt)`);
      } catch (e) { notes.push(`árva folyamatok leállítása sikertelen: ${msg(e)}`); }
    }
    if (gateRan && ranSha && cacheDir) {
      const dest = join(`${cacheDir}-jelentes`, ranSha);
      const kept = keepGateReports({ wt, dest });
      if (kept.length) notes.push(`G4 jelentések megőrizve: ${dest} (${kept.join(', ')})`);
    }
    const r = removeTempWorktree({ git, wt, junction, fs, sleep, backoffMs });
    if (!r.ok) notes.push(`takarítás elmaradt: ${wt} (${r.errors.at(-1) ?? 'ismeretlen ok'}; ${r.tries} próba) — a következő futás eleje takarítja`);
    if (notes.length) steps.push({ name: 'G4 temp-munkafa takarítása', status: STATUS.WARN, note: notes.join('; ') });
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
