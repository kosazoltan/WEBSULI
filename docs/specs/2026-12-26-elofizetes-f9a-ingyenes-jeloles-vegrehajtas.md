# Előfizetés F9a – ingyenes és fizetős tananyagok jelölése – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-f9a-ingyenes-jeloles.md · Ág: `elofizetes/f3-f8-fizetes`

1. **`shared/schema.ts`:** az új anyag jelölése (`$defaultFn`, a meglévő fizetős anyagoktól függ).
2. **`material-access.ts`:** `GET` / `PUT` / `DELETE /api/admin/material-access`. 3. **`MaterialAccessCard.tsx`** az admin fájllistája fölött.
4. **Teszt:** `content-paywall-db.integration.ts` (J1–J3), `material-access.spec.ts` (J4).
5. **`s7-workflow-guard.test.ts`:** a két író végpont név szerint, „manual-admin” kategóriában (kézi jelölés, tartalmat nem ír); a mentés naplózza az admint.
