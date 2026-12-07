#!/usr/bin/env node
// Deploy scheduler (docs/specs/2026-12-01-deploy-utemezo.md, KAPU-VARAKOZAS S2).
// Merge no longer deploys (Render autoDeploy=no): every 5 minutes this script compares the main HEAD with the latest Render
// deploy and starts a deploy of exactly the main HEAD only when no live production run (active-runs-guard.sh) and no live
// multiplayer match (/api/rt/status) is running. It then follows the deploy to `live` + /api/health.
// Quiet by design (Hermes no-agent cron delivers stdout): prints only on state changes, and while waiting at most every 30 min.
// ELO-PROBA-DEPLOY (LANC-ELAKADAS-GYOKEROK S8; owner D5 2026-12-07: "Igen, az élő próba a deploy-ütemező része legyen, az
// élesítés után"; docs/specs/2026-12-07-elo-proba-deploy.md): once OUR deploy is live + healthy, the live probe of the deployed
// range (every PR's docs/specs/*-elo-proba.txt) runs here, and its verdict goes into the task DB (`feladat.py pr-elo`: OK →
// elo_ellenorizve). While a probe is pending no new deploy starts; a sha whose probe FAILED (rolled back) is not redeployed.
//
// Usage: node scripts/ops/deploy-utemezo.mjs [--dry] [--state <file>]
// Key: RENDER_API_KEY from the environment, or the first `RENDER_API_KEY=` line of $HERMES_ENV_FILE / %LOCALAPPDATA%/hermes/.env.
// The key value is never printed.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNING = new Set(['created', 'queued', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress']);
const FAILED = new Set(['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled']);
const WAIT_REPORT_MS = 30 * 60_000;

/** Pure decision. latest: { commit, status } of the newest Render deploy (or null). */
export function decideDeploy({ mainSha, latest, guard, rt }) {
  if (latest && latest.commit === mainSha) {
    if (latest.status === 'live') return { action: 'naprakesz' };
    if (RUNNING.has(latest.status)) return { action: 'fut', reason: latest.status };
    if (FAILED.has(latest.status)) return { action: 'bukott', reason: latest.status, commit: mainSha };
  }
  if (latest && RUNNING.has(latest.status)) return { action: 'fut', reason: `${latest.status} (${String(latest.commit).slice(0, 8)})` };
  if (guard.code !== 0) {
    return { action: 'var', reason: guard.code === 1 ? `aktív gyártás / javítás: ${guard.summary}` : `futásőr-hiba (${guard.code}): ${guard.summary}` };
  }
  if (rt.error) return { action: 'var', reason: `/api/rt/status nem olvasható: ${rt.error}` };
  const mode = String(rt.json?.mode ?? '').toLowerCase();
  // #750 review: only a real number 0 is idle — null / '' / false / missing must not read as "no matches".
  const matches = rt.json?.activeMatches;
  if (mode !== 'off' && !(typeof matches === 'number' && matches === 0)) return { action: 'var', reason: `élő meccs / ismeretlen meccsállapot: activeMatches=${JSON.stringify(matches)}` };
  return { action: 'telepit', commit: mainSha };
}

/** #750 review: the deploy is done only when /api/health answers 2xx with the deployed sha (not the old instance). */
export function healthOk(status, json, sha) {
  return status >= 200 && status < 300 && json?.revision === sha;
}

const HEALTH_TRIES = 3;
/** #750 review: follow the deploy THIS scheduler started by its own id — a newer main HEAD must not hide its outcome. */
export function followPending(pending, deployStatus, health) {
  if (RUNNING.has(deployStatus)) return { action: 'fut', pending };
  if (FAILED.has(deployStatus)) return { action: 'bukott', reason: deployStatus };
  if (deployStatus === 'deactivated') return { action: 'lezart' };
  if (deployStatus === 'live') {
    if (health?.ok) return { action: 'eles' };
    const fails = (pending.healthFails ?? 0) + 1;
    if (fails >= HEALTH_TRIES) return { action: 'health-bukott', reason: health?.detail ?? 'ismeretlen' };
    return { action: 'health-var', pending: { ...pending, healthFails: fails }, reason: health?.detail ?? 'ismeretlen' };
  }
  return { action: 'fut', pending };
}

