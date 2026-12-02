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

## Eltérés a tervtől

- Nincs.
