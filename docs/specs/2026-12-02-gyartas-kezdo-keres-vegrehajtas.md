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

## Mérés (RED, 4a94fe4c)
- `node --import tsx --test tests/owner-request-injection.test.ts` → 0 pass / 5 fail (a fej nem létezett).
- Szonda a régi kódon (mintafutás, kérés: „Rövid, áttekinthető tananyag legyen.”): a kérés szövege az állomás saját kérésében
  1: igen, 2: igen, 3: igen, 4 (ábrák): NEM, 5 (gyakorlóbank): NEM, 6 (lektor): igen; ellenőrző hívások („?”): nem (helyes).

## Eredmény (zöld)
- Új teszt 6/6; `source-visuals-flag` 16/16 (a kéréses forgatókönyvek kérés- és napló-lenyomatai frissítve, a kérések száma
  23/24 a főágéval azonos, a lecke-lenyomatok és a térképes értékek változatlanok); `single-run-engine` 79/79;
  `owner-instructions-repair` 8/8 (a fejléc-minta az új címre igazítva).
- A lektor kérés-ellenőrzése csak kéréses futásnál rögzül (térképes, kérés nélküli futás naplója változatlan).

## Eltérés a tervtől
- Nincs. Az előfeldolgozás determinisztikus lett (0 USD), modellhívás nélkül.