// ---- ELO-PROBA-DEPLOY (S8) ------------------------------------------------------------------------------------------
const PROBE_MAX_TRIES = 3;
const PROBE_RUN_MS = 30 * 60_000;
const VERDICTS = { 0: 'OK', 1: 'FAIL', 3: 'GYANUS' };

/** PR numbers (unique, in log order) of `git log --format=%H%x09%s` lines: squash "(#N)" or "Merge pull request #N". */
export function prsFromLog(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const subj = line.split('\t').slice(1).join('\t');
    const m = subj.match(/\(#(\d+)\)\s*$/) || subj.match(/^Merge pull request #(\d+)\b/);
    if (m && !out.includes(Number(m[1]))) out.push(Number(m[1]));
  }
  return out;
}

/** The deployed range prev..sha (no prev → only the tip commit): its PRs and the lines of every *-elo-proba.txt in it. */
export function collectProbe({ prev, sha, git }) {
  const from = prev || `${sha}^`;
  const prs = prsFromLog(git(['log', '--first-parent', '--format=%H%x09%s', `${from}..${sha}`]));
  const changed = String(git(['diff', '--name-only', from, sha, '--', 'docs/specs'])).split(/\r?\n/)
    .filter((f) => /^docs\/specs\/.+-elo-proba\.txt$/.test(f));
  const files = [];
  let probeText = '';
  for (const f of changed) {
    try { probeText += `# ${f}\n${git(['show', `${sha}:${f}`])}\n`; files.push(f); } catch { /* deleted in the range */ }
  }
  return { prs, probeText, files };
}

/**
 * Runs the live probe of the deployed range once and writes the verdict per PR into the task DB.
 * runProbe({ sha, probeFile }) → { code, line } (elo-proba.sh: 0 OK, 1 FAIL + rollback, 3 GYANUS, 2 infra);
 * feladat(pr, verdict, sha, evidence) → task-DB write. Infra (2 / unknown) → no DB write, retry: true.
 */
export async function liveProbeAfterDeploy({ sha, prev, git, runProbe, feladat, say, writeProbeFile }) {
  const { prs, probeText, files } = collectProbe({ prev, sha, git });
  // always an explicit (possibly empty) probe file: elo-proba.sh must not fall back to the tip commit's files only
  const probeFile = writeProbeFile(sha, probeText);
  const r = await runProbe({ sha, probeFile });
  const verdict = VERDICTS[r.code] ?? 'INFRA';
  const short = sha.slice(0, 8);
  const list = prs.length ? prs.map((n) => `#${n}`).join(', ') : 'nincs PR a tartományban';
  if (verdict === 'INFRA') {
    say(`élő próba infrahiba ${short} (rc=${r.code}) — a következő körben újra: ${String(r.line ?? '').slice(0, 200)}`);
    return { verdict, code: r.code, prs, files, retry: true, tasks: [] };
  }
  const tasks = prs.map((n) => feladat(n, verdict, sha, r.line));
  if (verdict === 'OK') say(`ÉLŐ PRÓBA OK ${short} — ${list}${files.length ? ` (${files.length} saját próbafájl)` : ''}`);
  else say(`🚨 ÉLŐ PRÓBA ${verdict} ${short} — ${list}: ${String(r.line ?? '').slice(0, 300)}`);
  return { verdict, code: r.code, prs, files, retry: false, tasks };
}

/**
 * What the pending-probe state allows this round: null (nothing pending, deploys may go on), 'futtat' (run the probe now),
 * 'fut' (another round's probe runs: live pid, < 30 min), 'feladva' (3 tries failed), 'bukott' (main HEAD = a sha whose
 * probe FAILED → no blind redeploy).
 */
export function probeStep(state, { mainSha, now, isAlive }) {
  const p = state.probe;
  if (p) {
    if ((p.tries ?? 0) >= PROBE_MAX_TRIES) return 'feladva';
    if (p.pid && p.startedAt && now - p.startedAt < PROBE_RUN_MS && isAlive(p.pid)) return 'fut';
    return 'futtat';
  }
  if (state.probeFailed?.sha && state.probeFailed.sha === mainSha) return 'bukott';
  return null;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const gatesConfig = () => JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'gates', 'gates.config.json'), 'utf8'));

