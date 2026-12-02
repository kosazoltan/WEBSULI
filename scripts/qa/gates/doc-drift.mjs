#!/usr/bin/env node
// Doc-drift ellenőrző (FELADAT#270, docs/specs/2026-12-02-doc-drift-ellenor.md), 1. szelet: az élő dokumentumok (docs/**/*.md a
// történeti mappák nélkül) relatív Markdown-hivatkozásai létező, követett fájlra / könyvtárra mutatnak — különben HIBA (exit 1).
// `--paths`: a backtickelt repó-útvonalak közül a nem követett és nem gitignore-olt tételek listája (csak jelentés, nem bukás).
//
// Használat: node scripts/qa/gates/doc-drift.mjs [--paths]

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { GATES_DIR, isMain } from './lib.mjs';

/** Történeti mappák: a régi állapotot rögzítik, a hivatkozásuk nem „drift”. */
export const HISTORICAL = ['docs/specs/', 'docs/archiv/', 'docs/archive/', 'docs/handoffs/'];
const PATH_PREFIXES = ['source/', 'scripts/', 'docs/', 'shared/', 'memory/', 'kanban/', '.hermes/', '.claude/', '.agents/', '.github/'];

function gitLines(root, args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
}

function trackedSets(root) {
  const files = new Set(gitLines(root, ['ls-files']));
  const dirs = new Set();
  for (const f of files) { const p = f.split('/'); for (let i = 1; i < p.length; i++) dirs.add(p.slice(0, i).join('/')); }
  return { files, dirs };
}

export function livingDocs(root) {
  return gitLines(root, ['ls-files', 'docs']).filter((f) => f.endsWith('.md') && !HISTORICAL.some((h) => f.startsWith(h))).sort();
}

const LINK = /\]\(([^)\s]+?)(?:\s+"[^"]*")?\)/g;

/** Törött relatív hivatkozások: `{ file, line, target }` (a cél a fájlhoz képest feloldva nem követett fájl / könyvtár). */
export function brokenLinks(root) {
  const { files, dirs } = trackedSets(root);
  const out = [];
  for (const file of livingDocs(root)) {
    const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
    lines.forEach((text, i) => {
      for (const m of text.matchAll(LINK)) {
        const raw = m[1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('#') || raw.startsWith('/')) continue;
        const target = decodeURI(raw.split('#')[0]);
        if (!target) continue;
        const p = posix.normalize(posix.join(posix.dirname(file), target)).replace(/\/$/, '');
        if (!files.has(p) && !dirs.has(p)) out.push({ file, line: i + 1, target: raw });
      }
    });
  }
  return out;
}

/** A backtickelt repó-útvonalak közül a nem követett és nem gitignore-olt tételek (csak jelentés). */
export function untrackedPaths(root) {
  const { files, dirs } = trackedSets(root);
  const out = [];
  const rx = new RegExp('`((?:' + PATH_PREFIXES.map((p) => p.replace('.', '\\.')).join('|') + ')[A-Za-z0-9_./-]+?)(?::\\d+(?:-\\d+)?)?`', 'g');
  for (const file of livingDocs(root)) {
    const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
    lines.forEach((text, i) => {
      for (const m of text.matchAll(rx)) {
        const path = m[1].replace(/[.]+$/, '').replace(/\/$/, '');
        // A dokumentumok gyakran a `source/`-hoz relatív utat írnak (`shared/lesson-schema.ts` = `source/shared/…`).
        if ([path, `source/${path}`].some((p) => files.has(p) || dirs.has(p))) continue;
        const ignored = spawnSync('git', ['-C', root, 'check-ignore', '-q', path]).status === 0;
        if (!ignored) out.push({ file, line: i + 1, path });
      }
    });
  }
  return out;
}

function main() {
  const root = resolve(GATES_DIR, '..', '..', '..');
  const broken = brokenLinks(root);
  for (const b of broken) process.stdout.write(`[doc-drift] HIBA ${b.file}:${b.line}: törött hivatkozás → ${b.target}\n`);
  if (process.argv.includes('--paths')) {
    for (const p of untrackedPaths(root)) process.stdout.write(`[doc-drift] jelzés ${p.file}:${p.line}: nem követett útvonal \`${p.path}\`\n`);
  }
  process.stdout.write(`[doc-drift] ${livingDocs(root).length} élő dokumentum, ${broken.length} törött hivatkozás\n`);
  process.exit(broken.length ? 1 : 0);
}

if (isMain(import.meta.url)) main();
