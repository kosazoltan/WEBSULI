#!/usr/bin/env node
// E2E-PR-ERINTETT-SPECEK (docs/specs/2026-12-04-e2e-pr-erintett-specek.md; owner decision 2026-12-04 12:50, S8): which E2E
// specs a PR has to run. Deterministic, no LLM. Order of the decision (selectSpecs):
//   empty diff → 'teljes' (fail-closed) · docs-only (ci-docs-only.mjs paths) → 'nincs' (0 E2E) · any global file
//   (scripts/qa/e2e-terkep.json `globalis`) → 'teljes' · otherwise 'erintett' = smoke ∪ changed specs ∪ import graph
//   (--only-changed-like, over the test files' static imports) ∪ map rules ∪ name / text matches.
// An app file nothing maps to is listed in `uncovered` (smoke still runs; the nightly full run catches the rest).
//   node scripts/qa/e2e-erintett.mjs [--base origin/main] [--head HEAD] [--json] [--out <file>] [--becsles <e2e-results.json>]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDocsPath } from './ci-docs-only.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TERKEP = join(root, 'scripts', 'qa', 'e2e-terkep.json');
const TESTS = 'source/tests/';
export const PART_TARGET_SEC = 20 * 60; // one Playwright part stays well under the 30 min hard limit (S6.6)

export function loadTerkep(file = TERKEP) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Path glob → RegExp: `**` crosses `/`, `*` and `?` do not, `{a,b}` alternation. */
export function globRe(glob) {
  let re = '';
  let depth = 0;
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*' && glob[i + 1] === '*') {
      i += 1;
      if (glob[i + 1] === '/') { re += '(?:.*/)?'; i += 1; } else re += '.*';
      continue;
    }
    if (ch === '*') { re += '[^/]*'; continue; }
    if (ch === '?') { re += '[^/]'; continue; }
    if (ch === '{') { re += '(?:'; depth += 1; continue; }
    if (ch === '}' && depth) { re += ')'; depth -= 1; continue; }
    if (ch === ',' && depth) { re += '|'; continue; }
    re += /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
  }
  return new RegExp(`^${re}$`);
}

const cache = new Map();
const rx = (g) => { if (!cache.has(g)) cache.set(g, globRe(g)); return cache.get(g); };

// Names too common to identify a feature (they would pull in most of the suite).
const GENERIC = new Set(['index', 'utils', 'util', 'types', 'type', 'lib', 'hooks', 'hook', 'components', 'component', 'pages', 'page',
  'client', 'server', 'shared', 'data', 'routes', 'route', 'helpers', 'helper', 'constants', 'config', 'common', 'games', 'game',
  'game-engine', 'style', 'styles', 'main', 'test', 'tests', 'mobile', 'play', 'scenes', 'scene', 'perf', 'lesson', 'lessons',
  'scripts', 'memory', 'cache', 'email', 'middleware', 'improve', 'curriculum', 'catalog', 'rewards', 'storage', 'schema', 'store',
  'core', 'state', 'engine', 'render', 'input', 'audio', 'sound', 'assets', 'models', 'model']);

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').replace(/[_.\s]+/g, '-').toLowerCase();
const flat = (s) => s.replace(/-/g, '');

