# GYARTAS-KEZDO-KERES — végrehajtás

Terv: docs/specs/2026-12-02-gyartas-kezdo-keres.md

1. docs (ez + terv) — commit.
2. RED: `tests/owner-request-injection.test.ts` — a forgatókönyves mintafutás (`productionPromptRun`, „source”) minden
   állomásának (1–6) kérése tartalmazza a „A MEGRENDELŐ KÉRÉSE” blokkot és a kérés szövegét; a lektor kéréses futásnál
   `ownerRequest` nélkül javító fordulót kap; a kimenetben `ownerRequestCheck`; `ownerBriefOf` bontása; `runInstructionOf`
   folytatásnál a mentett kérést adja.
3. Kód: `shared/owner-instruction.ts` (blokk + bontás), `single-run/engine.ts` (1, 4, 5, 6 + folytatás + mentés),
   `experience-builder.ts` (bank), `step-io.ts` (lektor-séma), `lesson-pipeline-routes.ts` + `SourceUploadForm.tsx` (felület).
4. Lenyomatok frissítése (`tests/source-visuals-flag.test.ts`), célzott tesztek, tsc, check:test, eslint, preflight, lánc
   `LANC_NO_MERGE=1`.

## Eltérés a tervtől
(kitöltendő, ha lesz)
