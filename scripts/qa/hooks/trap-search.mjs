#!/usr/bin/env node
// Önműködő csapdakeresés (docs/specs/2026-12-28-auto-csapdakereses.md, 2026-12-29-f25-csapda-inditaskor.md). Parancsot és fájlírást SOHA nem tilt, hibára is 0-val lép ki.
//  - UserPromptSubmit: a feladat szövegével keres, így a korábban elkövetett hiba még a tervezés előtt látszik.
//  - PreToolUse (Edit, Write): a szerkesztendő fájl csapdái, munkamenetenként és fájlonként egyszer.
//  - Stop: ha a munkamenetben be nem írt hiba maradt, EGYSZER visszaküldi az ügynököt a rögzítéshez.
//  - Hook nélküli ügynöknek: `node scripts/qa/hooks/trap-search.mjs --feladat "a feladat szövege vagy a fájlok neve"`.
//  - PostToolUseFailure (és a kimenetben jelzett bukásnál PostToolUse): a hibaszöveggel keres a rögzített csapdák között, a találatot az ügynök elé teszi,
//    és a hibát a `.gate/hiba-naplo.jsonl` fájlba írja (nem verziókezelt).
//  - SessionStart (tömörítés, folytatás, új munkamenet): a szabályt és a még csapdába nem írt hibákat adja vissza, így a tömörítés nem felejteti el.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_HITS = 3, FIELD = 320, QUERY_CHARS = 2500, JOURNAL_MAX = 200, OPEN_SHOWN = 6, OPEN_HOURS = 72, REPEAT_MS = 30 * 60_000;
const read = (p) => { try { return readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); } catch { return ''; } };
const files = (dir, re) => { try { return readdirSync(dir).filter((f) => re.test(f)).map((f) => join(dir, f)); } catch { return []; } };
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Titoknak vagy személyes adatnak látszó részek nélkül: a napló és a kérdés is ezt használja. */
export function redact(text) {
  return String(text ?? '')
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1***@')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<e-mail>')
    .replace(/\b((?:[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASS|JELSZO))["']?\s*[=:]\s*)\S+/gi, '$1***')
    .replace(/\b(?:sk|rk|pk|whsec|ghp|gho|ghs|github_pat|xox[bp]|AKIA)[-_A-Za-z0-9]{8,}/g, '***')
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 ***')
    .replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g, '***');
}

const STOP = new Set('the and for not was with that this from into egy hogy nem van volt csak meg mar vagy ezert mert utan elott mint kell lett error hiba exit code node modules source tests test home repo websuli users file line stack trace undefined null true false npm run git'.split(' '));
/** Ékezet nélküli, kisbetűs szavak; az összetett azonosító egészben és részenként is. */
export function tokens(text) {
  const out = [];
  for (const w of String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9][a-z0-9_.-]*[a-z0-9]/g) ?? []) {
    const parts = w.split(/[_.-]+/);
    for (const t of parts.length > 1 ? [w, ...parts] : [w]) if (t.length >= 3 && t.length <= 60 && !STOP.has(t) && !/^\d+$/.test(t)) out.push(t);
  }
  return out;
}

