# KISFILM-NYELVI-UJRAHANG hang-oszlop — végrehajtás

Terv: docs/specs/2026-12-09-kisfilm-nyelvi-ujrahang-hang-oszlop.md

## Lépések

0. `git merge origin/main` (a #866 / 828e2b37 beolvasztása; szöveges ütközés nem volt).
1. RED: `source/tests/kisfilm-nyelvi-ujrahang-hang.test.ts` — `revoiceTodo` natív sor kihagyása, a rögzítő natív címkéje
   (`Anaïs` is), a videós natív újrahang `voice` eredménye, `nativeRevoiceRow` (voice + producer), a szkriptek bekötése,
   `runCapped` (plafon) és `backupAudit` (mentés).
2. Kód: `shared/clip-voice.ts`, `server/lesson-clips-voice.ts`, `server/lesson-clips-providers.ts`, `server/lesson-clips.ts`
   (típus), `server/lesson-clips-lang.ts`, `scripts/kisfilm-nyelvi-lib.ts`, `scripts/kisfilm-nyelvi-ujrahang.mts`,
   `scripts/kisfilm-nyelvi-audit.mts`, `scripts/kisfilm-ujrahang.mts`.
3. Hibabeültetés (tiszta munkafán, a javítás után): a `revoiceTodo` natív-ága kikapcsolva, a `nativeRevoiceRow` producer nélkül,
   a plafon-ellenőrzés kikapcsolva → a teszt bukik; visszaállítás.
4. Ellenőrzés: az új és az érintett egyfájlos tesztek (`kisfilm-klip-hang-tarolas`, `lesson-clip-nyelvi-*`, `kisfilm-nyelvi-lib`),
   `nehez.sh npm run check`, `nehez.sh npm run check:test`, eslint a változott fájlokra, `--dry` futás (ingyenes), preflight.