function renderKey() {
  if (process.env.RENDER_API_KEY) return process.env.RENDER_API_KEY.trim();
  const f = process.env.HERMES_ENV_FILE || join(process.env.LOCALAPPDATA ?? '', 'hermes', '.env');
  if (!existsSync(f)) return '';
  const line = readFileSync(f, 'utf8').split(/\r?\n/).find((l) => l.startsWith('RENDER_API_KEY='));
  return line ? line.slice('RENDER_API_KEY='.length).trim().replace(/^["']|["']$/g, '') : '';
}

async function render(path, init = {}) {
  const res = await fetch(`https://api.render.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${renderKey()}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Render API ${init.method ?? 'GET'} ${path.split('?')[0]} → HTTP ${res.status}`);
  return res.json();
}

// ---- S8 side effects (real runs; the tests inject fakes into liveProbeAfterDeploy) ---------------------------------------
const ELO_PROBA_SH = process.env.ELO_PROBA_SH || 'D:/repo/Hermes-agent/scripts/websuli-lanc/elo-proba.sh';
const PROBE_DIR = process.env.ELO_PROBA_DIR || (process.platform === 'win32' ? 'D:/tmp/elo-proba' : join(process.env.TMPDIR || '/tmp', 'elo-proba'));

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function gitRun(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function writeProbeFile(sha, text) {
  mkdirSync(PROBE_DIR, { recursive: true });
  const f = join(PROBE_DIR, `${sha}-utemezo-proba.txt`);
  writeFileSync(f, text);
  return f;
}

/** elo-proba.sh <sha> [--probe-file f]: the deploy is already live → short wait; its summary line is the evidence. */
function runEloProba({ sha, probeFile }) {
  if (!existsSync(ELO_PROBA_SH)) return { code: 2, line: `nincs élő-próba eszköz: ${ELO_PROBA_SH}` };
  const r = spawnSync('bash', [ELO_PROBA_SH, sha, ...(probeFile ? ['--probe-file', probeFile] : [])], {
    cwd: root, encoding: 'utf8', timeout: PROBE_RUN_MS, env: { ...process.env, ELO_PROBA_WAIT_MIN: process.env.ELO_PROBA_WAIT_MIN || '10' },
  });
  const line = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split(/\r?\n/).filter((l) => /^ELO-PROBA/.test(l)).pop() ?? (r.error ? String(r.error.message) : '');
  return { code: r.status ?? 2, line };
}

function dryProbe(say) {
  return ({ sha, probeFile }) => { say(`DRY: élő próba ${sha.slice(0, 8)}${probeFile ? ` --probe-file ${probeFile}` : ''}`); return { code: 2, line: 'dry' }; };
}

/** `feladat.py pr-elo <PR> <verdict>` — the task DB lives outside the repo; a failing write is reported, never fatal. */
function feladatPrElo(pr, verdict, sha, evidence) {
  const args = [join(root, 'scripts', 'kovetelmeny', 'feladat.py'), '--json', '--ha-van-db', 'pr-elo', String(pr), verdict, '--sha', sha,
    '--bizonyitek', String(evidence || `${PROBE_DIR}/${sha}.json`).slice(0, 400)];
  for (const py of ['python3', 'python']) {
    const r = spawnSync(py, args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
    if (r.error) continue;
    if (r.status !== 0) process.stdout.write(`[deploy-ütemező] FIGYELEM: feladat-DB (PR #${pr}) rc=${r.status}: ${(r.stderr || r.stdout || '').trim().slice(0, 160)}\n`);
    try { return JSON.parse(r.stdout); } catch { return null; }
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const si = args.indexOf('--state');
  const stateFile = si >= 0 ? args[si + 1] : join(process.env.LOCALAPPDATA ?? root, 'hermes', 'websuli-deploy-utemezo.json');
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
  const say = (msg) => process.stdout.write(`[deploy-ütemező] ${msg}\n`);
  if (!renderKey()) { say('HIBA: nincs RENDER_API_KEY — nem tud dönteni'); process.exit(2); }

  const { RENDER_SERVICE_ID } = await import('../qa/verify-render-settings.mjs');
  const now = Date.now();
  // 1) Our own started deploy first, by its id (#750 review).
  if (state.pending?.deployId) {
    const dep = await render(`/services/${RENDER_SERVICE_ID}/deploys/${state.pending.deployId}`);
    const status = dep?.status ?? dep?.deploy?.status;
    let health = null;
    if (status === 'live') {
      const origin = new URL(gatesConfig().rtStatusUrl).origin;
      health = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(20_000) })
        .then(async (r) => { const j = await r.json().catch(() => null); return { ok: healthOk(r.status, j, state.pending.sha), detail: `HTTP ${r.status}, revision ${String(j?.revision ?? '?').slice(0, 8)}` }; })
        .catch((e) => ({ ok: false, detail: `hiba: ${e.message}` }));
    }
    const f = followPending(state.pending, status, health);
    const ps = state.pending.sha.slice(0, 8);
    if (f.action === 'eles') {
      say(`ÉLES ${ps} — Render live, /api/health OK (${health.detail})`);
      state.probe = { sha: state.pending.sha, prev: state.lastLiveSha ?? null, tries: 0 }; // S8: the live probe runs below
    }
    else if (f.action === 'bukott') say(`🚨 A DEPLOY BUKOTT: ${ps} (${f.reason}). Nem próbálom vakon újra; javítás vagy kézi újraindítás kell.`);
    else if (f.action === 'health-bukott') say(`🚨 ${ps} élő a Renderen, de az /api/health ${HEALTH_TRIES} körben sem jó (${f.reason}) — ellenőrizd.`);
    else if (f.action === 'lezart') say(`a ${ps} deployt egy újabb váltotta (deactivated)`);
    if (f.action === 'fut' || f.action === 'health-var') {
      state.pending = f.pending;
      if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, at: new Date(now).toISOString() }, null, 2));
      return; // never start a second deploy while ours is unresolved
    }
    delete state.pending;
  }
  const mainSha = execFileSync('git', ['ls-remote', 'origin', 'refs/heads/main'], { cwd: root, encoding: 'utf8' }).split(/\s/)[0];
  // 2) S8: the live probe of our live deploy — before any new deploy decision.
  const step = probeStep(state, { mainSha, now, isAlive: pidAlive });
  if (step === 'fut') return; // another round is probing
  if (step === 'feladva') {
    say(`🚨 ÉLŐ PRÓBA ${state.probe.sha.slice(0, 8)}: ${PROBE_MAX_TRIES} kísérlet után sem futott le (infrahiba) — kézi ellenőrzés kell; a deploy folytatódik.`);
    state.lastLiveSha = state.probe.sha;
    delete state.probe;
  } else if (step === 'futtat') {
    const p = { ...state.probe, tries: (state.probe.tries ?? 0) + 1, pid: process.pid, startedAt: now };
    state.probe = p;
    if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, at: new Date(now).toISOString() }, null, 2));
    const r = await liveProbeAfterDeploy({
      sha: p.sha, prev: p.prev, say, git: gitRun, runProbe: dry ? dryProbe(say) : runEloProba, feladat: dry ? () => null : feladatPrElo,
      writeProbeFile,
    });
    if (r.retry) delete state.probe.pid;
    else {
      if (r.verdict === 'FAIL') state.probeFailed = { sha: p.sha, at: new Date(now).toISOString() };
      else state.lastLiveSha = p.sha;
      delete state.probe;
    }
    if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, at: new Date(now).toISOString() }, null, 2));
    return; // one step per round: the next round decides about new deploys
  } else if (step === 'bukott') {
    if (state.action !== 'proba-bukott') say(`VÁR: main ${mainSha.slice(0, 8)} élő próbája bukott (rollback) — vakon nem telepítem újra; javítás kell.`);
    if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, action: 'proba-bukott', mainSha, at: new Date(now).toISOString() }, null, 2));
    return;
  }
  const [d] = await render(`/services/${RENDER_SERVICE_ID}/deploys?limit=1`);
  const latest = d?.deploy ? { id: d.deploy.id, commit: d.deploy.commit?.id ?? null, status: d.deploy.status } : null;

  let guard = { code: 0, summary: '' };
  let rt = { json: { mode: 'off' } };
  const behind = !(latest && latest.commit === mainSha);
  if (behind && !(latest && RUNNING.has(latest.status))) {
    const g = spawnSync('bash', [join(root, 'scripts', 'qa', 'active-runs-guard.sh')], { cwd: root, encoding: 'utf8', timeout: 90_000 });
    guard = {
      code: g.status ?? 2,
      summary: `${g.stdout ?? ''}\n${g.stderr ?? ''}`.split('\n').map((l) => l.trim()).filter((l) => /^(GUARD|AKTIV)/.test(l)).join(' '),
    };
    const { fetchRtWithFallback } = await import('../qa/gates/pre-merge-gate.mjs');
    const cfg = gatesConfig();
    rt = await fetchRtWithFallback([cfg.rtStatusUrl, ...(cfg.rtStatusFallbackUrls ?? [])]);
  }
  const decision = decideDeploy({ mainSha, latest, guard, rt });
  const short = mainSha.slice(0, 8);
  const changed = state.action !== decision.action || state.mainSha !== mainSha;

  if (decision.action === 'naprakesz') {
    // nothing to do (our own deploys are reported above by id)
  } else if (decision.action === 'fut') {
    if (changed) say(`deploy fut (${decision.reason}) — main ${short}`);
  } else if (decision.action === 'bukott') {
    if (changed) say(`🚨 A DEPLOY BUKOTT: ${decision.reason} — main ${short}. Nem próbálom vakon újra; javítás vagy kézi újraindítás kell.`);
  } else if (decision.action === 'var') {
    if (state.action !== 'var') state.waitSince = now;
    if (changed || now - (state.lastWaitReport ?? 0) >= WAIT_REPORT_MS) {
      const since = state.waitSince && now - state.waitSince >= 60_000 ? ` (${Math.round((now - state.waitSince) / 60_000)} perce)` : '';
      say(`VÁR: main ${short} nincs élesítve${since} — ${decision.reason}`);
      state.lastWaitReport = now;
    }
  } else if (decision.action === 'telepit') {
    if (dry) say(`DRY: telepítené a ${short} commitot (élő: ${latest ? `${String(latest.commit).slice(0, 8)} ${latest.status}` : 'nincs'})`);
    else {
      const started = await render(`/services/${RENDER_SERVICE_ID}/deploys`, { method: 'POST', body: JSON.stringify({ commitId: mainSha }) });
      state.pending = { sha: mainSha, deployId: started?.id ?? started?.deploy?.id, healthFails: 0, at: new Date(now).toISOString() };
      say(`DEPLOY INDÍTVA: ${short} (nincs aktív gyártás, nincs élő meccs)`);
    }
  }
  if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, action: decision.action, mainSha, at: new Date(now).toISOString() }, null, 2));
  else say(`DRY döntés: ${decision.action}${decision.reason ? ` — ${decision.reason}` : ''} (main ${short}, élő: ${latest ? `${String(latest.commit).slice(0, 8)} ${latest.status}` : 'nincs'})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { process.stdout.write(`[deploy-ütemező] HIBA: ${String(e?.message ?? e).slice(0, 300)}\n`); process.exit(1); });
}
