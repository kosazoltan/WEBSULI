# STUDIO-RESUME-BANK-UJRA — végrehajtás

Terv: docs/specs/2026-12-11-studio-resume-bank-ujra.md

1. RED: `source/tests/studio-resume-bank-reuse.test.ts` — A1 (memória-eltérés), A2 (tanári kérés eltér → hívás), A3 (régi
   ellenőrzőpont), R4 napló.
2. Kód: `source/server/studio/experience-builder.ts`
   - `ExperienceCheckpoint.units` + `hydrateCheckpoint` átviszi;
   - `buildUnit`: pontos találat híján (nincs visszajelzés, nincs seed) jelölt csomagok az illékony mezők nélküli azonosság / régi
     ellenőrzőpontnál a `sectionIndex` szerint; a mentett-csomag ciklus a jelölteken megy végig;
   - mentéskor `units[hash] = { section, strict }`.
3. Ellenőrzés: célzott + a bank / ellenőrzőpont tesztek (`lesson-experience`, `parallel-bank`, `bank-hardening`, `single-run-*`),
   typecheck, lint, lánc.
