# STUDIO-KIADASI-KAPU-SZOVEG — végrehajtás

Terv: docs/specs/2026-12-08-studio-kiadasi-kapu-szovegjavitas.md

## Mérés (élő DB, `BEGIN READ ONLY … ROLLBACK`, 2026-12-08)

- `studio_jobs` `92988dd6…`: `status=error`, `gateStop.gate=release`, egyetlen lelet: `lesson.misconceptions[4].text`
  (`source-file`). A szöveg az `outline` és az `approvedOutline` tévhitlistájában is betűre azonos.
- `one_step_runs`: 3 futás ugyanezzel a hibával (`0a98ca47`, `13302833`, `c66aecc9`; 2026-12-04).

## Lépések

1. RED: `source/tests/source-attribution.test.ts` (törlő egységtesztek: mért szöveg, mondatkezdő, betoldás, nem biztonságos
   hivatkozás, gépi mezők, bankminta-őr, tervkészítő prompt) és `source/tests/single-run-engine.test.ts` (a mért eset
   folytatása: kiadási kapunál megállt job → folytatás → közzététel; nem biztonságos hivatkozás → továbbra is megáll).
2. Kód: `server/studio/source-attribution.ts` (új), `server/studio/gates/release-gate.ts` (`MACHINE_KEYS` export),
   `server/studio/single-run/engine.ts` (7. lépés eleje), `server/studio/step-io.ts` (tervkészítő szabály, TEACHING_CONTRACT 4.).
3. Ellenőrzés: célzott tesztek, `npm run check` (nehez.sh), eslint a változott fájlokra, preflight; a `92988dd6` mentett
   leckéje kódszinten (repón kívüli szkript, írás nélkül) a kapun.
