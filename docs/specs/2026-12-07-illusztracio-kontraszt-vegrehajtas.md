# ILLUSZTRACIO-KONTRASZT-REJTES — végrehajtás

Terv: `docs/specs/2026-12-07-illusztracio-kontraszt.md`

## Lépések

1. RED: fixture (`source/shared/fixtures/illustration-contrast.ts`, a 15 élő SVG), unit
   (`source/tests/illustration-contrast-display.test.ts`), mérőmód `?illustration-contrast=1` (`LessonRuntimeProbe.tsx`),
   E2E (`source/tests/illustration-contrast.spec.ts`, a `playwright.cycle-labels.config.ts` mérőszerverén).
2. Kód: `source/shared/svg-contrast.ts` (OKLCH-világosság léptetése, megjelenítési mentés), `source/shared/illustration-svg.ts`
   (`display` mód), `IllustrationAnim` / `CardArt` (megjelenítési mód + naplózás elrejtéskor).
3. Ellenőrzés: célzott unit + E2E helyben (nehez.sh, E2E `NEHEZ_KIZAR=1`), `npx tsc --noEmit -p .`, `npm run check:test`, eslint a
   változott fájlokra, `git diff --check`, preflight; élő előtte/utána felmérés.

## Jegyzet

- Élő export (csak olvasva) és a felmérés kimenete a repón kívül: `D:/tmp/illusztracio-kontraszt/`.

## Mérés / ellenőrzés

(a futtatás után kitöltve)