/** Does `key` name a whole run of the spec's kebab tokens (`block-craft` ~ `blockcraft-play`, not `core` ~ `game-score`)? */
export function nameHasKey(specName, key) {
  const t = specName.split('-');
  const k = flat(key);
  for (let i = 0; i < t.length; i += 1) {
    let acc = '';
    for (let j = i; j < t.length && acc.length < k.length; j += 1) { acc += t[j]; if (acc === k) return true; }
  }
  return false;
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Name keys of an app file (source/client/src | server | shared), or null for any other path. */
export function nameKeys(file) {
  const m = /^source\/(client\/src|server|shared)\/(.+)$/.exec(file);
  if (!m) return null;
  const parts = m[2].split('/');
  const base = parts.pop().replace(/\.(tsx?|jsx?|mts|mjs|css)$/, '');
  const dirs = parts.map(kebab).filter((k) => k.length >= 4 && !GENERIC.has(k));
  const b = kebab(base);
  return { dirs, baseKey: b.length >= 4 && !GENERIC.has(b) ? b : null, pascal: /^[A-Z][A-Za-z0-9]{5,}$/.test(base) ? base : null };
}

/** Matches of one app file against the spec names / texts → [[spec, why]]. */
function nameMatches(file, specs, readSpec) {
  const k = nameKeys(file);
  if (!k) return [];
  const out = [];
  const fileKeys = [...k.dirs, ...(k.baseKey ? [k.baseKey] : [])];
  for (const s of specs) {
    const name = s.replace(/\.spec\.ts$/, '').split('/').pop();
    const byName = fileKeys.find((key) => nameHasKey(name, key));
    if (byName) { out.push([s, `nev: ${byName}`]); continue; }
    const text = readSpec(s) || '';
    const textKey = k.baseKey && (k.baseKey.includes('-') ? k.baseKey.length >= 6 : k.baseKey.length >= 8) ? k.baseKey : null;
    if (textKey && new RegExp(`(^|[^a-z0-9-])${escapeRe(textKey)}($|[^a-z0-9-])`).test(text)) { out.push([s, `szoveg: ${textKey}`]); continue; }
    if (k.pascal && new RegExp(`\\b${k.pascal}\\b`).test(text)) out.push([s, `szoveg: ${k.pascal}`]);
  }
  return out;
}

/** Static import specifiers of a TS/JS text. */
export function parseImports(text) {
  const out = new Set();
  for (const re of [/\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, /\bimport\s+['"]([^'"]+)['"]/g, /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const m of String(text).matchAll(re)) out.add(m[1]);
  }
  return [...out];
}

/** A specifier imported from `from` → repo path in `files` (relative, `@shared/`, `@/`), or null (package / unknown). */
export function resolveImport(from, spec, files) {
  let base;
  if (spec.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(from), spec));
  else if (spec.startsWith('@shared/')) base = `source/shared/${spec.slice(8)}`;
  else if (spec.startsWith('@/')) base = `source/client/src/${spec.slice(2)}`;
  else return null;
  const stem = base.replace(/\.(m?js|jsx)$/, '');
  for (const c of [base, `${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${stem}.js`, `${stem}.mjs`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (files.has(c)) return c;
  }
  return null;
}

/**
 * The decision. `files`: changed repo paths; `specs`: spec paths relative to source/tests; `readSpec(spec)`: its text;
 * `importsOf(repoPath)`: resolved repo paths it imports; `terkep`: scripts/qa/e2e-terkep.json.
 * @returns {{ scope: 'nincs'|'teljes'|'erintett', reason: string, specs: string[], smoke: object[], why: object, uncovered: string[] }}
 */
export function selectSpecs({ files, specs, readSpec = () => '', importsOf = () => [], terkep }) {
  const list = [...new Set(files.map((f) => String(f).trim().replace(/\\/g, '/')).filter(Boolean))];
  const none = (scope, reason) => ({ scope, reason, specs: [], smoke: [], why: {}, uncovered: [] });
  if (!list.length) return none('teljes', 'üres változáslista → teljes készlet (fail-closed)');
  if (list.every(isDocsPath)) return none('nincs', `csak dokumentum (${list.length} fájl) → 0 E2E`);
  for (const f of list) {
    const g = (terkep.globalis || []).find((p) => rx(p).test(f));
    if (g) return none('teljes', `globális fájl: ${f} (${g}) → teljes készlet`);
  }
  const why = {};
  const add = (s, w) => { (why[s] ||= []); if (!why[s].includes(w)) why[s].push(w); };
  const changed = new Set(list);
  const covered = new Set();
  for (const s of specs) {
    const start = TESTS + s;
    if (changed.has(start)) { add(s, 'kozvetlen'); covered.add(start); }
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      for (const y of importsOf(queue.shift()) || []) {
        if (seen.has(y)) continue;
        seen.add(y);
        queue.push(y);
        if (changed.has(y)) { add(s, `import: ${y}`); covered.add(y); }
      }
    }
  }
  const uncovered = [];
  for (const f of list) {
    if (isDocsPath(f)) continue;
    let hit = covered.has(f);
    for (const r of terkep.szabalyok || []) {
      if (!rx(r.minta).test(f)) continue;
      for (const s of specs) if (r.specek.some((g) => rx(g).test(s))) { add(s, `terkep: ${r.minta}`); hit = true; }
    }
    for (const [s, w] of nameMatches(f, specs, readSpec)) { add(s, w); hit = true; }
    if (!hit && nameKeys(f)) uncovered.push(f);
  }
  const chosen = Object.keys(why).sort();
  const smoke = (terkep.smoke || []).map((s) => ({ ...s }));
  return { scope: 'erintett', reason: `${chosen.length} érintett spec + ${smoke.length} smoke${uncovered.length ? `; lefedetlen: ${uncovered.length}` : ''}`, specs: chosen, smoke, why, uncovered };
}

