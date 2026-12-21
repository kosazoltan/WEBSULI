#!/usr/bin/env node
// Deploy scheduler (docs/specs/2026-12-01-deploy-utemezo.md, KAPU-VARAKOZAS S2).
// Merge no longer deploys (Render autoDeploy=no): every 5 minutes this script compares the main HEAD with the latest Render
// deploy and starts a deploy of exactly the main HEAD only when no live production run (active-runs-guard.sh) and no live
// multiplayer match (/api/rt/status) is running. It then follows the deploy to `live` + /api/health.
// Quiet by design (Hermes no-agent cron delivers stdout): prints only on state changes, and while waiting at most every 30 min.
// ELO-PROBA-DEPLOY (LANC-ELAKADAS-GYOKEROK S8; owner D5 2026-12-07: "Igen, az élő próba a deploy-ütemező része legyen, az
// élesítés után"; docs/specs/2026-12-07-elo-proba-deploy.md): once OUR deploy is live + healthy, the live probe of the deployed
// range (every PR's docs/specs/*-elo-proba.txt) runs here, and its verdict goes into the task DB (`feladat.py pr-elo`: OK →
// elo_ellenorizve). While a probe is pending no new deploy starts; a sha whose probe FAILED is not redeployed.
//
// Usage: node scripts/ops/deploy-utemezo.mjs [--dry] [--state <file>]
// Key: RENDER_API_KEY from the environment, or the first `RENDER_API_KEY=` line of $HERMES_ENV_FILE / %LOCALAPPDATA%/hermes/.env.
// The key value is never printed.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { healthOk, readHealth, runEloProba } from './elo-proba.mjs';
export { healthOk };
const validSha = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s) && !/^0+$/.test(s);

export function parseMain(text) {
  const match = /^([a-f0-9]{40})[ \t]+refs\/heads\/main$/.exec(text.trim());
  if (!validSha(match?.[1])) throw new Error('Érvénytelen távoli main');
  return match[1];
}

export async function stillCurrent({ latest, mainSha, readMain, readLatest }) {
  const fresh = await readLatest();
  return Boolean(latest?.id && fresh?.id === latest.id && fresh.status === latest.status &&
    fresh.commit === latest.commit && fresh.liveCommit === latest.liveCommit && validSha(mainSha) && readMain() === mainSha);
}

