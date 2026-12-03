#!/usr/bin/env node
// ESLint ratchet (docs/specs/2026-12-02-ci-local.md, owner 2026-12-02: "the local gate watches and fixes lint warnings"):
// every ESLint finding (warning or error) in source/ outside the CI-enforced `client/src server --max-warnings 0` scope is
// counted per file + rule against scripts/qa/eslint-baseline.json. A count may only go down; any new finding = FAIL.
//   node scripts/qa/eslint-ratchet.mjs check            -> exit 1 on any increase (prints the new findings)
//   node scripts/qa/eslint-ratchet.mjs update           -> rewrites the baseline, refuses if anything increased
//   node scripts/qa/eslint-ratchet.mjs report           -> totals per rule
//   node scripts/qa/eslint-ratchet.mjs fix <files...>   -> eslint --fix on the given source/ files (auto-fixable rules only)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = join(root, 'source');
export const BASELINE = join(root, 'scripts', 'qa', 'eslint-baseline.json');
export const IGNORES = ['dist/**', 'backups/**', '**/test-results/**', '**/playwright-report/**', 'node_modules/**'];

export function tally(results, base = source) {
  const counts = {};
  for (const f of results) {
    const file = relative(base, f.filePath).replace(/\\/g, '/');
    for (const m of f.messages) {
      const key = `${file}::${m.ruleId ?? (m.fatal ? 'parse-error' : 'eslint-meta')}`;
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  return counts;
}

export function compare(baseline, current) {
  const increased = [];
  const decreased = [];
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
    const b = baseline[key] || 0;
    const c = current[key] || 0;
    if (c > b) increased.push({ key, base: b, now: c });
    else if (c < b) decreased.push({ key, base: b, now: c });
  }
  const sum = (o) => Object.values(o).reduce((n, v) => n + v, 0);
  return { increased, decreased, baseTotal: sum(baseline), total: sum(current) };
}

export function byRule(counts) {
  const out = {};
  for (const [key, n] of Object.entries(counts)) {
    const rule = key.slice(key.lastIndexOf('::') + 2);
    out[rule] = (out[rule] || 0) + n;
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
}

function runEslint() {
  const args = ['node_modules/eslint/bin/eslint.js', '.', '-f', 'json', ...IGNORES.flatMap((p) => ['--ignore-pattern', p])];
  const r = spawnSync(process.execPath, args, { cwd: source, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (!r.stdout) throw new Error(`eslint produced no JSON (exit ${r.status}): ${String(r.stderr).slice(0, 400)}`);
  return tally(JSON.parse(r.stdout));
}

function readBaseline() {
  return JSON.parse(readFileSync(BASELINE, 'utf8')).counts;
}

function writeBaseline(counts) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, `${JSON.stringify({ note: 'ESLint ratchet baseline (scripts/qa/eslint-ratchet.mjs): counts may only go down.', byRule: byRule(sorted), counts: sorted }, null, 2)}\n`);
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'fix') {
    const files = rest.filter((f) => /\.(c|m)?(j|t)sx?$/.test(f) && f.replace(/\\/g, '/').startsWith('source/')).map((f) => f.replace(/\\/g, '/').slice('source/'.length));
    if (files.length) spawnSync(process.execPath, ['node_modules/eslint/bin/eslint.js', '--fix', '--no-warn-ignored', ...files], { cwd: source, stdio: 'inherit' });
    process.exit(0);
  }
  const current = runEslint();
  if (cmd === 'report') {
    console.log(JSON.stringify(byRule(current), null, 2));
  } else if (cmd === 'update' || cmd === 'check') {
    let baseline = {};
    try { baseline = readBaseline(); } catch { if (cmd === 'check') { console.error('no baseline: run `update` first'); process.exit(1); } }
    const c = compare(baseline, current);
    for (const i of c.increased) console.log(`NEW  ${i.key}: ${i.base} -> ${i.now}`);
    console.log(`eslint ratchet: ${c.baseTotal} -> ${c.total} finding(s); +${c.increased.length} key(s) increased, -${c.decreased.length} decreased`);
    if (c.increased.length && cmd === 'check') process.exit(1);
    if (cmd === 'update') {
      if (c.increased.length && Object.keys(baseline).length && !rest.includes('--allow-increase')) {
        console.error('refusing to raise the baseline (fix the new findings instead)');
        process.exit(1);
      }
      writeBaseline(current);
      console.log(`baseline written: ${BASELINE}`);
    } else if (c.decreased.length) {
      console.log('findings went down: lower the baseline with `node scripts/qa/eslint-ratchet.mjs update` in this PR');
    }
  } else {
    console.error('usage: eslint-ratchet.mjs check|update|report|fix <files...>');
    process.exit(2);
  }
}
