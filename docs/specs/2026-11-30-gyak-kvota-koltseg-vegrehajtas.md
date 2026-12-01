Terv: `docs/specs/2026-11-30-gyak-kvota-koltseg.md`

# Végrehajtás — GYAK-KVOTA-KOLTSEG: célzott kvóta-javítás, felső határ körkorlátja, olcsóbb bank-javító kör

1. Docs (ez + a terv) — a mért számokkal (állomás-mediánok, a 187 bukott kísérlet okai).
2. RED teszt-commit:
   - `tests/practice-quota-targeted.test.ts`: `practiceQuotaRepairIssues` (sáv felett / alatt / belül, fogalmankénti kötelem),
     `targetedQuotaIssues` (csomagszintű → tétel-szintű csere; kijelölhetetlen bank hibája marad), a szerződéssor felidézési
     darabszáma; a banképítő (`buildLessonExperience`, `STUDIO_PRACTICE_QUOTA=on`, rögzített fixture-csomag, mindig sáv feletti
     válasz = az élő 6./7. fejezet visszajátszása): 2. hívás JAVÍTÁSI MÓD, legfeljebb 2 hívás, a csomag átmegy; a válaszkulcs-teszt
     tartalom szerint gyorsítótáras (a célzott körben csak a megváltozott feladat fut újra).
   - `tests/gyak-kvota-koltseg.test.ts`: a rögzített élő bukássor (`scripts/measure/fixtures/gyak-kvota-koltseg.json`)
     visszajátszása: 58 elmaradó / 116 célzott / 13 változatlan kör, becsült medián 13,0 → 11,2–11,5 USD.
3. Kód:
   - `shared/practice-policy.ts`: `practiceQuotaRepairIssues`, `targetedQuotaIssues`, `isPracticeQuotaOverOnly`, a
     `practiceQuotaLine` felidézési darabszáma.
   - `server/studio/experience-builder.ts`: a javító kör tervét (`repairPermissions`) és a modellnek küldött hibalistát a célzott
     kvóta-tételek adják; `QUOTA_OVER_REPAIR_ROUNDS = 1` után a csak-felső-határ hiba nyitott lelet; a válaszkulcs-teszt
     tartalom szerinti gyorsítótára (a változatlan feladat nem fut újra); a modell a kvóta-sort is látja (indok), a jogosultságot a célzott lista adja.
   - `scripts/measure/gyak-kvota-koltseg.mts`: a visszajátszó / becslő (fixture-ből vagy friss élő exportból).
4. Ellenőrzés: egyfájlos tesztek, `npm run check:test`, `tsc`, eslint a módosított fájlokra; lánc → PR → merge → élő próba.
5. Következő lépés: a következő valódi élő gyártások költség-mediánja (cél ≤ 8 USD közelében) — `feladat.py` GYAK-KVOTA-KOLTSEG.

## Eltérés a tervtől
- A válaszkulcs-teszt szűkítése nem a `repairAllowed` listára, hanem tartalom szerinti gyorsítótárral (azonos feladat → azonos
  esetek): így az előző körben NEM tesztelt (más hiba miatt kihagyott) feladat is lefut, és a kalibrált rubrika sem fut újra.

Állapot: GYAK-KVOTA-KOLTSEG 3/3 egység kész — következő: kapulánc, PR, merge, élő próba
