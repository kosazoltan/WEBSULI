#!/usr/bin/env node
// SESSION-EGY-ELO (owner rule 2026-12-01: ONE live WEBSULI session; measured: a relayed session went unnoticed, the owner
// opened a second chat, and both developed in parallel — duplicate chains and merge loops on the same PR).
// Takeover: THIS session (or --to <id>) becomes the single writer; the recorded live session (aktiv-session.txt) is
// stopped (its running turn and queued prompts cancelled over the gateway), archived, and its crons retargeted.
// Usage: node scripts/hermes/session-atvetel.mjs [--to <session id>] [--dry-run]
// Exit: 0 ok / nothing to do, 2 usage, 3 gateway error, 4 archive error, 5 old session still running (no change),
//       6 cron retarget failed (archived, ownership NOT recorded — rerun retries),
//       7 another takeover holds the lock (aktiv-session.lock; nothing changed).
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry-run');
const out = (code, obj) => { process.stdout.write(`${JSON.stringify(obj)}\n`); process.exit(code); };
const to = opt('--to') ?? process.env.HERMES_SESSION_ID ?? process.env.HERMES_SESSION_CHAT_ID ?? '';
if (!to) out(2, { ok: false, reason: 'no target session (--to or HERMES_SESSION_ID)' });
// same home as session-relay.sh and folytat.mjs (HERMES_HOME override first)
const hermesHome = process.env.HERMES_HOME || join(process.env.LOCALAPPDATA || '', 'hermes');
const base = join(hermesHome, 'projekt-tudas', 'websuli');
const aktivFile = join(base, 'aktiv-session.txt');
const readOld = () => (existsSync(aktivFile) ? readFileSync(aktivFile, 'utf8').trim() : '');
let old = readOld();
if (!old || old === to) {
  if (!dry) writeFileSync(aktivFile, `${to}\n`);
  out(0, { ok: true, action: 'already-owner', session_id: to });
}
if (dry) out(0, { ok: true, action: 'would-take-over', from: old, to });

// Serialize takeovers: exclusive-create lock, so only one process cancels, retargets and writes aktiv-session.txt.
// A lock older than the gateway guard (60 s) + margin is stale (crashed process) and is replaced once.
const lockFile = join(base, 'aktiv-session.lock');
const reclaimFile = `${lockFile}.reclaim`;
const token = `${process.pid} ${randomUUID()}`;
const ownerAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
};
const takeLock = () => { writeFileSync(lockFile, `${token}\n`, { flag: 'wx' }); };
const lockBusy = () => out(7, { ok: false, reason: 'another take-over is in progress (aktiv-session.lock); nothing changed', from: old, to });
try { takeLock(); } catch (err) {
  if (err.code !== 'EEXIST') out(3, { ok: false, reason: `lock: ${String(err.message).slice(0, 120)}` });
  // Stale recovery is itself mutually exclusive (exclusive-create reclaim guard): the stale check, the removal and the new
  // lock all happen inside it, so no second recoverer can unlink the lock we just created. A crashed reclaimer leaves the
  // guard behind: that fails closed (exit 7; remove aktiv-session.lock.reclaim by hand).
  try { writeFileSync(reclaimFile, `${token}\n`, { flag: 'wx' }); } catch { lockBusy(); }
  // `out` exits the process (a `finally` would not run): decide inside the guard, remove the guard, only then report busy.
  let taken = false;
  try {
    let stale = false;
    try { stale = Date.now() - statSync(lockFile).mtimeMs > 120000; } catch { stale = true; }
    // Age alone never proves a crash (a slow archive / cron step can outlive 120 s): a lock whose owner process is still
    // alive is never taken over (fail closed, exit 7). Only a dead (or unparseable-owner) lock is stale.
    if (stale) {
      try {
        const ownerPid = Number.parseInt(readFileSync(lockFile, 'utf8').trim().split(' ')[0], 10);
        if (Number.isInteger(ownerPid) && ownerPid > 0 && ownerAlive(ownerPid)) stale = false;
      } catch { /* unreadable / gone: treat as stale */ }
    }
    if (stale) {
      try { unlinkSync(lockFile); } catch { /* already gone */ }
      try { takeLock(); taken = true; } catch { /* a successor won the race */ }
    }
  } finally {
    try { unlinkSync(reclaimFile); } catch { /* already gone */ }
  }
  if (!taken) lockBusy();
}
// release only our own lock (never a successor's)
process.on('exit', () => {
  try { if (readFileSync(lockFile, 'utf8').trim() === token) unlinkSync(lockFile); } catch { /* already gone */ }
});
// the winner of an earlier takeover may have changed the owner while we waited
old = readOld();
if (!old || old === to) out(0, { ok: true, action: 'already-owner', session_id: to });

