# Végrehajtási jegyzet — LANC-NINCSUJ-JELOLO

Terv: docs/specs/2026-12-02-lanc-nincsuj-jelolo.md

## Lépések

1. Ok-leltár: `zaro-hurok.mjs` `nincsUj()` → `appendFileSync` a `MARKER_FILE[kind]` végére; `experienceAdd()` →
   `max(id)+1` kártya a `kanban/experience.yaml` végére. WEBSULI-ban: `manifest.yaml` 19, `project.cogni.yaml` 21,
   `index.qmd` 20, `TRAP.md` 5 fájlvégi jelölősor.
2. RED (Hermes-agent `tests/test-zaro-hurok.mjs`, 9. szakasz): két ág, mindkettőn `nincs-uj` + `experience add`, majd
   `git merge` → a régi kódon ütközik.
3. RED (WEBSULI `source/tests/jelolo-unio.test.ts`): a feloldó még nem létezik.
4. Kód: Hermes-agent `zaro-hurok.mjs` (jelölő- és kártyafájl bejegyzésenként; checker mindkét helyet olvassa),
   `tapasztalat.mjs` (`experience.d/`), WEBSULI `scripts/hermes/jelolo-unio.mjs`, `D:/tmp/merge-main2.sh` bekötés.

## Mérések

- Hermes-agent `tests/test-zaro-hurok.mjs` RED (régi kód, `bd19aa837`): 83 PASS / 4 FAIL — a 9. szakaszban a két ág merge-e
  ütközik: `U=.hermes/projekt/TRAP.md, kanban/experience.yaml, memory/.cogni/project.cogni.yaml, memory/index.qmd,
  memory/manifest.yaml`. Javítás után (`ae7227430`, pusholva az `import/zenbook-hermes-20261121` ágra): 87 PASS / 0 FAIL,
  a merge 0 ütközés, 3 kártya 3 egyedi id-vel, a checker az új helyű jelölőt elfogadja.
- `test-tapasztalat.mjs`: 10 PASS / 0 FAIL (a `sync` az `experience.d/` kártyáit is olvassa).
- WEBSULI `source/tests/jelolo-unio.test.ts`: RED 4 fail (a szkript nem létezett) → 4 pass.
- Élő eset (PR #755, `9cdff26b`, eldobható klónban, a PR ága érintetlen): `git merge origin/main` → `CONFLICT
  memory/manifest.yaml` (a régi `merge-main2.sh` itt „KÓD-ÜTKÖZÉS”-sel megállt volna). Az új `merge-main2.sh` +
  `jelolo-unio.mjs`: `FELOLDVA memory/manifest.yaml`, merge-commit kész, a fájl végén a két ág jelölői időrendben.
- A `D:/tmp/merge-main2.sh` bekötve (`bash -n` OK, `.new` + `mv -f`): `memory/*.yaml|*.qmd`, `kanban/experience.yaml`
  ütközés → `node scripts/hermes/jelolo-unio.mjs`; rc ≠ 0 → `merge --abort` (mint eddig). A szkript a main-beolvasztás
  közben a main fájai közül érkezik, tehát a beolvadás után minden régi formátumú PR-nál elérhető.

## Eltérés a tervtől

- Nincs.
