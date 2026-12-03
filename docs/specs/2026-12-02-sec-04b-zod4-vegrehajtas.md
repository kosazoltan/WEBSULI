# SEC-04b-4 végrehajtás

Terv: docs/specs/2026-12-02-sec-04b-zod4.md

1. RED: `tests/sec-04b-zod4.test.ts` (lock-padló: minden zod ≥ 4.6.7).
2. Kód: `package.json` / `package-lock.json` (zod 4.6.7, drizzle-zod 0.8.3, zod-validation-error 5, @hookform/resolvers 5),
   az API-törések javítása (spec 1–5. pont).
3. Ellenőrzés: saját `node_modules` (`npm ci`, NEM junction), tsc, check:test, teljes `npm test` (nehez.sh), build, eslint,
   `npm audit --omit=dev`, preflight, lánc.

## Frissítés a mainre (2026-12-03, FUGGOSEG-AUDIT-FRISSITES C1)
- 58 commit lemaradás + #846: main beolvasztva. Ütközés: `package.json` (a main változata + a 4 zod-4 emelés), `package-lock.json`
  (a main lockja + `npm install --package-lock-only`: csak zod 4.6.7, zod-validation-error 5.0.0, drizzle-zod 0.8.3,
  @hookform/resolvers 5.9.2, új @standard-schema/utils), `tests/source-visuals-flag.test.ts` (a zod-ág változata + a main
  megjegyzés/forrás-lenyomata; a kérés-/napló-lenyomatok a zod-4 hibaüzenetekkel újramérve, a lecke- és strayId-lenyomat a mainé).
- Audit a C1-ágon (a mainhez képest): zod, zod-validation-error eltűnik; a #846 `zod` kivétele törölve.