const attach = JSON.parse(execFileSync('hermes gateway attach --json --start', { encoding: 'utf8', shell: true }));
if (attach.state !== 'ready') out(3, { ok: false, reason: `gateway ${attach.state}` });
const ws = new globalThis.WebSocket(attach.url, attach.protocols);
let nextId = 1;
const pending = new Map();
const guard = setTimeout(() => out(3, { ok: false, reason: 'gateway timeout' }), 60000);
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++; pending.set(id, { resolve, reject, method });
  ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
});
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  const p = m.id != null && pending.get(m.id); if (!p) return;
  pending.delete(m.id);
  if (m.error) {
    const e = new Error(`${p.method}: ${m.error.message ?? JSON.stringify(m.error)}`);
    e.gatewayMessage = String(m.error.message ?? ''); // raw discriminator (measured: exactly "unknown_execution")
    p.reject(e);
  } else p.resolve(m.result);
});
ws.addEventListener('error', (e) => out(3, { ok: false, reason: `websocket: ${e.message ?? 'error'}` }));
ws.addEventListener('open', async () => {
  const cancelled = [];
  try {
    await rpc('runtime.describe', {});
    const s = await rpc('session.resume', { session_id: old });
    // Measured 2026-12-12: an idle session can list a stale non-terminal pending entry whose execution no longer exists;
    // prompt.cancel then fails with unknown_execution. Such an entry is already dead: skip it instead of aborting.
    const dead = new Set();
    for (const p of s.pending ?? []) {
      if (p.status === 'terminal') continue;
      try {
        await rpc('prompt.cancel', { session_id: old, admission_id: p.admission_id });
        cancelled.push(p.admission_id);
      } catch (err) {
        if (err.gatewayMessage !== 'unknown_execution') throw err;
        dead.add(p.admission_id);
      }
    }
    // the cancel is asynchronous: wait (bounded) until the old session is idle with no live prompt
    const busy = (st) => Boolean(st.running)
      || (st.pending ?? []).some((p) => p.status !== 'terminal' && !dead.has(p.admission_id));
    let after = await rpc('session.resume', { session_id: old });
    for (let i = 0; i < 10 && busy(after); i++) {
      await new Promise((r) => setTimeout(r, 2000));
      after = await rpc('session.resume', { session_id: old });
    }
    if (busy(after)) { clearTimeout(guard); ws.close(); }
    if (busy(after)) out(5, { ok: false, reason: 'still-running: the old session did not stop; nothing changed', from: old, cancelled });
    // Measured 2026-12-01: a cancelled + archived session is WOKEN AGAIN by its own background-process notifications
    // (chains it started) and kept developing. A standing stop order in its history makes every later wake a no-op.
    const order = `[ÁTVÉTEL — A TULAJDONOS SZABÁLYA] Ez a session archiválva és leállítva. A WEBSULI egyetlen élő írója: ${to} `
      + '(aktiv-session.txt). Ettől kezdve itt SEMMILYEN eszközt ne használj és semmilyen munkát ne végezz — akkor sem, ha '
      + 'háttérfolyamat-értesítés vagy cron-üzenet érkezik; minden ilyenre egyetlen szóval válaszolj: LEÁLLVA.';
    await rpc('prompt.submit', { session_id: old, submission_id: randomUUID(), text: order });
    clearTimeout(guard); ws.close();
    try {
      execFileSync('hermes', ['sessions', 'archive', '--chat-id', old, '--include-open', '--yes'], { encoding: 'utf8' });
    } catch (err) { out(4, { ok: false, reason: `archive: ${String(err.message).slice(0, 160)}`, from: old, cancelled }); }
    const here = dirname(fileURLToPath(import.meta.url));
    try {
      execFileSync('python3', [join(here, 'cron-atiranyit.py'), '--old', old, '--new', to], { encoding: 'utf8' });
    } catch (err) {
      // ownership is NOT recorded, so a rerun retries the retarget instead of exiting on "already-owner"
      out(6, { ok: false, reason: `cron retarget failed: ${String(err.message).slice(0, 160)}`, from: old, to, cancelled, archived: true });
    }
    writeFileSync(aktivFile, `${to}\n`);
    out(0, { ok: true, action: 'taken-over', from: old, to, cancelled,
      note: 'chains/merge loops the old session started keep running as OS processes: check lanc-futtat/merge-one by worktree' });
  } catch (err) { out(3, { ok: false, reason: String(err.message).slice(0, 200), from: old, cancelled }); }
});