const RUNNING = new Set(['created', 'queued', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress']);
const FAILED = new Set(['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled']);
const WAIT_REPORT_MS = 30 * 60_000;

/** Pure decision. latest: { commit, status } of the newest Render deploy (or null). */
export function decideDeploy({ mainSha, latest, guard, rt, health }) {
  if (!validSha(mainSha) || !validSha(latest?.commit)) return { action: 'var', reason: 'Hiányos verzióadat' };
  if (!RUNNING.has(latest.status) && !FAILED.has(latest.status) && latest.status !== 'live') {
    return { action: 'var', reason: 'Ismeretlen telepítési állapot' };
  }
  if (latest && latest.commit === mainSha) {
    if (latest.status === 'live') return health?.ok && health.revision === mainSha
      ? { action: 'naprakesz' }
      : { action: 'var', reason: 'A nyilvános szerver verziója nem igazolt' };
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

// A scheduled checkout may lag origin/main. Fetch only missing objects, without
// moving a local branch, touching the working tree or following submodules.
export function ensureProbeRange({ sha, prev, git }) {
  if (!validSha(sha) || (prev != null && !validSha(prev))) throw new Error('Hibás próbatartomány');
  for (const id of prev ? [sha, prev] : [sha]) {
    const verify = () => git(['cat-file', '-e', id + '^{commit}']);
    try { verify(); } catch {
      git(['fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--refmap=', 'origin', id]);
      verify();
    }
  }
  if (prev) git(['merge-base', '--is-ancestor', prev, sha]);
}

/** The deployed range prev..sha (no prev → only the tip commit): its PRs and the lines of every *-elo-proba.txt in it. */
export function collectProbe({ prev, sha, git }) {
  if (!validSha(sha) || (prev != null && !validSha(prev))) throw new Error('Hibás próbatartomány');
  const from = prev || `${sha}^`;
  const prs = prsFromLog(git(['log', '--first-parent', '--format=%H%x09%s', `${from}..${sha}`]));
  const changed = String(git(['diff', '--name-only', '--diff-filter=ACMRT', from, sha, '--', 'docs/specs'])).split(/\r?\n/)
    .filter((f) => /^docs\/specs\/.+-elo-proba\.txt$/.test(f));
  const files = [];
  let probeText = '';
  for (const f of changed) {
    probeText += `# ${f}\n${git(['show', `${sha}:${f}`])}\n`;
    files.push(f);
  }
  return { prs, probeText, files };
}

/**
 * Runs the live probe of the deployed range once and writes the verdict per PR into the task DB.
 * runProbe({ sha, probeText }) → { code, line } (0 OK, 1 FAIL, 3 GYANUS, 2 infra);
 * feladat(pr, verdict, sha, evidence) → task-DB write. Infra (2 / unknown) → no DB write, retry: true.
 */
export async function liveProbeAfterDeploy({ sha, prev, git, runProbe, feladat, say }) {
  ensureProbeRange({ sha, prev, git });
  const { prs, probeText, files } = collectProbe({ prev, sha, git });
  const r = await runProbe({ sha, probeText });
  const verdict = VERDICTS[r.code] ?? 'INFRA';
  const short = sha.slice(0, 8);
  const list = prs.length ? prs.map((n) => `#${n}`).join(', ') : 'nincs PR a tartományban';
  if (verdict === 'INFRA') {
    say(`élő próba infrahiba ${short} (rc=${r.code}) — a következő körben újra: ${String(r.line ?? '').slice(0, 200)}`);
    return { verdict, code: r.code, prs, files, retry: true, tasks: [] };
  }
  const tasks = prs.map((n) => feladat(n, verdict, sha, r.line));
  if (tasks.some((t) => !Array.isArray(t?.tasks) || t.tasks.some((row) => row.hiba))) {
    say('Feladatnapló írási hiba, újrapróbálás szükséges.');
    return { verdict, code: r.code, prs, files, retry: true, tasks };
  }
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
    if (p.pid && p.startedAt && now - p.startedAt < PROBE_RUN_MS && isAlive(p.pid)) return 'fut';
    if ((p.tries ?? 0) >= PROBE_MAX_TRIES) return 'feladva';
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
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function gitRun(args) {
  return execFileSync('git', args, { cwd: root, timeout: 60_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** `feladat.py pr-elo <PR> <verdict>` — the task DB lives outside the repo; a failing write is reported, never fatal. */
function feladatPrElo(pr, verdict, sha, evidence) {
  const args = [join(root, 'scripts', 'kovetelmeny', 'feladat.py'), '--json', '--ha-van-db', 'pr-elo', String(pr), verdict, '--sha', sha,
    '--bizonyitek', String(evidence || sha).slice(0, 400)];
  for (const py of ['python3', 'python']) {
    const r = spawnSync(py, args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
    if (r.error || r.status === 9009) continue;
    if (r.status !== 0) process.stdout.write(`[deploy-ütemező] FIGYELEM: feladat-DB (PR #${pr}) rc=${r.status}: ${(r.stderr || r.stdout || '').trim().slice(0, 160)}\n`);
    if (r.status !== 0) return null;
    try { return JSON.parse(r.stdout); } catch { return null; }
  }
  return null;
}

export function deploySnapshot(records) {
  const d = records[0]?.deploy;
  if (!d?.id) return null;
  const live = records.find((r) => r.deploy?.status === 'live')?.deploy;
  return { id: d.id, commit: d.commit?.id, status: d.status, liveCommit: live?.id ? live.commit?.id : null };
}

export function recoverPending(state, latest) {
  const target = state.starting;
  if (target && latest?.id && latest.id !== target.previousId &&
      validSha(target.sha) && latest.commit === target.sha) {
    state.pending = { sha: target.sha, deployId: latest.id, healthFails: 0 };
    delete state.starting;
  }
}

export async function checkedDecision(options) {
  const { mainSha, latest, health, state } = options;
  if (state?.starting) {
    return { action: 'var', reason: 'Korábbi indítás eredménye ismeretlen, ellenőrizd a szolgáltatónál' };
  }
  const decision = decideDeploy(options);
  if (decision.action === 'naprakesz' && options.readMain() !== mainSha) {
    return { action: 'var', reason: 'Időközben változott a főág' };
  }
  if (decision.action === 'naprakesz' && state?.lastLiveSha !== mainSha) {
    return { action: 'proba', probe: { sha: mainSha, prev: state?.lastLiveSha ?? null, tries: 0 } };
  }
  if (decision.action !== 'telepit') return decision;
  if (!validSha(health?.revision) || health.revision === mainSha ||
      (latest.status === 'live' ? latest.commit : latest.liveCommit) !== health.revision) {
    return { action: 'var', reason: 'A futó változat nem igazol lemaradást' };
  }
  if (!(await stillCurrent(options))) {
    return { action: 'var', reason: 'A főág vagy a telepítés megváltozott, új ellenőrzés szükséges' };
  }
  return decision;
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
  const readLatest = async () => deploySnapshot(await render(`/services/${RENDER_SERVICE_ID}/deploys?limit=20`));
  if (state.starting && !state.pending) recoverPending(state, await readLatest());
  // 1) Our own started deploy first, by its id (#750 review).
  if (state.pending?.deployId) {
    const dep = await render(`/services/${RENDER_SERVICE_ID}/deploys/${state.pending.deployId}`);
    const current = dep?.deploy ?? dep;
    if (current?.id !== state.pending.deployId || !validSha(state.pending.sha) ||
        current?.commit?.id !== state.pending.sha) throw new Error('A függő telepítés nem azonosítható');
    const status = current.status;
    let health = null;
    if (status === 'live') {
      health = await readHealth({ sha: state.pending.sha });
    }
    const f = followPending(state.pending, status, health);
    const ps = state.pending.sha.slice(0, 8);
    if (f.action === 'eles') {
      say(`ÉLES ${ps} — Render live, /api/health OK (${health.detail})`);
      state.probe = { sha: state.pending.sha, prev: state.lastLiveSha ?? null, tries: 0 }; // S8: the live probe runs below
    }
    else if (f.action === 'bukott') say(`🚨 A DEPLOY BUKOTT: ${ps} (${f.reason}). Nem próbálom vakon újra; javítás vagy kézi újraindítás kell.`);
    else if (f.action === 'health-bukott') {
      state.probe = { sha: state.pending.sha, prev: state.lastLiveSha ?? null, tries: 0 };
      say(`🚨 ${ps} élő a Renderen, de az /api/health ${HEALTH_TRIES} körben sem jó (${f.reason}) — ellenőrizd.`);
    }
    else if (f.action === 'lezart') say(`a ${ps} deployt egy újabb váltotta (deactivated)`);
    if (f.action === 'fut' || f.action === 'health-var') {
      state.pending = f.pending;
      if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, at: new Date(now).toISOString() }, null, 2));
      return; // never start a second deploy while ours is unresolved
    }
    delete state.pending;
    if (f.action === 'health-bukott') {
      if (!dry) writeFileSync(stateFile, JSON.stringify(state, null, 2));
      return;
    }
  }
  const readMain = () => parseMain(gitRun(['ls-remote', 'origin', 'refs/heads/main']));
  const mainSha = readMain();
  // 2) S8: the live probe of our live deploy — before any new deploy decision.
  const step = probeStep(state, { mainSha, now, isAlive: pidAlive });
  if (step === 'fut') return; // another round is probing
  if (step === 'feladva') {
    say(`🚨 ÉLŐ PRÓBA ${state.probe.sha.slice(0, 8)}: ${PROBE_MAX_TRIES} kísérlet után sem futott le (infrahiba) — kézi ellenőrzés kell; a deploy folytatódik.`);
    state.probeFailed = { sha: state.probe.sha, at: new Date(now).toISOString() };
    delete state.probe;
    if (!dry) writeFileSync(stateFile, JSON.stringify(state, null, 2));
    return;
  } else if (step === 'futtat') {
    const p = { ...state.probe, tries: (state.probe.tries ?? 0) + 1, pid: process.pid, startedAt: now };
    state.probe = p;
    if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, at: new Date(now).toISOString() }, null, 2));
    if (dry) { say('DRY: függő élő próba'); return; }
    const r = await liveProbeAfterDeploy({
      sha: p.sha, prev: p.prev, say, git: gitRun, runProbe: runEloProba, feladat: feladatPrElo,
    }).catch(() => { say('Az élő próba nem olvasható, újrapróbálás szükséges.'); return { retry: true }; });
    if (r.retry) delete state.probe.pid;
    else {
      if (r.verdict !== 'OK') state.probeFailed = { sha: p.sha, at: new Date(now).toISOString() };
      else state.lastLiveSha = p.sha;
      delete state.probe;
    }
    if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, at: new Date(now).toISOString() }, null, 2));
    return; // one step per round: the next round decides about new deploys
  } else if (step === 'bukott') {
    if (state.action !== 'proba-bukott') say(`VÁR: main ${mainSha.slice(0, 8)} élő próbája bukott — vakon nem telepítem újra; javítás kell.`);
    if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, action: 'proba-bukott', mainSha, at: new Date(now).toISOString() }, null, 2));
    return;
  }
  const latest = await readLatest();
  let guard = { code: 2, summary: '' };
  let rt = { error: 'Nincs mérés' };
  const behind = !(latest && latest.commit === mainSha);
  if (behind && validSha(latest?.commit) && (FAILED.has(latest.status) || latest.status === 'live')) {
    const g = spawnSync('bash', [join(root, 'scripts', 'qa', 'active-runs-guard.sh')], { cwd: root, encoding: 'utf8', timeout: 90_000 });
    guard = {
      code: g.status ?? 2,
      summary: `${g.stdout ?? ''}\n${g.stderr ?? ''}`.split('\n').map((l) => l.trim()).filter((l) => /^(GUARD|AKTIV)/.test(l)).join(' '),
    };
    const { fetchRtWithFallback } = await import('../qa/gates/pre-merge-gate.mjs');
    const cfg = gatesConfig();
    rt = await fetchRtWithFallback([cfg.rtStatusUrl, ...(cfg.rtStatusFallbackUrls ?? [])]);
  }
  const health = await readHealth({ sha: mainSha });
  const decision = await checkedDecision({ mainSha, latest, guard, rt, health, readMain, readLatest, state });
  const short = mainSha.slice(0, 8);
  const changed = state.action !== decision.action || state.mainSha !== mainSha;

  if (decision.action === 'proba') {
    state.probe = decision.probe;
    say(`A következő körben nyilvános próba szükséges: ${short}`);
  } else if (decision.action === 'naprakesz') {
    // The public probe was already recorded for this revision.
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
      // If the connection breaks after POST, wait for a new Render record instead of repeating it.
      state.starting = { sha: mainSha, previousId: latest.id };
      writeFileSync(stateFile, JSON.stringify(state, null, 2));
      const started = await render(`/services/${RENDER_SERVICE_ID}/deploys`, { method: 'POST', body: JSON.stringify({ commitId: mainSha }) });
      state.pending = { sha: mainSha, deployId: started?.id ?? started?.deploy?.id, healthFails: 0, at: new Date(now).toISOString() };
      if (!state.pending.deployId) throw new Error('Hiányzik az indított telepítés azonosítója');
      delete state.starting;
      say(`DEPLOY INDÍTVA: ${short} (nincs aktív gyártás, nincs élő meccs)`);
    }
  }
  if (!dry) writeFileSync(stateFile, JSON.stringify({ ...state, action: decision.action, mainSha, at: new Date(now).toISOString() }, null, 2));
  else say(`DRY döntés: ${decision.action}${decision.reason ? ` — ${decision.reason}` : ''} (main ${short}, élő: ${latest ? `${String(latest.commit).slice(0, 8)} ${latest.status}` : 'nincs'})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { process.stdout.write(`[deploy-ütemező] HIBA: ${String(e?.message ?? e).slice(0, 300)}\n`); process.exit(1); });
}