/** Minden rögzített csapda egy listában: `{ id, what, why, fix, at }`. */
export function loadTraps(root, memoryDir = null) {
  const traps = [], add = (id, what, why, fix, at = '') => { if (what || fix) traps.push({ id, what: what ?? '', why: why ?? '', fix: fix ?? '', at }); };
  for (const rel of ['.hermes/projekt/TRAP.md', '.hermes/projekt/archiv/TRAP-archiv.md']) {
    for (const line of read(join(root, rel)).split('\n')) {
      if (!/^\| 20\d\d-/.test(line)) continue;
      const [at, what, why, fix] = line.slice(1).split('|').map((c) => c.trim());
      add(`TRAP ${at.slice(0, 10)}`, what, why, fix, at);
    }
  }
  for (const part of read(join(root, 'docs/archiv/agent-csapdak-reszletek.md')).split(/^## (?=C-)/m).slice(1)) {
    const nl = part.indexOf('\n'), head = part.slice(0, nl), body = part.slice(nl + 1);
    const field = (re) => (re.exec(body)?.[1] ?? '').split(/\n- \*\*/)[0];
    add(head.split(/\s/)[0], `${head.replace(/^\S+\s*—?\s*/, '')} ${field(/\*\*Tünet[^*]*\*\*([\s\S]*)/)}`, field(/\*\*Gyökérok[^*]*\*\*([\s\S]*)/), field(/\*\*(?:Megelőzés|Szabály)[^*]*\*\*([\s\S]*)/) || body);
  }
  const unquote = (s) => { const t = (s ?? '').trim(); try { return t.startsWith('"') ? JSON.parse(t) : t.replace(/^'|'$/g, ''); } catch { return t; } };
  for (const p of [join(root, 'kanban/experience.yaml'), ...files(join(root, 'kanban/experience.d'), /\.ya?ml$/)]) {
    for (const card of read(p).split(/^ {2}- id:/m).slice(1)) {
      const get = (k) => unquote(new RegExp(`^ {4}${k}: (.*)$`, 'm').exec(card)?.[1]);
      add(`kártya ${unquote(card.split('\n')[0])}`, get('observed'), '', [get('fix'), get('rule')].filter(Boolean).join(' — '));
    }
  }
  for (const line of read(join(root, '.hermes/projekt/TUDAS.md')).split('\n')) if (/^- .{40}/.test(line)) add('TUDAS', line.slice(2), '', line.slice(2));
  if (memoryDir) for (const p of files(memoryDir, /\.md$/)) { const t = read(p); if (t) add(`memória ${p.split(/[\\/]/).pop()}`, t.slice(0, 1500), '', t.slice(0, 1500)); }
  return traps;
}

/** A hibaszöveghez leginkább illő csapdák (BM25). Találathoz legalább két, a táblában ritka közös szó kell. */
export function search(traps, query, limit = MAX_HITS) {
  const docs = traps.map((t) => tokens(`${t.what} ${t.what} ${t.why} ${t.fix}`)), n = docs.length || 1, avg = docs.reduce((s, d) => s + d.length, 0) / n || 1;
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const wanted = [...new Set(tokens(query))].filter((t) => df.has(t)), idf = (t) => Math.log(1 + (n - df.get(t) + 0.5) / (df.get(t) + 0.5));
  const rare = Math.log(1 + n / Math.max(3, n * 0.03));
  const scored = docs.map((d, i) => {
    let score = 0, strong = 0;
    for (const t of wanted) {
      const f = d.reduce((c, x) => c + (x === t ? 1 : 0), 0);
      if (!f) continue;
      score += (idf(t) * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.length) / avg));
      if (idf(t) >= rare) strong += 1;
    }
    return { trap: traps[i], score, strong };
  }).filter((x) => x.strong >= 2 && x.score >= 8).sort((a, b) => b.score - a.score);
  const seen = [], out = [];
  for (const x of scored) {
    // Ugyanaz a csapda több helyen is áll (tábla, részletek, kártya): egyszer elég.
    const words = new Set(tokens(x.trap.what));
    if (x.score < scored[0].score * 0.45 || seen.some((o) => [...words].filter((w) => o.has(w)).length >= 0.6 * Math.min(o.size, words.size))) continue;
    seen.push(words); out.push(x);
    if (out.length === limit) break;
  }
  return out;
}

