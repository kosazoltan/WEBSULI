#!/usr/bin/env node
// Autonomous continuation of the live WEBSULI Desktop session (owner, 2026-12-01: the relayed session must continue the
// previous session's work on its own). Hermes ends a turn when the model stops; nothing re-prompts it. This script,
// run by a script-only cron (scripts/hermes/folytat-cron.sh), nudges the live WEBSULI session through the shared
// gateway (`session.resume` → state check → `prompt.submit`) ONLY when it is truly idle.
// Target: projekt-tudas/websuli/aktiv-session.txt (written by session-relay.sh) when that session is live, else the
// newest interactive (not cron/subagent, not archived) WEBSULI session (cwd under the repo or 'websuli' in the title).
// Skip when (session store): archived; it is the single-writer-locked old session (egyiro.lock); active within
// --idle-min minutes; the last stored message is not the assistant's; that message carries a stop marker
// ([VÁR-TULAJDONOSRA] = waits for an owner decision, [MUNKA-KÉSZ] = nothing left in the handoff); the last 2 nudges
// produced no tool call (no progress → the owner must look). Skip when (gateway): a turn is running, a prompt is
// pending, or a request is open (e.g. an unanswered clarify form).
// Usage: node scripts/hermes/folytat.mjs [--session <id>] [--idle-min 20] [--text-file <f>] [--dry-run] [--db-only]
//   --dry-run: full check, no prompt.submit ("would-nudge"); --db-only: session-store checks only, no gateway ("db-ok").
// Output: one JSON line {action: "nudged"|"would-nudge"|"db-ok"|"skip"|"error", reason, session_id}.
// Exit 0 also for "skip"; 2 usage; 3 gateway; 6 rpc.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
const dry = argv.includes('--dry-run');
const dbOnly = argv.includes('--db-only');
const idleMin = Number(opt('--idle-min', '20'));
const textFile = opt('--text-file');
const repo = (process.env.WEBSULI_REPO || 'D:\\repo\\WEBSULI').toLowerCase();
// A stop marker counts only at the very end of the answer (session-start.md: last line); a marker quoted mid-text does not.
const STOP = /\[(VÁR-TULAJDONOSRA|MUNKA-KÉSZ)\][\s.!]*$/;
const NUDGE_PREFIX = '[FOLYTAT]';
const MAX_IDLE_NUDGES = 2;
const DEFAULT_TEXT = `${NUDGE_PREFIX} Automatikus folytatás (scripts/hermes/folytat.mjs, nem tulajdonosi utasítás — az inboxban `
  + '`--nem-feladat folytat-nudge`). Folytasd autonóm módon a handoff és a feladat-DB szerinti következő lépéssel '
  + '(repó-szabályok, feladatonként 1 PR). Ha tulajdonosi döntés kell: clarify űrlap, és a válasz végére írd: '
  + '[VÁR-TULAJDONOSRA]. Ha a handoff minden lépése kész és igazolt: záró jelentés, a végére: [MUNKA-KÉSZ].';
const out = (code, obj) => { console.log(JSON.stringify(obj)); process.exit(code); };
if (!Number.isFinite(idleMin) || idleMin < 1) out(2, { action: 'error', reason: '--idle-min must be >= 1' });
if (textFile && !existsSync(textFile)) out(2, { action: 'error', reason: '--text-file not found' });
// Every nudge carries the prefix, so the no-progress guard below also counts --text-file nudges.
const rawText = textFile ? readFileSync(textFile, 'utf8') : DEFAULT_TEXT;
const text = rawText.trimStart().startsWith(NUDGE_PREFIX) ? rawText : `${NUDGE_PREFIX} ${rawText}`;

const hermesHome = process.env.HERMES_HOME || join(process.env.LOCALAPPDATA || '', 'hermes');
const projDir = join(hermesHome, 'projekt-tudas', 'websuli');
const firstLine = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split(/\r?\n/)[0].trim() : '');
const contentText = (c) => (typeof c === 'string' ? c : JSON.stringify(c ?? ''));

const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(join(hermesHome, 'state.db'), { readOnly: true });
const live = (id) => (id ? db.prepare('SELECT id FROM sessions WHERE id = ? AND archived = 0').get(id) : undefined);
let sessionId = opt('--session');
if (!sessionId) {
  const relayed = firstLine(join(projDir, 'aktiv-session.txt'));
  sessionId = live(relayed)?.id;
}
if (!sessionId) {
  const row = db.prepare(
    "SELECT id FROM sessions WHERE archived = 0 AND source NOT IN ('cron', 'subagent')"
    // cwd = the repo or a directory below it (separator-bounded: D:\\repo\\WEBSULI-backup is NOT the repo)
    + " AND (lower(coalesce(cwd, '')) IN (?, ?) OR lower(coalesce(cwd, '')) LIKE ? OR lower(coalesce(cwd, '')) LIKE ?"
    + " OR lower(coalesce(title, '')) LIKE '%websuli%') ORDER BY started_at DESC LIMIT 1",
  ).get(repo, `${repo}\\`, `${repo}\\%`, `${repo}/%`);
  sessionId = row?.id;
}
const meta = sessionId ? db.prepare('SELECT last_activity_at, archived FROM sessions WHERE id = ?').get(sessionId) : null;
// Newest first; tool rows and assistant tool-call rows mark progress.
const rows = meta ? db.prepare(
  'SELECT role, content, tool_name FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 400',
).all(sessionId) : [];
db.close();

