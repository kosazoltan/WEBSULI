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

/** Tracked paths, NUL-separated (`-z`): accented names arrive unquoted (review #766; default `core.quotePath` escapes them). */
function gitPaths(root, args) {
  const r = spawnSync('git', ['-C', root, ...args, '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.split('\0').filter(Boolean);
}

function trackedSets(root) {
  const files = new Set(gitPaths(root, ['ls-files']));
  const dirs = new Set();
  for (const f of files) { const p = f.split('/'); for (let i = 1; i < p.length; i++) dirs.add(p.slice(0, i).join('/')); }
  return { files, dirs };
}

export function livingDocs(root) {
  return gitPaths(root, ['ls-files', 'docs']).filter((f) => f.endsWith('.md') && !HISTORICAL.some((h) => f.startsWith(h))).sort();
}

/**
 * Removes code from a Markdown line (review #766: a link shown as an example is not a link): fenced blocks (``` / ~~~,
 * tracked across lines through `state`) blank the whole line, inline code spans (any backtick run length) are blanked.
 */
function stripCode(text, state) {
  const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(text);
  if (state.fence) {
    if (fence && fence[1][0] === state.fence[0] && fence[1].length >= state.fence.length) state.fence = null;
    return '';
  }
  if (fence) {
    state.fence = fence[1];
    return '';
  }
  return text.replace(/(`+)[\s\S]*?\1/g, (m) => ' '.repeat(m.length));
}

/** Link destinations `](…)` with balanced / escaped parentheses (review #766: `guide(v2).md`); an optional title is dropped. */
function linkTargets(text) {
  const out = [];
  for (let i = text.indexOf(']('); i !== -1; i = text.indexOf('](', i + 2)) {
    let depth = 0;
    let j = i + 2;
    let dest = '';
    for (; j < text.length; j++) {
      const ch = text[j];
      if (ch === '\\' && j + 1 < text.length) { dest += text[++j]; continue; }
      if (/\s/.test(ch) && depth === 0) break;
      if (ch === '(') depth++;
      else if (ch === ')') { if (depth === 0) break; depth--; }
      dest += ch;
    }
    if (dest && depth === 0) out.push(dest);
  }
  return out;
}

/** Percent-decoding per path segment; an invalid escape keeps the literal name (review #766: `100%.md`, `literal%23tag.md`). */
function decodeTarget(raw) {
  return raw.split('/').map((seg) => { try { return decodeURIComponent(seg); } catch { return seg; } }).join('/');
}

/** Törött relatív hivatkozások: `{ file, line, target }` (a cél a fájlhoz képest feloldva nem követett fájl / könyvtár). */
export function brokenLinks(root) {
  const { files, dirs } = trackedSets(root);
  const out = [];
  for (const file of livingDocs(root)) {
    const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
    const state = { fence: null };
    lines.forEach((line, i) => {
      const text = stripCode(line, state);
      for (const raw of linkTargets(text)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('#') || raw.startsWith('/')) continue;
        const target = decodeTarget(raw.split('#')[0]);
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
