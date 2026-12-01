#!/usr/bin/env node
// Deploy scheduler (docs/specs/2026-12-01-deploy-utemezo.md, KAPU-VARAKOZAS S2).
// Merge no longer deploys (Render autoDeploy=no): every 5 minutes this script compares the main HEAD with the latest Render
// deploy and starts a deploy of exactly the main HEAD only when no live production run (active-runs-guard.sh) and no live
// multiplayer match (/api/rt/status) is running. It then follows the deploy to `live` + /api/health.
// Quiet by design (Hermes no-agent cron delivers stdout): prints only on state changes, and while waiting at most every 30 min.
//
// Usage: node scripts/ops/deploy-utemezo.mjs [--dry] [--state <file>]
// Key: RENDER_API_KEY from the environment, or the first `RENDER_API_KEY=` line of $HERMES_ENV_FILE / %LOCALAPPDATA%/hermes/.env.
// The key value is never printed.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
    if (f.action === 'eles') say(`ÉLES ${ps} — Render live, /api/health OK (${health.detail})`);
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
