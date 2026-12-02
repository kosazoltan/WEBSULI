# Terv: FELADAT#274 (H-24) — skill-tükör: minden pár ellenőrzése + szinkron

Feladat: `FELADAT#274`. Előzmény: `docs/specs/2026-11-17-minosegkapuk.md` D13 / E13 (`scripts/qa/gates/skills-sync-check.mjs`).

## Mért ok (2026-12-02)

- A `skills-sync-check.mjs` CSAK a `gates.config.json` `mirroredSkills` listáját nézi (7 név) → „OK”, miközben:
  - `.claude/skills/websuli-gyartas-analitika/SKILL.md` forrás nélküli tükör (nincs `.agents/skills/…` pár);
  - `.hermes/skills/websuli-feladat-nyilvantartas` és `…/websuli-kovetelmeny-revizio` eltér a `.agents` forrástól (a forrás
    „Felejthető lépés = szkript” sora hiányzik a Hermes-példányból).

## Cél

1. `discoverSkillNames(root, configured)`: a konfigurált lista ∪ minden `.claude/skills/<név>` ∪ minden olyan
   `.hermes/skills/<név>`, amelynek van `.agents/skills/<név>` forrása (a csak Hermes-saját skill — forrás nélkül — nem tükör).
2. `checkSkills`: a `.claude` tükör mellett a meglévő `.hermes/skills/<név>/SKILL.md` példányt is a forráshoz méri; forrás
   nélküli `.claude` tükörnél „hiányzik a forrás”. `--fix`: a forrásból másol mindkét tükörbe; forrás nélküli tükörnél a
   forrást EGYSZER a tükör tartalmából hozza létre (átvétel), utána a forrás az irányadó.
3. A CLI a felfedezett névlistával fut (a CI és a lint-kapu ugyanazt hívja).
4. Szinkron: `--fix` a repón (a `websuli-gyartas-analitika` forrás létrejön; a két Hermes-példány frissül).

## Elfogadás

- [ ] Forrás nélküli `.claude` tükör → hiba; `--fix` után forrás = tükör.
- [ ] Eltérő `.hermes` példány → hiba; `--fix` után azonos; forrás nélküli Hermes-saját skill nem hiba.
- [ ] A valódi repón a felfedezett minden pár azonos (teszt a valódi fájlokon).