const FAILED = /^(?:not ok \d+|# fail [1-9]\d*\b|npm (?:ERR!|error)\b|fatal: |Traceback \(most recent|\s*\d+ failed\b)|\bBUKOTT\b|^\[[\w-]+\] FAIL\b|\b(?:TypeError|ReferenceError|SyntaxError|AssertionError)\b.*:|\berror TS\d+:/m;
/** Csendes keresés vagy összehasonlítás 1-es kóddal: nem hiba. */
const quietMiss = (command, error) => /^Exit code 1\s*$/.test(error.trim()) || (/^Exit code 1\b/.test(error) && /^\s*(?:git\s+(?:grep|diff|check-ignore)|grep|rg|diff|cmp|test|\[)\b/.test(command) && !FAILED.test(error));

/** A bekövetkezett hiba szövege, vagy null, ha nincs teendő. */
export function failureOf(p) {
  const command = String(p.tool_input?.command ?? p.tool_input?.file_path ?? '');
  if (p.hook_event_name === 'PostToolUseFailure') {
    const error = String(p.error ?? '');
    return p.is_interrupt || !error || quietMiss(command, error) ? null : { command, error };
  }
  if (p.hook_event_name !== 'PostToolUse' || !/^(?:Bash|PowerShell)$/.test(p.tool_name ?? '')) return null;
  // Csapda- vagy forrásfájl olvasása közben a „BUKOTT” szó nem hiba.
  if (/^\s*(?:cat|head|tail|less|sed|grep|rg|git\s+(?:show|log|diff|grep))\b(?!.*(?:\.log\b|\/tmp\/))/.test(command)) return null;
  const r = p.tool_response, text = typeof r === 'string' ? r : [r?.stdout, r?.stderr].filter(Boolean).join('\n');
  const hit = FAILED.exec(text);
  return hit ? { command, error: text.slice(Math.max(0, hit.index - 600), hit.index + 1600) } : null;
}

/** A hiba egy sora a naplóba: az első beszédes sor, titok nélkül. */
export function headline(error) {
  const lines = redact(error).split('\n').map((l) => l.trim()).filter((l) => l && !/^Exit code \d+$/.test(l));
  return clip(lines.find((l) => FAILED.test(l)) ?? lines.find((l) => /error|hiba|cannot|denied|failed/i.test(l)) ?? lines[0] ?? 'ismeretlen hiba', 160);
}

const statePath = (root, name) => join(root, '.gate', name);
export function readJournal(root) {
  return read(statePath(root, 'hiba-naplo.jsonl')).split('\n').flatMap((l) => { try { const j = JSON.parse(l); return j?.at && j?.what ? [j] : []; } catch { return []; } });
}
/** Volt-e már a kulcs; ha nem, megjegyzi (nem verziókezelt, legfeljebb 600 sor). */
function firstTime(root, key) {
  const path = statePath(root, 'csapda-latott.txt'), seen = read(path).split('\n').filter(Boolean);
  if (seen.includes(key)) return false;
  mkdirSync(join(root, '.gate'), { recursive: true });
  writeFileSync(path, `${[...seen.slice(-599), key].join('\n')}\n`);
  return true;
}
/** Azok a csapdák, amelyek a fájlt név szerint említik; a legfrissebb elöl. Általános fájlnévnél a szülőmappa is kell. */
export function fileTraps(traps, file, limit = MAX_HITS) {
  const path = String(file ?? '').replace(/\\/g, '/'), name = basename(path), stem = name.replace(/\.[^.]+$/, '');
  if (name.length < 5 || !/\.\w+$/.test(name)) return [];
  const generic = /^(?:index|main|types|utils|package|README|config|routes|schema)$/i.test(stem), wanted = generic ? path.split('/').slice(-2).join('/') : name;
  const bounded = new RegExp(`(?:^|[^\\w-])${wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
  const hits = traps.filter((t) => bounded.test(`${t.what} ${t.why} ${t.fix}`)).reverse().sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  const kept = [];
  for (const trap of hits) {
    const words = new Set(tokens(trap.what));
    if (kept.some((k) => [...words].filter((w) => k.words.has(w)).length >= 0.6 * Math.min(k.words.size, words.size))) continue;
    kept.push({ trap, words });
    if (kept.length === limit) break;
  }
  return kept;
}
const list = (hits) => hits.map(({ trap }) => `- ${trap.id}: ${clip(trap.what, FIELD)}${trap.why ? ` | Ok: ${clip(trap.why, FIELD)}` : ''} | Megoldás: ${clip(trap.fix, FIELD)}`);
/** A feladathoz illő csapdák szövege, vagy null. */
export function forTask(traps, text) {
  const files = [...new Set(String(text).match(/[\w./\\-]+\.\w{2,5}\b/g) ?? [])].slice(0, 5).flatMap((f) => fileTraps(traps, f, 2));
  const hits = [...files, ...search(traps, redact(text).slice(0, QUERY_CHARS), 5)].filter((h, i, all) => all.findIndex((x) => x.trap === h.trap) === i).slice(0, 5);
  return hits.length ? ['[csapdák] Ilyen feladatnál korábban ezek a hibák történtek. Már a TERVBEN zárd ki őket, ne utólag javítsd:', ...list(hits)].join('\n') : null;
}
/** Rövid kérésnél („folytasd”) a feladat az ágból, az utolsó commitokból és a módosított fájlokból derül ki. */
function currentWork(root) {
  const git = (...args) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  return [git('branch', '--show-current').replace(/[/-]/g, ' '), git('log', '-3', '--format=%s'), git('diff', '--name-only', 'HEAD')].join('\n').slice(0, QUERY_CHARS);
}
const isTrapFile = (f) => /(?:agent-csapdak[\w-]*|TRAP[\w-]*|TUDAS)\.md$|experience(?:\.d[\\/][^\\/]+)?\.yaml$/.test(String(f ?? ''));

function writeJournal(root, entry) {
  mkdirSync(join(root, '.gate'), { recursive: true });
  const all = readJournal(root), last = all.findLast((e) => e.what === entry.what);
  if (last && Date.parse(entry.at) - Date.parse(last.at) < REPEAT_MS) return;
  if (all.length >= JOURNAL_MAX) writeFileSync(statePath(root, 'hiba-naplo.jsonl'), `${[...all.slice(-JOURNAL_MAX / 2), entry].map((e) => JSON.stringify(e)).join('\n')}\n`);
  else appendFileSync(statePath(root, 'hiba-naplo.jsonl'), `${JSON.stringify(entry)}\n`);
}

/** Az utolsó csapda-bejegyzés óta történt, még fel nem dolgozott hibák, a legfrissebb elöl. */
export function openErrors(root, traps, now) {
  const recorded = Math.max(0, ...traps.map((t) => Date.parse(t.at)).filter((t) => t <= now));
  const seen = new Set();
  return readJournal(root).filter((e) => { const at = Date.parse(e.at); return at > recorded && now - at < OPEN_HOURS * 3_600_000; }).reverse()
    .filter((e) => !seen.has(e.what) && seen.add(e.what));
}

const HOW = 'Új vagy megismételt hibánál ugyanebben a körben: index-sor a docs/agent-csapdak.md-be, részlet a docs/archiv/agent-csapdak-reszletek.md végére, sor a .hermes/projekt/TRAP.md végére, kártya a kanban/experience.d/ alá (a gépen: zaro-hurok.mjs trap add / experience add). Ismétlődésnél kapu vagy teszt is kell.';

export function respond(p, root, now = Date.now()) {
  const memoryDir = p.transcript_path ? join(dirname(String(p.transcript_path)), 'memory') : null;
  if (p.hook_event_name === 'SessionStart') {
    const traps = loadTraps(root), open = openErrors(root, traps, now).slice(0, OPEN_SHOWN);
    const latest = traps.filter((t) => t.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
    return [
      `[csapdák] ${traps.length} rögzített csapda van. Feladat indításakor, fájl szerkesztése előtt és hibánál a keresés magától lefut; feladat előtt a docs/agent-csapdak.md indexét is olvasd el.`, HOW,
      ...(open.length ? ['Még nincs csapdába írva (nézd át: valódi hiba volt-e):', ...open.map((e) => `- ${e.at.slice(0, 16)} ${e.what}`)] : []),
      ...(latest.length ? ['A legfrissebb csapdák:', ...latest.map((t) => `- ${clip(t.what, 110)} → ${clip(t.fix, 150)}`)] : []),
    ].join('\n');
  }
  if (p.hook_event_name === 'UserPromptSubmit') {
    const prompt = String(p.prompt ?? '');
    return forTask(loadTraps(root, memoryDir), tokens(prompt).length < 6 ? `${prompt}\n${currentWork(root)}` : prompt);
  }
  if (p.hook_event_name === 'PreToolUse') {
    const file = p.tool_input?.file_path;
    if (!file || isTrapFile(file)) return null;
    const hits = fileTraps(loadTraps(root), file);
    if (!hits.length || !firstTime(root, `${p.session_id ?? '-'}:${String(file).replace(/\\/g, '/')}`)) return null;
    return [`[csapdák] Ezzel a fájllal (${basename(String(file).replace(/\\/g, '/'))}) korábban ez a hiba történt, ne ismételd meg:`, ...list(hits)].join('\n');
  }
  if (p.hook_event_name === 'Stop') {
    if (p.stop_hook_active) return null;
    const open = openErrors(root, loadTraps(root), now).filter((e) => e.session && e.session === p.session_id).slice(0, OPEN_SHOWN);
    if (!open.length || !firstTime(root, `stop:${p.session_id}:${open[0].at}`)) return null;
    return ['[csapdák] Ebben a munkamenetben hiba történt, és még nincs csapdába írva. Mielőtt befejezed: ami valódi, új vagy ismétlődő hiba volt, azt rögzítsd; ami nem, arról egy mondatban írd le, miért nem.', ...open.map((e) => `- ${e.at.slice(0, 16)} ${e.what}`), HOW].join('\n');
  }
  const failure = failureOf(p);
  if (!failure) return null;
  const query = redact(`${failure.error.slice(0, QUERY_CHARS)}\n${failure.command.slice(0, 400)}`);
  writeJournal(root, { at: new Date(now).toISOString(), what: headline(failure.error), command: clip(redact(failure.command), 120), ...(p.session_id ? { session: String(p.session_id) } : {}) });
  const hits = search(loadTraps(root, memoryDir), query);
  return hits.length
    ? ['[csapdák] Hasonló, már rögzített hiba. Előbb ezt nézd meg, ne próbálkozz újra vakon:',
      ...list(hits), HOW].join('\n')
    : `[csapdák] Ehhez nincs rögzített csapda. ${HOW}`;
}

const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) {
  try {
    const task = process.argv.indexOf('--feladat'), p = task > 0 ? { hook_event_name: 'UserPromptSubmit', prompt: process.argv.slice(task + 1).join(' ') } : JSON.parse(readFileSync(0, 'utf8') || '{}');
    const root = process.env.CLAUDE_PROJECT_DIR && existsSync(process.env.CLAUDE_PROJECT_DIR) ? process.env.CLAUDE_PROJECT_DIR : join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const text = respond(p, root);
    if (task > 0) process.stdout.write(`${text ?? '[csapdák] Ehhez a feladathoz nincs illő csapda.'}\n`);
    else if (text && p.hook_event_name === 'Stop') process.stdout.write(JSON.stringify({ decision: 'block', reason: text }));
    else if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: p.hook_event_name, additionalContext: text } }));
  } catch (error) {
    process.stderr.write(`[csapdák] a keresés kimaradt: ${error instanceof Error ? error.name : 'hiba'}\n`);
  }
  process.exitCode = 0;
}
