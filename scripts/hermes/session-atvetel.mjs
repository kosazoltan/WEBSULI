#!/usr/bin/env node
// SESSION-EGY-ELO (owner rule 2026-12-01: ONE live WEBSULI session; measured: a relayed session went unnoticed, the owner
// opened a second chat, and both developed in parallel — duplicate chains and merge loops on the same PR).
// Takeover: THIS session (or --to <id>) becomes the single writer; the recorded live session (aktiv-session.txt) is
// stopped (its running turn and queued prompts cancelled over the gateway), archived, and its crons retargeted.
// Usage: node scripts/hermes/session-atvetel.mjs [--to <session id>] [--dry-run]
// Exit: 0 ok / nothing to do, 2 usage, 3 gateway error, 4 archive error.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry-run');
const out = (code, obj) => { process.stdout.write(`${JSON.stringify(obj)}\n`); process.exit(code); };
const to = opt('--to') ?? process.env.HERMES_SESSION_ID ?? process.env.HERMES_SESSION_CHAT_ID ?? '';
if (!to) out(2, { ok: false, reason: 'no target session (--to or HERMES_SESSION_ID)' });
const base = join(process.env.LOCALAPPDATA ?? '', 'hermes', 'projekt-tudas', 'websuli');
const aktivFile = join(base, 'aktiv-session.txt');
const old = existsSync(aktivFile) ? readFileSync(aktivFile, 'utf8').trim() : '';
if (!old || old === to) {
  if (!dry) writeFileSync(aktivFile, `${to}\n`);
  out(0, { ok: true, action: 'already-owner', session_id: to });
}
if (dry) out(0, { ok: true, action: 'would-take-over', from: old, to });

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
  if (m.error) p.reject(new Error(`${p.method}: ${m.error.message ?? JSON.stringify(m.error)}`)); else p.resolve(m.result);
});
ws.addEventListener('error', (e) => out(3, { ok: false, reason: `websocket: ${e.message ?? 'error'}` }));
ws.addEventListener('open', async () => {
  const cancelled = [];
  try {
    await rpc('runtime.describe', {});
    const s = await rpc('session.resume', { session_id: old });
    for (const p of s.pending ?? []) {
      if (p.status === 'terminal') continue;
      await rpc('prompt.cancel', { session_id: old, admission_id: p.admission_id });
      cancelled.push(p.admission_id);
    }
    const after = await rpc('session.resume', { session_id: old });
    clearTimeout(guard); ws.close();
    try {
      execFileSync('hermes', ['sessions', 'archive', '--chat-id', old, '--include-open', '--yes'], { encoding: 'utf8' });
    } catch (err) { out(4, { ok: false, reason: `archive: ${String(err.message).slice(0, 160)}`, from: old, cancelled }); }
    writeFileSync(aktivFile, `${to}\n`);
    const here = dirname(fileURLToPath(import.meta.url));
    try { execFileSync('python3', [join(here, 'cron-atiranyit.py'), '--old', old, '--new', to], { encoding: 'utf8' }); }
    catch { /* crons are optional; the daily guard reports a stale delivery */ }
    out(0, { ok: true, action: 'taken-over', from: old, to, cancelled, old_running: Boolean(after.running),
      note: 'chains/merge loops the old session started keep running as OS processes: check lanc-futtat/merge-one by worktree' });
  } catch (err) { out(3, { ok: false, reason: String(err.message).slice(0, 200), from: old, cancelled }); }
});
