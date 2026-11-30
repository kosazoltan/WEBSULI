Terv: `docs/specs/2026-11-30-gyak-kvota-koltseg.md`

# Végrehajtás — GYAK-KVOTA-KOLTSEG: célzott kvóta-javítás, felső határ körkorlátja, olcsóbb bank-javító kör

1. Docs (ez + a terv) — a mért számokkal (állomás-mediánok, a 187 bukott kísérlet okai).
2. RED teszt-commit:
   - `tests/practice-quota-targeted.test.ts`: `practiceQuotaRepairIssues` (sáv felett / alatt / belül, fogalmankénti kötelem),
     `targetedQuotaIssues` (csomagszintű → tétel-szintű csere; kijelölhetetlen bank hibája marad), a szerződéssor felidézési
     darabszáma; a banképítő (`buildLessonExperience`, `STUDIO_PRACTICE_QUOTA=on`, rögzített fixture-csomag, mindig sáv feletti
     válasz = az élő 6./7. fejezet visszajátszása): 2. hívás JAVÍTÁSI MÓD, legfeljebb 2 hívás, a csomag átmegy; a célzott körben
     a válaszkulcs-teszt csak a kijelölt feladatokat kapja.
   - `tests/gyak-kvota-koltseg.test.ts`: a rögzített élő bukássor (`scripts/measure/fixtures/gyak-kvota-koltseg.json`)
     visszajátszása: 58 elmaradó / 109 célzott / 20 változatlan kör, becsült medián 13,0 → 11,0–11,4 USD.
3. Kód:
   - `shared/practice-policy.ts`: `practiceQuotaRepairIssues`, `targetedQuotaIssues`, `isPracticeQuotaOverOnly`, a
     `practiceQuotaLine` felidézési darabszáma.
   - `server/studio/experience-builder.ts`: a javító kör tervét (`repairPermissions`) és a modellnek küldött hibalistát a célzott
     kvóta-tételek adják; `QUOTA_OVER_REPAIR_ROUNDS = 1` után a csak-felső-határ hiba nyitott lelet; a célzott (nem lektori) körben a
     válaszkulcs-teszt csak a cserélhető feladatokra fut.
   - `scripts/measure/gyak-kvota-koltseg.mts`: a visszajátszó / becslő (fixture-ből vagy friss élő exportból).
4. Ellenőrzés: egyfájlos tesztek, `npm run check:test`, `tsc`, eslint a módosított fájlokra; lánc → PR → merge → élő próba.
5. Következő lépés: a következő valódi élő gyártások költség-mediánja (cél ≤ 8 USD közelében) — `feladat.py` GYAK-KVOTA-KOLTSEG.

## Eltérés a tervtől
- (nincs)

Állapot: GYAK-KVOTA-KOLTSEG 1/3 egység kész — következő: RED teszt
