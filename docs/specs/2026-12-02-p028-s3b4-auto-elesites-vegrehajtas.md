# P-028 S3b-4 automatikus élesítés — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-p028-s3b4-auto-elesites.md

1. docs: terv (E1–E6) + ez a jegyzet.
2. RED: `source/tests/source-coverage-auto.test.ts` — a döntő modul hiánya miatt bukik.
3. Kód: `source/scripts/measure/source-coverage-auto-lib.ts` (döntés + összesítés), `source/scripts/measure/source-coverage-auto.mts`
   (csak olvasó mérés), `scripts/ops/fedettseg-auto-elesites.sh` (függőség-ellenőrzés, mérés, Render env PUT + deploy-őr,
   állapotfájl, feladat-DB esemény).
4. Bekötés: Hermes script-only cron (napi, LLM nélkül) — a wrapper csak akkor fut, ha a szkript a fő checkoutban (main) már megvan.
5. Ellenőrzés: célzott teszt, `npx tsc --noEmit -p .`, `npm run check:test`, eslint, `bash -n`, a vezérlő száraz futása
   (`FEDETTSEG_DRY=1`) az élő állapoton (függőségek még nyitottak → `VÁR-FÜGGŐSÉG`).
Eltérés a tervtől: nincs.
