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

## Review-javítás (2026-12-09, PR #840)
6. docs: E1 kimenet (`decision`, kivétel-számláló), E2 kerekítetlen küszöb, E3 csak az aktív deploy + megszakítatlan sorozat,
   E7 Render-hiba → `HIBA-DEPLOY`.
7. RED: `source/tests/source-coverage-auto.test.ts` — 323/404 → `wait`; a vezérlő álcsonkokkal (curl/gh/git/mérő) futtatva:
   rollback után VÁR-DEPLOY, `--since` a megszakítatlan sorozat eleje, hibás/üres deploy-lista és hiányzó időbélyeg →
   HIBA-DEPLOY, deploy-őr lekérdezési hibája → HIBA-DEPLOY (előtte PUT nélkül).
8. Javítás: `source-coverage-auto-lib.ts`, `fedettseg-auto-elesites.sh`, `source-coverage-auto.mts` (stderr-számláló).
