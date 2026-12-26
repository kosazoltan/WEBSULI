# Előfizetés S2a – családi fiók – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md · Ág: `feat/elofizetes-s2a-csaladi-fiok`

## Lépések

1. **Séma:** `migrations/0055_families.sql` (idempotens) és `shared/schema.ts`: `families`, `family_consents`, `family_children`.
   A `run-learning-db-tests.ts` a három táblát a migrációból hozza létre, kétszer.
2. **Közös szabály:** `shared/family.ts` – `FAMILY_MAX_CHILDREN`, `FAMILY_CONSENT_VERSIONS`, `isFamilyGrade`.
3. **Tár:** `server/player/family-store.ts` – `getFamily`, `openFamily`, `addChild`, `updateChild`, `removeChild`, `deleteFamilyOf`,
   `exportFamily`.
4. **Végpontok:** `server/player/family-routes.ts`, a `/api/player` alatt: `GET|POST /family`, `POST /family/children`,
   `PATCH|DELETE /family/children/:id`. Sorrend: fiók-kapcsoló → család-kapcsoló → Origin → korlát → `requirePlayer`.
5. **Elkülönítés:** `server/learners.ts`, `server/learner-reports.ts`. **Törlés, adatletöltés:** `server/player/account-store.ts`.
6. **Teszt:** `tests/family-accounts-db.integration.ts` (A1–A8 valódi HTTP-n). Ellenpróba: az elkülönítés és a tulajdonos-szűrés
   kivételével a megfelelő tesztnek buknia kell.
7. **Ellenőrzés:** `check`, `check:test`, `lint`, `build`, `test:learning-db`, teljes egységteszt, `gate:push`.