/** (loadedSpecFile, testTitle) → run it? `loadedSpecFile` is relative to source/tests (the Playwright top suite file). */
export function testFilter(sel) {
  if (sel.scope === 'teljes') return () => true;
  if (sel.scope === 'nincs') return () => false;
  const set = new Set(sel.specs || []);
  const smoke = (sel.smoke || []).map((s) => ({ fajl: s.fajl, re: s.cim ? new RegExp(s.cim) : null }));
  return (file, title) => {
    const f = String(file).replace(/\\/g, '/').replace(/^tests\//, '');
    return set.has(f) || smoke.some((s) => s.fajl === f && (!s.re || s.re.test(String(title))));
  };
}

/** Parts for an estimated serial-equivalent duration: ceil(sec / 20 min), 1 … max. */
export function erintettParts(sec, max) {
  return Math.max(1, Math.min(max, Math.ceil((Number(sec) || 0) / PART_TARGET_SEC)));
}

/**
 * Wall-clock estimate of a selection. `tests`: [{ file (loaded spec), title, sec }]; normal group in parallel
 * (`normalWorkers`), heavy group serially (1 worker), `startupSec` per Playwright part (build + DB + seed).
 */
export function estimate(tests, { keep, heavyRe, normalWorkers = 4, heavyMaxParts = 5, startupSec = 60 }) {
  let n = 0; let normal = 0; let heavy = 0; let nn = 0; let nh = 0;
  for (const t of tests) {
    if (!keep(t.file, t.title)) continue;
    n += 1;
    if (heavyRe.test(t.file)) { heavy += t.sec; nh += 1; } else { normal += t.sec; nn += 1; }
  }
  const parts = (nn ? 1 : 0) + (nh ? erintettParts(heavy, heavyMaxParts) : 0);
  return { tests: n, normalSec: Math.round(normal), heavySec: Math.round(heavy), wallSec: Math.round(normal / normalWorkers + heavy + parts * startupSec) };
}

/** [{ file, title, sec }] from a Playwright JSON report (file = the loaded spec = top suite). */
export function testsFromReport(report) {
  const out = [];
  const walk = (suite, file) => {
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) out.push({ file, title: spec.title, sec: (t.results || []).reduce((a, r) => a + (r.duration || 0), 0) / 1000 });
    }
    for (const s of suite.suites || []) walk(s, file);
  };
  for (const s of report.suites || []) walk(s, String(s.file || s.title).replace(/\\/g, '/'));
  return out;
}

// ---- repository access (worktree for HEAD, git objects for any other ref) ----

function git(args, opts = {}) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
}

const CODE_RE = /\.(tsx?|mts|m?js|jsx)$/;

function walkFs(dir, out) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const rel = `${dir}/${name}`;
    const st = statSync(join(root, rel));
    if (st.isDirectory()) walkFs(rel, out);
    else if (CODE_RE.test(name)) out.push(rel);
  }
  return out;
}

