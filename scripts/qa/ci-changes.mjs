#!/usr/bin/env node
// CI change classifier (docs/specs/2026-12-02-ci-docs-only.md).
//   node scripts/qa/ci-changes.mjs --event <name> [--base <sha> --head <sha>] [--out <file>]
//     -> appends `code=true|false` to --out (default: $GITHUB_OUTPUT, else stdout). Fails open: anything unclear -> true.
//   node scripts/qa/ci-changes.mjs guard-tests
//     -> one path per line (relative to source/): unit tests that read docs-only folders (run on docs-only PRs).
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Documentation / metadata folders of this repo. Everything else (source/, scripts/, shared/, .github/, .claude/,
// .agents/, package*.json, render.yaml, ...) is code — including markdown nested inside code folders.
export const DOCS_ONLY_DIRS = ['docs', 'memory', 'kanban', 'vault', '.hermes'];

export function isDocsOnlyPath(path) {
  const p = String(path).replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p) return false;
  if (DOCS_ONLY_DIRS.some((d) => p.startsWith(`${d}/`))) return true;
  return !p.includes('/') && /\.md$/i.test(p);
}

export function classify(files) {
  const list = files.filter(Boolean);
  const codeFiles = list.filter((f) => !isDocsOnlyPath(f));
  // An empty diff is suspicious (shallow clone, wrong SHAs): run everything.
  return { code: list.length === 0 || codeFiles.length > 0, codeFiles, total: list.length };
}

const GUARD_RE = new RegExp(`(?:['"\`/])(?:${DOCS_ONLY_DIRS.map((d) => d.replace('.', '\\.')).join('|')})(?:['"\`/])|AGENTS\\.md|\\.hermes\\.md|README\\.md`);

export function guardTests(sourceDir = join(root, 'source')) {
  const dir = join(sourceDir, 'tests');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts'))
    .filter((f) => GUARD_RE.test(readFileSync(join(dir, f), 'utf8')))
    .sort()
    .map((f) => `tests/${f}`);
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function decide(argv) {
  const event = arg(argv, '--event');
  const base = arg(argv, '--base');
  const head = arg(argv, '--head');
  if (event !== 'pull_request') return { code: true, why: `event=${event || '?'} -> full run` };
  if (!base || !head) return { code: true, why: 'missing base/head sha -> full run' };
  let files;
  try {
    files = execFileSync('git', ['diff', '--name-only', `${base}...${head}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      .split(/\r?\n/);
  } catch {
    return { code: true, why: 'git diff failed -> full run' };
  }
  const r = classify(files);
  return { code: r.code, why: r.code ? `${r.codeFiles.length || 'no'} code file(s) of ${r.total}: ${r.codeFiles.slice(0, 5).join(', ')}` : `docs-only (${r.total} file(s))` };
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'guard-tests') {
    const list = guardTests();
    if (list.length === 0) {
      console.error('no docs guard tests found');
      process.exit(1);
    }
    console.log(list.join('\n'));
  } else {
    let r;
    try {
      r = decide(argv);
    } catch (e) {
      r = { code: true, why: `classifier error (${e?.message}) -> full run` };
    }
    const line = `code=${r.code}\n`;
    const out = arg(argv, '--out') || process.env.GITHUB_OUTPUT;
    if (out) appendFileSync(out, line);
    else process.stdout.write(line);
    console.error(`ci-changes: ${r.why}`);
  }
}
