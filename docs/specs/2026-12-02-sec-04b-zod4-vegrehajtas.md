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

## Folytatás 2026-12-03 (FUGGOSEG-BIZTONSAG, P3)
Forrás: tulajdonosi utasítás 2026-12-03, `docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md` 0.4 (kivétellistán csak javított
verzió nélküli tétel).
- Az ág a `feat/fuggoseg-megelozes`-re (P2, benne #847 P1) épül; a lock a P2-é + a zod 4 csomagok (`npm install
  --package-lock-only`), az `audit-exceptions.json` üres.
- Új kapuszabály (`scripts/qa/audit-gate.mjs`): ha az `npm audit` szerint a tételnek VAN javítása (`fixAvailable`), kivétel
  nem fedheti — FAIL. RED: `scripts/qa/audit-gate.test.mjs` új esete.
- FLAKE-GQ-CACHE-PERF (blokkolta ezt az ágat): mért gyökérok — a (b) teszt időzített ciklusa (`filter`) minden körben
  allokál, így a V8 allokáció-vezérelt inkrementális GC-lépései (a frissen létrehozott 6000-es minták miatt) a mért ablakba
  esnek. Mérés 48 párhuzamos tesztfolyamattal (a gép magszámának kétszerese): régi teszt 4/144 bukás (második ≈ 2,3–3,2 ms,
  egyedül 0,1 ms; az első NEM lassult: 44,9–52,4 ms); allokáció-mentes számláló ciklus + egymás utáni első/második pár
  ugyanazon a mintán: 0/144. CPU-terheléssel (nproc+4 égető folyamat) egyik sem bukott (10/10) — nem CPU-elvonás. A küszöb
  (5 %) változatlan.
