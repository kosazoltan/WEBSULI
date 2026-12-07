#!/usr/bin/env node
// S9 source-regex test guard (docs/specs/2026-12-07-forras-regex-tesztek.md; LANC-ELAKADAS-GYOKEROK K20 (g)): a unit test that
// reads CODE (a .ts/.tsx/.mjs/.js/.css/.sh/.yml/.html file, or a client/ server/ shared/ src/ path) with readFileSync and
// matches a regex on its TEXT checks the wording, not the behaviour — a behaviour-preserving rewrite breaks it (measured:
// e2e-mode.test.ts on the pgtakaritas chain, 12-06, 24 min). Such a test is allowed only
//   (a) with a written reason in the file: `forras-regex-indok: <at least 20 characters>`, or
//   (b) on the shrink-only baseline (scripts/qa/forras-regex-alapvonal.json, the state of 2026-12-07): a baseline entry that is
//       no longer flagged (rewritten / reasoned) or deleted is itself a violation — remove it from the baseline.
//   node scripts/qa/forras-regex-or.mjs [--json]          exit 0 ok, 1 violation
//   node scripts/qa/forras-regex-or.mjs --alapvonal-szukit  rewrites the baseline WITHOUT the stale entries (never adds)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BASELINE_FILE = join(ROOT, 'scripts', 'qa', 'forras-regex-alapvonal.json');
/** The 2026-12-07 baseline size (218 files): the baseline may only shrink — raising this number needs a reviewed reason. */
export const BASELINE_MAX = 218;
const SCAN_DIRS = [['source/tests', /\.test\.tsx?$/], ['source/scripts', /\.test\.ts$/], ['scripts', /\.test\.mjs$/]];

const READ = /\breadFileSync\s*\(|\breadFile\s*\(/;
const REGEX_ASSERT = /\bassert\.(?:match|doesNotMatch)\s*\(|\.toMatch\s*\(/;
const LITERAL = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;
const CODE_EXT = /\.(?:tsx?|mts|cts|mjs|cjs|jsx?|css|sh|ya?ml|html)$/i;
const CODE_DIR = /(?:^|[/\\])(?:client|server|shared|src)[/\\]/;
const NOT_CODE = /\.(?:json|md|txt|csv|svg|png)$/i;
const INDOK = /^[ \t]*(?:\/\/|\/?\*+|#)[ \t]*forras-regex-indok:[ \t]*([^\n\r]*)/m;

/** Does a string literal name a code file (path or bare file name)? */
export function isCodePath(lit) {
  const s = String(lit).trim();
  if (!s || NOT_CODE.test(s)) return false;
  return CODE_EXT.test(s) || CODE_DIR.test(s);
}

/** One test file's text → { sourceRegex, indok } (indok = the written reason, ≥ 20 characters, else null). */
export function classify(text) {
  const t = String(text);
  const literals = [...t.matchAll(LITERAL)].map((m) => m[2]);
  const sourceRegex = READ.test(t) && REGEX_ASSERT.test(t) && literals.some(isCodePath);
  const m = t.match(INDOK);
  const reason = m ? m[1].replace(/\s*(?:\*\/|-->)\s*$/, '').trim() : '';
  return { sourceRegex, indok: reason.length >= 20 ? reason : null };
}

function walk(dir, re, out) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, re, out);
    else if (re.test(e.name)) out.push(p);
  }
}

/** Test files under the scanned roots, repo-relative with `/`. `source/scripts` is not part of the `scripts` walk. */
export function listTestFiles(root = ROOT) {
  const out = [];
  for (const [d, re] of SCAN_DIRS) walk(join(root, d), re, out);
  return [...new Set(out.map((p) => relative(root, p).replace(/\\/g, '/')))].sort();
}

export function readBaseline(file = BASELINE_FILE) {
  try { return JSON.parse(readFileSync(file, 'utf8')).fajlok ?? []; } catch { return []; }
}

/** → { ok, violations: [{file}], allowed: [{file, why}], stale: [file], grown }. */
export function scan({ root = ROOT, baseline = readBaseline(join(root, 'scripts', 'qa', 'forras-regex-alapvonal.json')), files = listTestFiles(root), max = BASELINE_MAX } = {}) {
  const base = new Set(baseline);
  const violations = [];
  const allowed = [];
  const flagged = new Set();
  for (const f of files) {
    let text = '';
    try { text = readFileSync(join(root, f), 'utf8'); } catch { continue; }
    const c = classify(text);
    if (!c.sourceRegex) continue;
    if (c.indok) { allowed.push({ file: f, why: `indok: ${c.indok}` }); continue; }
    flagged.add(f);
    if (base.has(f)) allowed.push({ file: f, why: 'alapvonal' });
    else violations.push({ file: f });
  }
  const stale = [...base].filter((f) => !flagged.has(f)).sort();
  const grown = baseline.length > max;
  return { ok: violations.length === 0 && stale.length === 0 && !grown, violations, allowed, stale, grown };
}

function main(argv) {
  const r = scan();
  if (argv.includes('--alapvonal-szukit')) {
    const keep = readBaseline().filter((f) => !r.stale.includes(f));
    const cur = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
    writeFileSync(BASELINE_FILE, `${JSON.stringify({ ...cur, fajlok: keep }, null, 2)}\n`);
    console.log(`forras-regex-or: alapvonal ${cur.fajlok.length} → ${keep.length}`);
    return 0;
  }
  if (argv.includes('--json')) { console.log(JSON.stringify(r, null, 2)); return r.ok ? 0 : 1; }
  for (const v of r.violations) console.log(`FORRAS-REGEX: ${v.file} — kódszöveget regexszel ellenőriz; írd át viselkedés-tesztre, vagy írj \`forras-regex-indok: <≥ 20 karakter>\` kommentet`);
  for (const s of r.stale) console.log(`FORRAS-REGEX-ALAPVONAL: ${s} — már nem jelzett / nem létezik: vedd ki az alapvonalból (node scripts/qa/forras-regex-or.mjs --alapvonal-szukit)`);
  if (r.grown) console.log(`FORRAS-REGEX-ALAPVONAL: ${readBaseline().length} sor > ${BASELINE_MAX} — az alapvonal csak csökkenhet`);
  const base = r.allowed.filter((a) => a.why === 'alapvonal').length;
  console.log(`forras-regex-or: ${r.ok ? 'PASS' : 'FAIL'} — ${r.violations.length} új, ${r.stale.length} elavult alapvonal-sor; engedett: ${base} alapvonal + ${r.allowed.length - base} indokolt`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) process.exit(main(process.argv.slice(2)));
