# Jóváhagyott szövegjavítás – végrehajtás

Terv: docs/specs/2026-12-27-lecke-szovegjavitas.md · Ág: `elofizetes/f11-lecke-javitas`

1. **`server/studio/lesson-text-fix.ts`:** listaséma, pontos egyezést követelő terv, futtatás a meglévő javítási úton.
2. **`scripts/content-fix/apply-lesson-fix.mts`:** parancssori futtató, `--dry` ellenőrzéssel.
3. **Teszt:** `lesson-text-fix.test.ts` (X1–X3), `lesson-text-fix-db.integration.ts` (X4).

## Éles futtatás (összevonás után, a `source/` mappából)
1. Friss adatbázismentés.
2. `npx tsx scripts/content-fix/apply-lesson-fix.mts scripts/content-fix/fixes/ingyenes-leckek-2026-12-27.json --dry` → minden lecke „ellenőrizve”.
3. Ugyanez `--dry` helyett az admin azonosítójával → minden lecke „alkalmazva”.
4. A módosult szövegek hangjának újragyártása, majd az öt lecke megnyitása az oldalon.
