# Előfizetés S2c – a gyerek belépése – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-s2c-gyerek-belepes.md · Ág: `feat/elofizetes-s2c-gyerek-belepes` (az S2b-re épül)

1. **Séma:** `0056_family_pair_codes.sql`, `shared/schema.ts`; a tesztkeret a migrációból hozza létre, kétszer.
2. **Közös szabály** (`shared/family.ts`): `PAIR_CODE_*`, `normalizePairCode`, `formatPairCode`, `FAMILY_LAUNCH_BLOCKERS`.
3. **Tár:** `createPairCode`, `redeemPairCode`, `signOutChild`. **Végpontok:** `POST /api/player/family/children/:id/code`,
   `POST /api/player/family/children/:id/sign-out`, `POST /api/learner/pair`. A végpontőr listájára indoklással.
4. `server/learners.ts`: családi gyereknél a teljes becenév.
5. **Felület:** `ChildLoginDialog.tsx` (QR, kód, lejárat, kiléptetés), `ChildLogin.tsx` (`/gyerek`), `learnerProfile.ts`
   `storeLearnerToken`.
6. **Teszt:** `family-accounts-db.integration.ts` (C1–C7), `child-login.spec.ts` (C8), kézi próba valódi szerverrel és képernyőképpel.
7. **Ellenőrzés:** `check`, `check:test`, `lint`, `build`, `test:learning-db`, böngészős tesztek, teljes egységteszt, `gate:push`.
