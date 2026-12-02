#!/usr/bin/env node
// Skill-tükör ellenőrzése (docs/minosegkapuk.md; terv D13, E13): a forrás `.agents/skills/<név>/SKILL.md`, a tükör
// `.claude/skills/<név>/SKILL.md` — bájtazonos (sorvég-normalizálva). Eltérésnél bukik; `--fix` a forrásból másol.
// H-24 (FELADAT#274, docs/specs/2026-12-02-skill-tukor-h24.md): MINDEN `.claude` tükör és minden forrásos `.hermes/skills`
// példány ellenőrzött (nem csak a konfigurált lista); forrás nélküli tükörnél a `--fix` egyszer a tükörből hozza létre a forrást.
//
// Használat: node scripts/qa/gates/skills-sync-check.mjs [--fix]

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { GATES_DIR, isMain, loadConfig } from './lib.mjs';

const norm = (s) => s.replace(/\r\n/g, '\n');

/**
 * @returns {{ name: string, problem: string | null }[]}
 */
export function checkSkills({ root, names, fix = false, fs = { existsSync, readFileSync, writeFileSync, mkdirSync } }) {
  const out = [];
  for (const name of names) {
    const src = join(root, '.agents', 'skills', name, 'SKILL.md');
    const dst = join(root, '.claude', 'skills', name, 'SKILL.md');
    const hermes = join(root, '.hermes', 'skills', name, 'SKILL.md');
    if (!fs.existsSync(src)) {
      // H-24: forrás nélküli tükör — a `--fix` EGYSZER a tükör tartalmából hozza létre a forrást (átvétel), utána a forrás irányadó.
      if (fix && fs.existsSync(dst)) {
        fs.mkdirSync(dirname(src), { recursive: true });
        fs.writeFileSync(src, norm(fs.readFileSync(dst, 'utf8')));
      } else { out.push({ name, problem: `hiányzik a forrás: .agents/skills/${name}/SKILL.md` }); continue; }
    }
    const a = norm(fs.readFileSync(src, 'utf8'));
    if (!/^---\nname: [^\n]+\ndescription: [^\n]+\n(?:[^\n]*\n)*?---\n/.test(a)) { out.push({ name, problem: 'a forrás frontmatterje hiányos (name + description kell)' }); continue; }
    const problems = [];
    let fixed = false;
    // A `.claude` tükör mindig kell; a `.hermes/skills` példány csak ha létezik (H-24: a Hermes-másolat sem csúszhat el).
    for (const [path, rel, label, required] of [[dst, `.claude/skills/${name}/SKILL.md`, 'tükör', true], [hermes, `.hermes/skills/${name}/SKILL.md`, 'Hermes-példány', false]]) {
      const exists = fs.existsSync(path);
      if (!exists && !required) continue;
      const b = exists ? norm(fs.readFileSync(path, 'utf8')) : null;
      if (a === b) continue;
      if (fix) { fs.mkdirSync(dirname(path), { recursive: true }); fs.writeFileSync(path, a); fixed = true; continue; }
      problems.push(b == null ? `hiányzik a ${label}: ${rel}` : `eltér a ${label}: ${rel}`);
    }
    out.push(problems.length ? { name, problem: problems.join('; ') } : { name, problem: null, ...(fixed ? { fixed: true } : {}) });
  }
  return out;
}

const dirsOf = (fs, dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);

/**
 * H-24: az ellenőrzendő nevek — a konfigurált lista ∪ minden `.claude/skills/<név>` (a forrás nélküli tükör is) ∪ minden
 * `.hermes/skills/<név>`, amelynek van `.agents` forrása (a forrás nélküli Hermes-saját skill nem tükör). Rendezett, egyedi.
 */
export function discoverSkillNames(root, configured = [], fs = { existsSync, readdirSync }) {
  const has = (base, n) => fs.existsSync(join(root, base, 'skills', n, 'SKILL.md'));
  const claude = dirsOf(fs, join(root, '.claude', 'skills')).filter((n) => has('.claude', n));
  const hermes = dirsOf(fs, join(root, '.hermes', 'skills')).filter((n) => has('.hermes', n) && has('.agents', n));
  return [...new Set([...configured, ...claude, ...hermes])].sort();
}

function main() {
  const fix = process.argv.includes('--fix');
  const root = resolve(GATES_DIR, '..', '..', '..');
  const res = checkSkills({ root, names: discoverSkillNames(root, loadConfig().mirroredSkills ?? []), fix });
  let bad = 0;
  for (const r of res) {
    if (r.problem) { bad += 1; process.stdout.write(`[skills-sync] HIBA ${r.name}: ${r.problem}\n`); }
    else process.stdout.write(`[skills-sync] OK   ${r.name}${r.fixed ? ' (tükör frissítve)' : ''}\n`);
  }
  if (bad) process.stdout.write('[skills-sync] Javítás: a forrást (.agents/skills) szerkeszd, majd: node scripts/qa/gates/skills-sync-check.mjs --fix\n');
  process.exit(bad ? 1 : 0);
}

if (isMain(import.meta.url)) main();
