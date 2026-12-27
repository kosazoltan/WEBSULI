# Előfizetés F8 – saját tananyag – végrehajtás

Terv: docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md · Ág: `elofizetes/f8-sajat-tananyag`

1. **`migrations/0064`, `schema.ts`:** `html_files.family_id`, `own_material_requests`, `own_material_files`, `own_material_credits`.
2. **Láthatóság:** `own-materials/visibility.ts` (őr minden anyag- és leckeazonosítós útvonalon), `storage.ts` (`publicMaterial`, visszaállítás),
   `gameQuizBankService.ts`, `lesson-routes.ts` (lista), `material-access.ts`, `/dev` és `/api/pdf` jeggyel.
3. **`shared/own-materials.ts`, `own-materials/store.ts`:** havi keret, piszkozat, lapok, beküldés, visszavonás, elutasítás, átadás, takarítás.
4. **`own-materials/{routes,admin,jobs}.ts`, `mails.ts`:** szülői, gyerek- és adminvégpontok, óránkénti futás, levelek.
5. **Kliens:** csomagválasztó két csomaggal, kérésűrlap és kéréslista a családi oldalon, „Csak neked” sáv a főoldalon, admin várólista.
6. **Teszt:** `own-materials-visibility-db.integration.ts` (L1–L4), `own-materials-db.integration.ts` (K1, K2, R1–R3), `own-materials.spec.ts` (V1, V2, R2).
