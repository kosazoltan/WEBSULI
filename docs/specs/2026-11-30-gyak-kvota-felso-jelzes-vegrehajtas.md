Terv: `docs/specs/2026-11-30-gyak-kvota-felso-jelzes.md`

# Végrehajtás — GYAK-KVOTA-FELSO-JELZES: felső határ jelzés, pontos alkalmazás-kritérium

1. Docs (ez + a terv).
2. RED teszt-commit: `tests/gyak-kvota-felso-jelzes.test.ts` (élő félreosztályozott kérdések, megtartott alkalmazások, 75–85% /
   85% fölött / alsó határ, egész határ 17/20, `practice_high`, szerződéssor, gyártás 1 hívással + `practice-quota-high`,
   visszajátszás `jelzes` szabállyal); `tests/practice-quota-targeted.test.ts` szerződéssor-állítása az új szövegre.
3. Kód: `shared/practice-policy.ts`, `server/studio/experience-builder.ts`, `scripts/measure/gyak-kvota-koltseg.mts` + fixture.
4. Ellenőrzés: egyfájlos tesztek, `npm run check:test`, `tsc`, eslint, no-lookbehind-client (a `shared/` modul a kliensbe is
   kerül — csak előretekintés: `(?! hiányzik| jelzi)`, `(?![a-z])`); lánc → PR → merge → élő próba.

## Visszajátszás (`node --import tsx scripts/measure/gyak-kvota-koltseg.mts`, 11-27…11-29, 10 lecke)
| szabály | körök (elmarad / célzott / változatlan) | becsült lecke-medián (célzott kimenet 30% / 50%) |
|---|---|---|
| #631 után, mért | — | 13,00 USD |
| #715 | 58 / 116 / 13 | 11,17 / 11,51 USD |
| felső határ jelzés (1) | 89 / 85 / 13 | 10,59 / 10,92 USD |
| (1) + pontos kritérium, pesszimista (+0,40 / +0,48 USD/lecke) | — | 10,99 / 11,39 USD |

A pesszimista változat feltételezi, hogy a modell nem igazodik az új szerződéssorhoz, és a 60% alá kerülő kvízbank (22 / 90)
mindegyike egy célzott alsó-határ kört kap. A 85% fölötti feladatbankok (3/3, 7/6, 8/7 …) javító köre a döntés szerint marad —
ez a fennmaradó célzott körök zöme.

## Eltérés a tervtől
- Az alkalmazó / címke nélküli kérdésnél a megadott esetről döntés („Ha …, akkor mi igaz?”) is alkalmazás lett (élő: 74 →
  25 „bizonytalan” apply-kérdés) — a döntés („keep correct application items counted”) része; a felidéző címkéjű „Ha …” kérdés
  szabály-felidézés marad.
- Review #720: a recall-címkénél is alkalmazás az alakválasztás új mondatban (hiányos mondat, az opciók ugyanannak a szónak
  alakjai: ment / megy / menni; „Egészítsd ki az új mondatot: …”) és a leírt változás következménye („Az alap marad, a magasság
  a kétszeresére nő. Hogyan változik a terület?”). Az élő mérés (14 recall-„alkalmazás”, 22 / 90 alá kerülő bank) nem változott.

Állapot: GYAK-KVOTA-KOLTSEG felső-jelzés 3/3 egység kész — következő: kapulánc, PR, merge, élő próba
