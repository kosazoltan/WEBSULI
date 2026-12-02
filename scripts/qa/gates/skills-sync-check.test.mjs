// docs/specs/2026-11-17-minosegkapuk.md D13, E13: a .agents ↔ .claude skill-tükör nem csúszhat szét.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkSkills, discoverSkillNames } from './skills-sync-check.mjs';
import { GATES_DIR, loadConfig } from './lib.mjs';

const SKILL = '---\nname: proba\ndescription: Mikor: teszt.\n---\n\n# Próba\n';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'skills-'));
  for (const [p, c] of Object.entries(files)) { mkdirSync(join(root, p, '..'), { recursive: true }); writeFileSync(join(root, p), c); }
  return root;
}

test('checkSkills: azonos (CRLF-fel is) → OK; eltérő / hiányzó tükör → hiba; --fix másol', () => {
  const root = repo({ '.agents/skills/proba/SKILL.md': SKILL, '.claude/skills/proba/SKILL.md': SKILL.replace(/\n/g, '\r\n') });
  assert.deepEqual(checkSkills({ root, names: ['proba'] }), [{ name: 'proba', problem: null }]);
  writeFileSync(join(root, '.claude/skills/proba/SKILL.md'), `${SKILL}eltérés\n`);
  assert.match(checkSkills({ root, names: ['proba'] })[0].problem, /eltér a tükör/);
  assert.match(checkSkills({ root, names: ['masik'] })[0].problem, /hiányzik a forrás/);
  checkSkills({ root, names: ['proba'], fix: true });
  assert.equal(readFileSync(join(root, '.claude/skills/proba/SKILL.md'), 'utf8'), SKILL);
});

test('checkSkills: frontmatter nélküli forrás → hiba', () => {
  const root = repo({ '.agents/skills/x/SKILL.md': '# nincs frontmatter\n' });
  assert.match(checkSkills({ root, names: ['x'] })[0].problem, /frontmatter/);
});

test('H-24: forrás nélküli .claude tükör → hiba; --fix a tükörből hozza létre a forrást (egyszeri átvétel)', () => {
  const root = repo({ '.claude/skills/arva/SKILL.md': SKILL });
  assert.deepEqual(discoverSkillNames(root, []), ['arva']);
  assert.match(checkSkills({ root, names: ['arva'] })[0].problem, /hiányzik a forrás/);
  assert.equal(checkSkills({ root, names: ['arva'], fix: true })[0].problem, null);
  assert.equal(readFileSync(join(root, '.agents/skills/arva/SKILL.md'), 'utf8'), SKILL);
  assert.equal(checkSkills({ root, names: ['arva'] })[0].problem, null);
});

test('H-24: a .hermes/skills példány is a forráshoz mérve; a forrás nélküli Hermes-saját skill nem tükör', () => {
  const root = repo({ '.agents/skills/proba/SKILL.md': SKILL, '.claude/skills/proba/SKILL.md': SKILL, '.hermes/skills/proba/SKILL.md': `${SKILL}régi\n`,
    '.hermes/skills/csak-hermes/SKILL.md': SKILL });
  assert.deepEqual(discoverSkillNames(root, ['proba']), ['proba']);
  assert.match(checkSkills({ root, names: ['proba'] })[0].problem, /eltér a Hermes-példány: \.hermes\/skills\/proba\/SKILL\.md/);
  checkSkills({ root, names: ['proba'], fix: true });
  assert.equal(readFileSync(join(root, '.hermes/skills/proba/SKILL.md'), 'utf8'), SKILL);
  assert.equal(checkSkills({ root, names: ['proba'] })[0].problem, null);
});

test('H-24: a felfedezés a konfigurált lista ∪ minden .claude tükör ∪ a forrásos .hermes példányok', () => {
  const root = repo({ '.agents/skills/a/SKILL.md': SKILL, '.claude/skills/a/SKILL.md': SKILL, '.claude/skills/b/SKILL.md': SKILL,
    '.agents/skills/c/SKILL.md': SKILL, '.hermes/skills/c/SKILL.md': SKILL, '.agents/skills/csak-codex/SKILL.md': SKILL });
  assert.deepEqual(discoverSkillNames(root, ['a']), ['a', 'b', 'c']);
});

test('H-24: a valódi repón a felfedezett minden pár (tükör + Hermes-példány) azonos', () => {
  const root = resolve(GATES_DIR, '..', '..', '..');
  const names = discoverSkillNames(root, loadConfig().mirroredSkills);
  assert.ok(names.includes('websuli-gyartas-analitika'), names.join(','));
  assert.deepEqual(checkSkills({ root, names }).filter((r) => r.problem), []);
});

test('a repó tükrözött skilljei (öt minőségkapu + követelmény-revízió + feladat-nyilvántartás) mindkét helyen azonosak (a valódi fájlokon)', () => {
  const root = resolve(GATES_DIR, '..', '..', '..');
  const names = loadConfig().mirroredSkills;
  assert.equal(names.length, 7);
  assert.ok(names.includes('websuli-kovetelmeny-revizio'));
  assert.ok(names.includes('websuli-feladat-nyilvantartas'));
  assert.deepEqual(checkSkills({ root, names }).filter((r) => r.problem), []);
});