if (!sessionId || !meta) out(0, { action: 'skip', reason: 'no live interactive WEBSULI session' });
if (Number(meta.archived)) out(0, { action: 'skip', reason: 'session archived', session_id: sessionId });
if (firstLine(join(projDir, 'egyiro.lock')) === sessionId) {
  out(0, { action: 'skip', reason: 'single-writer lock (this session handed over its work)', session_id: sessionId });
}
const idleFor = (Date.now() / 1000 - Number(meta.last_activity_at || 0)) / 60;
const base = { session_id: sessionId, idle_min: Number(idleFor.toFixed(1)) };
if (idleFor < idleMin) out(0, { action: 'skip', reason: `active ${idleFor.toFixed(1)} min ago`, ...base });

const lastMsg = rows.find((r) => r.role === 'user' || r.role === 'assistant');
if (!lastMsg || lastMsg.role !== 'assistant') out(0, { action: 'skip', reason: `last message role ${lastMsg?.role ?? 'none'}`, ...base });
const lastText = contentText(lastMsg.content);
if (STOP.test(lastText)) out(0, { action: 'skip', reason: `stop marker ${lastText.match(STOP)[0]}`, ...base });

// No-progress guard: consecutive nudges whose answer used no tool at all.
let idleNudges = 0;
let toolSeen = false;
for (const r of rows) {
  if (r.role === 'tool' || r.tool_name) { toolSeen = true; continue; }
  if (r.role !== 'user') continue;
  if (!contentText(r.content).trimStart().startsWith(NUDGE_PREFIX) || toolSeen) break;
  idleNudges += 1;
  toolSeen = false;
}
if (idleNudges >= MAX_IDLE_NUDGES) {
  out(0, { action: 'skip', reason: `no progress after ${idleNudges} nudges (no tool call) — owner must look`, ...base });
}
if (dbOnly) out(0, { action: 'db-ok', ...base });

let attach;
try { attach = JSON.parse(execFileSync('hermes gateway attach --json --start', { encoding: 'utf8', shell: true })); }
catch (err) { out(3, { action: 'error', reason: `gateway attach: ${String(err.message).slice(0, 160)}` }); }
if (attach.state !== 'ready') out(3, { action: 'error', reason: `gateway ${attach.state}` });
// `WebSocket` is a Node.js global since v22 (stable, no import needed); fail clearly on an older runtime.
if (typeof globalThis.WebSocket !== 'function') out(3, { action: 'error', reason: 'Node.js >= 22 required (global WebSocket)' });

const ws = new globalThis.WebSocket(attach.url, attach.protocols);
let nextId = 1;
const pending = new Map();
const guard = setTimeout(() => out(3, { action: 'error', reason: 'gateway timeout', session_id: sessionId }), 90000);
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++; pending.set(id, { resolve, reject, method });
  ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
});
const finish = (code, obj) => { clearTimeout(guard); try { ws.close(); } catch { /* closed */ } out(code, obj); };
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  const p = m.id != null && pending.get(m.id); if (!p) return;
  pending.delete(m.id);
  if (m.error) p.reject(new Error(`${p.method}: ${m.error.message ?? JSON.stringify(m.error)}`)); else p.resolve(m.result);
});
ws.addEventListener('error', (e) => out(3, { action: 'error', reason: `websocket: ${e.message ?? 'error'}` }));
ws.addEventListener('open', async () => {
  try {
    await rpc('runtime.describe', {});
    const s = await rpc('session.resume', { session_id: sessionId });
    if (s.running) return finish(0, { action: 'skip', reason: 'turn running', ...base });
    if ((s.pending || []).length || (s.prompts || []).length) return finish(0, { action: 'skip', reason: 'prompt pending', ...base });
    if ((s.open_requests || []).length) return finish(0, { action: 'skip', reason: 'open request (owner form)', ...base });
    const msgs = s.messages || [];
    const last = msgs[msgs.length - 1];
    const gwText = contentText(last?.content);
    if (!last || last.role !== 'assistant') return finish(0, { action: 'skip', reason: `last message role ${last?.role ?? 'none'}`, ...base });
    if (STOP.test(gwText)) return finish(0, { action: 'skip', reason: `stop marker ${gwText.match(STOP)[0]}`, ...base });
    if (dry) return finish(0, { action: 'would-nudge', ...base });
    await rpc('prompt.submit', { session_id: sessionId, submission_id: randomUUID(), text });
    return finish(0, { action: 'nudged', ...base });
  } catch (err) {
    return finish(6, { action: 'error', reason: String(err.message ?? err), session_id: sessionId });
  }
});
