#!/usr/bin/env node
// GH-COST-GUARD G1 (docs/specs/2026-12-02-gh-g1g2-kapuk.md).
//   node scripts/qa/gate-commit.mjs --staged            -> pre-commit on the staged changes (G1.2-G1.7, G1.9)
//   node scripts/qa/gate-commit.mjs --range <a>..<b>    -> the same checks on a commit range (G2.1, full tree of the PR)
//   node scripts/qa/gate-commit.mjs msg <file>          -> commit-msg hook (G1.8)
//   --no-tsc / --no-lint: skip the slow parts (G2 runs them as separate jobs)
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CODE = /\.(c|m)?(j|t)sx?$/;
const SELF = /^scripts\/qa\/gate-commit(\.test)?\.mjs$/;
export const MAX_BYTES = 5 * 1024 * 1024;

const RULES = [
  ['only', /\b(test|describe|it)\.only\s*\(/],
  ['focused', /(^|[^\w.$])f(it|describe)\s*\(/],
  ['skip', /(\.skip\s*\(|(^|[^\w.$])xit\s*\()/],
  ['debugger', /^\s*debugger\s*;?\s*$/],
  ['ts-ignore', /@ts-ignore(?!\s*(--|:|—|-)?\s*\S)/],
  ['eslint-disable', /eslint-disable(-next-line|-line)?(?![^*]*\s--\s*\S)/],
];

/** Added lines of a unified diff that hit a G1.5 rule (code files only). */
export function forbiddenInDiff(diffText) {
  const hits = [];
  let file = null;
  let line = 0;
  for (const raw of diffText.split(/\r?\n/)) {
    if (raw.startsWith('+++ ')) { file = raw.replace(/^\+\+\+ (b\/)?/, ''); continue; }
    const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) { line = Number(h[1]) - 1; continue; }
    if (!file || !CODE.test(file) || SELF.test(file)) continue;
    if (raw.startsWith('+') && !raw.startsWith('+++')) {
      line += 1;
      const text = raw.slice(1);
      for (const [rule, re] of RULES) if (re.test(text)) hits.push({ file, line, rule, text: text.trim().slice(0, 120) });
    } else if (!raw.startsWith('-')) line += 1;
  }
  return hits;
}

export function oversized(files, limit = MAX_BYTES) {
  return files.filter((f) => f.size > limit);
}

export function lockfileProblems(changed, exists = (p) => existsSync(join(root, p))) {
  const out = [];
  for (const dir of ['', 'source/']) {
    if (changed.includes(`${dir}package.json`) && exists(`${dir}package-lock.json`) && !changed.includes(`${dir}package-lock.json`)) {
      out.push(`${dir}package.json changed without ${dir}package-lock.json`);
    }
  }
  return out;
}

export function commitMsgProblem(msg) {
  const first = String(msg).split(/\r?\n/)[0];
  if (/^(Merge|Revert|fixup!|squash!) /.test(first)) return null;
  if (/^(feat|fix|refactor|test|docs|ci|chore)(\([^)]+\))?!?: \S/.test(first)) return null;
  return `commit message must start with feat|fix|refactor|test|docs|ci|chore[(scope)]: … (got: "${first.slice(0, 80)}")`;
}

export function lintStagedPlan(files) {
  const strict = [];
  const ratchet = [];
  for (const f of files) {
    if (!f.startsWith('source/') || !CODE.test(f)) continue;
    const rel = f.slice('source/'.length);
    if (rel.startsWith('client/src/') || rel.startsWith('server/')) strict.push(rel); else ratchet.push(rel);
  }
  return { strict, ratchet };
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });
  return r.status ?? 1;
}

function lint(plan) {
  const src = join(root, 'source');
  const eslint = 'node_modules/eslint/bin/eslint.js';
  let ok = true;
  if (plan.strict.length && run(process.execPath, [eslint, '--max-warnings', '0', '--no-warn-ignored', ...plan.strict], { cwd: src }) !== 0) ok = false;
  if (plan.ratchet.length) {
    const r = spawnSync(process.execPath, [eslint, '-f', 'json', '--no-warn-ignored', ...plan.ratchet], { cwd: src, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const results = JSON.parse(r.stdout || '[]');
    const base = JSON.parse(readFileSync(join(root, 'scripts', 'qa', 'eslint-baseline.json'), 'utf8')).counts;
    for (const f of results) {
      const rel = f.filePath.replace(/\\/g, '/').split('/source/').pop();
      const now = {};
      for (const m of f.messages) { const k = `${rel}::${m.ruleId ?? (m.fatal ? 'parse-error' : 'eslint-meta')}`; now[k] = (now[k] || 0) + 1; }
      for (const [k, n] of Object.entries(now)) if (n > (base[k] || 0)) { ok = false; console.log(`G1.2 NEW lint finding ${k}: ${base[k] || 0} -> ${n}`); }
    }
  }
  return ok;
}

function main(argv) {
  if (argv[0] === 'msg') {
    const p = commitMsgProblem(readFileSync(argv[1], 'utf8'));
    if (p) { console.error(`G1.8 BLOCK: ${p}`); return 1; }
    return 0;
  }
  const staged = argv.includes('--staged');
  const range = argv[argv.indexOf('--range') + 1];
  if (!staged && !argv.includes('--range')) { console.error('usage: gate-commit.mjs --staged | --range <a>..<b> | msg <file>'); return 2; }
  const diffArgs = staged ? ['--cached'] : [range];
  const changed = git(['diff', '--name-only', '--diff-filter=ACMR', ...diffArgs]).split(/\r?\n/).filter(Boolean);
  const problems = [];
  for (const h of forbiddenInDiff(git(['diff', '-U0', '--diff-filter=ACMR', ...diffArgs]))) problems.push(`G1.5 ${h.rule} ${h.file}:${h.line}: ${h.text}`);
  const sizes = changed.filter((f) => existsSync(join(root, f))).map((f) => ({ path: f, size: statSync(join(root, f)).size }));
  for (const f of oversized(sizes)) problems.push(`G1.6 ${f.path} is ${(f.size / 1048576).toFixed(1)} MB (> 5 MB, use LFS)`);
  for (const p of lockfileProblems(changed)) problems.push(`G1.7 ${p}`);
  if (staged) {
    if (run('gitleaks', ['git', '--staged', '--redact', '--no-banner']) !== 0) problems.push('G1.4 gitleaks found a secret in the staged changes');
  }
  if (changed.some((f) => f.startsWith('.github/workflows/'))) {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    if (pkg.scripts?.['gate:workflows']) {
      if (run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'gate:workflows'], { shell: process.platform === 'win32' }) !== 0) problems.push('G1.9 gate:workflows failed');
    } else console.log('G1.9 NOTE: workflow changed but `npm run gate:workflows` does not exist yet (R6 audit) — not checked');
  }
  if (!argv.includes('--no-lint') && !lint(lintStagedPlan(changed))) problems.push('G1.2 lint on the changed files failed');
  if (!argv.includes('--no-tsc') && changed.some((f) => f.startsWith('source/') || f.startsWith('shared/'))) {
    if (run(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: join(root, 'source') }) !== 0) problems.push('G1.3 tsc --noEmit failed');
  }
  for (const p of problems) console.error(`BLOCK ${p}`);
  console.log(`gate-commit (${staged ? 'staged' : range}): ${changed.length} file(s), ${problems.length} problem(s)`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) process.exitCode = main(process.argv.slice(2));
