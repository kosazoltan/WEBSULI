#!/usr/bin/env node
// Start a NEW, Desktop-visible Hermes session for a repo and submit its first prompt
// (session-relay blueprint §6.11 step 2, Hermes-specific).
//
// Hermes has no `start_session` tool. The Desktop app creates sessions over the shared gateway WebSocket:
// `hermes gateway attach --json --start` → ws protocol `hermes-gateway-v1` → `session.create` + `prompt.submit`.
// Measured 2026-12-01: a session created this way with `cwd` = the repo shows in the Desktop sidebar (owner confirmed)
// and its turn runs inside the gateway (it continues after this client disconnects). A cron-started session does NOT
// show in the Desktop (owner, 2026-12-01) — never use cron for the relay.
//
// SESSION-EGY-ELO (measured 2026-12-01): the Desktop did NOT bring a gateway-created session forward, the owner did not
// notice it and opened a second chat — two sessions developed in parallel. So the new session inherits the old one's
// model/provider (`--inherit`, default HERMES_SESSION_ID), gets a title, and after the proof it is OPENED in the Desktop
// with the `hermes://open/<session id>` deep link (Desktop log: `[deeplink] delivered open/<id>`); `--no-open` skips it.
//
// Usage: node scripts/hermes/uj-session.mjs --cwd <repo> --prompt-file <file> [--timeout-s 120] [--inherit <session id>]
//        [--title <text>] [--no-open] [--dry-run]
// Output: one JSON line. Exit 0 only when the gateway admitted the prompt AND the session row in state.db shows at least
// one stored message (evidence that the turn started). 2 = usage, 3 = gateway not ready, 4 = no evidence in time,
// 5/6 = websocket / RPC error.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
const cwd = opt('--cwd');
const promptFile = opt('--prompt-file');
const dry = argv.includes('--dry-run');
const timeoutS = Number(opt('--timeout-s', '120'));
const inherit = opt('--inherit', process.env.HERMES_SESSION_ID || process.env.HERMES_SESSION_CHAT_ID || '');
const noOpen = argv.includes('--no-open');
const title = opt('--title', `WEBSULI fejlesztés — relé ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);

function out(code, obj) { console.log(JSON.stringify(obj)); process.exit(code); }
if (!cwd || !existsSync(cwd)) out(2, { ok: false, error: '--cwd <existing directory> is required' });
if (!dry && (!promptFile || !existsSync(promptFile))) out(2, { ok: false, error: '--prompt-file <file> is required' });
const text = dry ? '' : readFileSync(promptFile, 'utf8');
if (!dry && !text.trim()) out(2, { ok: false, error: 'empty prompt' });

const hermesHome = process.env.HERMES_HOME || join(process.env.LOCALAPPDATA || '', 'hermes');

function storedMessages(sessionId) {
  // Read-only look at the canonical session store (no writes; the gateway owns it).
  return import('node:sqlite').then(({ DatabaseSync }) => {
    const db = new DatabaseSync(join(hermesHome, 'state.db'), { readOnly: true });
    try {
      const row = db.prepare('SELECT message_count, cwd FROM sessions WHERE id = ?').get(sessionId);
      return row ? Number(row.message_count || 0) : -1;
    } finally { db.close(); }
  });
}

/** The old session's model / provider (state.db), so the relayed session runs on the same model. */
function inheritedModel(sessionId) {
  if (!sessionId) return Promise.resolve({});
  return import('node:sqlite').then(({ DatabaseSync }) => {
    const db = new DatabaseSync(join(hermesHome, 'state.db'), { readOnly: true });
    try {
      const row = db.prepare('SELECT model, billing_provider FROM sessions WHERE id = ?').get(sessionId);
      // a failed lookup stops the relay (outer handler) — silently falling back to the gateway default model is the bug
      if (!row) throw new Error(`inherit: session ${sessionId} not in state.db`);
      return { ...(row.model ? { model: String(row.model) } : {}), ...(row.billing_provider ? { provider: String(row.billing_provider) } : {}) };
    } finally { db.close(); }
  });
}

/** Bring the new session forward in the Desktop (Windows: the registered hermes:// handler). */
function openInDesktop(sessionId) {
  if (noOpen || process.platform !== 'win32') return false;
  try {
    execFileSync('cmd.exe', ['/d', '/s', '/c', `start "" "hermes://open/${encodeURIComponent(sessionId)}"`], { windowsVerbatimArguments: true, stdio: 'ignore' });
    return true;
  } catch { return false; }
}

let attach;
try {
  attach = JSON.parse(execFileSync('hermes gateway attach --json --start', { encoding: 'utf8', shell: true }));
} catch (err) { out(3, { ok: false, error: `gateway attach failed: ${String(err.message).slice(0, 200)}` }); }
if (attach.state !== 'ready') out(3, { ok: false, error: `gateway not ready: ${attach.state} ${attach.reason_code ?? ''}` });

// `WebSocket` is a Node.js global since v22 (stable, no import needed); fail clearly on an older runtime.
if (typeof globalThis.WebSocket !== 'function') out(3, { ok: false, error: 'Node.js >= 22 with the global WebSocket is required' });
const ws = new globalThis.WebSocket(attach.url, attach.protocols);
let nextId = 1;
const pending = new Map();
const guard = setTimeout(() => out(4, { ok: false, error: 'timeout waiting for the gateway' }), timeoutS * 1000);

function rpc(method, params) {
  const id = nextId++;
  ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}
ws.addEventListener('message', (ev) => {
  let msg; try { msg = JSON.parse(ev.data); } catch { return; }
  const p = msg.id != null && pending.get(msg.id);
  if (!p) return; // streaming events are not needed: evidence comes from the session store
  pending.delete(msg.id);
  if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message ?? JSON.stringify(msg.error)}`)); else p.resolve(msg.result);
});
ws.addEventListener('error', (e) => out(5, { ok: false, error: `websocket: ${e.message ?? 'error'}` }));

ws.addEventListener('open', async () => {
  let sessionId = null;
  try {
    const desc = await rpc('runtime.describe', {});
    if (dry) { clearTimeout(guard); ws.close(); out(0, { ok: true, dry: true, gateway: attach.state, runtime: Object.keys(desc ?? {}).length }); }
    const inherited = await inheritedModel(inherit); // undefined fields are dropped by JSON.stringify
    const created = await rpc('session.create', {
      request_id: `relay-${randomUUID()}`, source: 'gui', cwd, title, model: inherited.model, provider: inherited.provider,
      client: { name: 'websuli-session-relay', version: '1', kind: 'desktop' },
    });
    sessionId = created.session_id;
    await rpc('prompt.submit', { session_id: sessionId, submission_id: randomUUID(), text });
    const deadline = Date.now() + timeoutS * 1000;
    for (;;) {
      const n = await storedMessages(sessionId);
      if (n >= 1) { clearTimeout(guard); ws.close(); out(0, { ok: true, session_id: sessionId, stored_messages: n, cwd, opened: openInDesktop(sessionId) }); }
      if (Date.now() > deadline) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    clearTimeout(guard); ws.close();
    out(4, { ok: false, session_id: sessionId, error: 'prompt admitted but no stored message in time' });
  } catch (err) {
    clearTimeout(guard); try { ws.close(); } catch { /* closed */ }
    out(6, { ok: false, session_id: sessionId, error: String(err.message ?? err) });
  }
});