/** {files:Set, read(path)} of the source/ code files at `head` ('WORKTREE' = the checkout as it is). */
export function repoView(head) {
  if (head === 'WORKTREE') {
    const files = new Set(['source/tests', 'source/shared', 'source/client/src', 'source/server'].filter((d) => existsSync(join(root, d))).flatMap((d) => walkFs(d, [])));
    return { files, read: (p) => (files.has(p) ? readFileSync(join(root, p), 'utf8') : '') };
  }
  const paths = git(['ls-tree', '-r', '--name-only', head, '--', 'source/tests', 'source/shared', 'source/client/src', 'source/server']).split(/\r?\n/).filter((p) => CODE_RE.test(p));
  const files = new Set(paths);
  const buf = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: paths.map((p) => `${head}:${p}`).join('\n') + '\n', maxBuffer: 512 * 1024 * 1024 });
  const text = new Map();
  let pos = 0;
  for (const p of paths) {
    const nl = buf.indexOf(10, pos);
    const header = buf.subarray(pos, nl).toString('utf8');
    pos = nl + 1;
    const m = /^\S+ blob (\d+)$/.exec(header);
    if (!m) continue;
    const size = Number(m[1]);
    text.set(p, buf.subarray(pos, pos + size).toString('utf8'));
    pos += size + 1;
  }
  return { files, read: (p) => text.get(p) ?? '' };
}

/** Selection for `base...head` from git (the gate's entry point). head 'HEAD' reads the worktree. */
export function selectFromGit({ base = 'origin/main', head = 'HEAD', terkep = loadTerkep() } = {}) {
  const changed = git(['diff', '--name-only', `${base}...${head}`]).split(/\r?\n/).filter(Boolean);
  const view = repoView(head === 'HEAD' ? 'WORKTREE' : head);
  const specs = [...view.files].filter((p) => p.startsWith(TESTS) && p.endsWith('.spec.ts')).map((p) => p.slice(TESTS.length)).sort();
  const importCache = new Map();
  const importsOf = (p) => {
    if (!importCache.has(p)) importCache.set(p, parseImports(view.read(p)).map((s) => resolveImport(p, s, view.files)).filter(Boolean));
    return importCache.get(p);
  };
  const sel = selectSpecs({ files: changed, specs, readSpec: (s) => view.read(TESTS + s), importsOf, terkep });
  return { ...sel, base, head, changed: changed.length };
}

function arg(argv, name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const sel = selectFromGit({ base: arg(argv, '--base', 'origin/main'), head: arg(argv, '--head', 'HEAD') });
  const out = arg(argv, '--out');
  if (out) writeFileSync(out, `${JSON.stringify(sel, null, 2)}\n`);
  let est = null;
  const becsles = arg(argv, '--becsles');
  if (becsles) {
    const cfg = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'e2e-local-configs.json'), 'utf8'));
    const tests = testsFromReport(JSON.parse(readFileSync(becsles, 'utf8')));
    est = estimate(tests, { keep: testFilter(sel), heavyRe: new RegExp(cfg.heavy.pattern), normalWorkers: cfg.normal.workers, heavyMaxParts: cfg.heavy.parts });
  }
  if (argv.includes('--json')) { log(JSON.stringify(est ? { ...sel, becsles: est } : sel, null, 2)); return 0; }
  log(`e2e-erintett: scope=${sel.scope} (${sel.changed} változott fájl, ${sel.base}...${sel.head}) — ${sel.reason}`);
  for (const s of sel.specs) log(`  ${s}: ${sel.why[s].slice(0, 3).join('; ')}`);
  if (sel.smoke.length) log(`  smoke: ${sel.smoke.map((s) => (s.cim ? `${s.fajl} [${s.cim}]` : s.fajl)).join(', ')}`);
  for (const u of sel.uncovered) log(`  LEFEDETLEN (csak smoke; bővítsd a scripts/qa/e2e-terkep.json-t): ${u}`);
  if (est) log(`  becslés: ${est.tests} teszt, normal ${est.normalSec} s + heavy ${est.heavySec} s tesztidő → falióra ~${Math.round(est.wallSec / 60)} perc`);
  return 0;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  try { process.exitCode = main(); } catch (e) { console.error(`e2e-erintett: ${e.message}`); process.exitCode = 2; }
}
