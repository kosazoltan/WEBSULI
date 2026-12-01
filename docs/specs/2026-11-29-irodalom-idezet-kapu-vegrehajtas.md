# Végrehajtás: irodalmi idézet-kapu (IRODALOM-IDEZET-KAPU)

Terv: docs/specs/2026-11-29-irodalom-idezet-kapu.md

Ág: `feat/irodalom-idezet-kapu`, munkafa `.claude/worktrees/idezetkapu` (a főágról). Feladat: IRODALOM-IDEZET-KAPU.

## Lépések

1. Docs-commit (ez a fájl + a terv + az élő próba sorai).
2. RED: `tests/quote-gate.test.ts` — a tiszta kapu a valódi rossz / jó Családi kör leckén (fixture:
   `tests/fixtures/irodalom-idezet-csaladi-kor.json`), normalizálás, tulajdonítás, szerkezet, korpusz-illesztés, irodalmi lecke
   felismerése, üzemmód-kapcsoló, javító folt; a motorbekötés (`report` / `enforce` / hiányzó hiteles szöveg) hamis beszélgetéssel.
3. Kód: `server/studio/gates/quote-gate.ts`, `server/data/irodalmi-korpusz.json`, `single-run/engine.ts` (bekötés),
   `single-run/live.ts` + `lesson-pipeline-routes.ts` + `one-step.ts` (az `authenticText` átadása), `SourceUploadForm.tsx`
   („Hiteles műszöveg” mező).
4. Ellenőrzés: `node --import tsx --test tests/quote-gate.test.ts tests/single-run-engine.test.ts`, `npx tsc --noEmit -p .`,
   `npm run check:test`, eslint a változott fájlokon, `git diff --check`.

## Eltérés a tervtől

- A „Hiteles műszöveg” mező csak a feltöltéses úton (Studio űrlap → `POST /api/studio/lessons/one-step`) van; a meglévő térképről
  indított újragyártás és a régi anyag átalakítása a gondozott korpuszt használja (a Családi kör régi anyaga így is mérve van).
- Mért eredmény (helyben, élő DB-ből mentett leckéken): hiteles 3ceb55ca → 25 egyező idézet, 0 hiba; kitalált f2266bb7 → 23 egyedi
  hibás idézet + 2 szerkezeti hiba; irodalmi lecke felismerése a 267 publikált leckén 10 találat, 0 téves.
