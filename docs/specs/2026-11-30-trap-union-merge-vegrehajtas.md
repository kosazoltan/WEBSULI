# Végrehajtási jegyzet — TRAP-fájlok union-merge + archív sorvégek

Terv: docs/specs/2026-11-30-trap-union-merge.md

## Lépések

1. Leltár: `git log origin/main --since=4.days --name-only` → `TRAP.md` 27, `memory/index.qmd` 11,
   `memory/.cogni/project.cogni.yaml` 11, `memory/manifest.yaml` 10, `kanban/experience.yaml` 6 érintés. A memory-fájlok
   változása kizárólag a végükre fűzött `nincs-uj` jelölő; az experience.yaml-é a végére fűzött kártya.
2. `merge-one.sh` (Hermes-agent `scripts/websuli-lanc/`) átolvasva: helyi `git merge origin/main` csak a DIRTY / C-61 ágban
   (`merge-main2.sh`), a beolvasztás maga `gh pr merge --squash`. A `lanc-general.sh` lánc-eleje szintén `merge-main2.sh`.
3. Eldobható próba (`scratch/union-demo.sh`, napló `D:/tmp/trapunion-demo.log`): main ← pr-a (A-sor), majd pr-b-be
   `git merge main` → `TRAP.md` tiszta (B-sor + A-sor, 0 ütközésjel), az attribútum nélküli másolat `CONFLICT (content)`,
   az unióval merge-elt `experience.yaml`-ban egy `id: 2` kártya két `observed:` kulccsal (érvénytelen) → kizárva.
4. `trap compact` gyökérok (Hermes-agent `zaro-hurok.mjs`): az archívum-fej `\r+\n → \n` normalizálása az eol-csere előtt.
   Próba CRLF-es archívummal: régi kód 4 db `\r\r\n`, új kód 0.
5. Archív normalizálás: `\r+\n → \n` a blobban (168 sor), `git ls-files --eol` → `i/lf`.

## Eltérés a tervtől

- Nincs.
