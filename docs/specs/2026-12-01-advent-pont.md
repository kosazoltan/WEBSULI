# ADVENT-PONT — pontgyűjtés, gratulálás és kis ajándék az adventi naptárban

Forrás: tulajdonosi kérés 2026-12-01 (inbox #271, feladat-DB `ADVENT-PONT`, szelet `ADVENT-PONT-A`). Alap: `2026-11-18-adventi-naptar.md`.

## Szándék
A tanuló élményként gyűjtsön: a jó megfejtés azonnal ünnepelt pillanat legyen, a már megfejtett ablak ne kérdezzen újra, hanem
emlékeztessen a sikerre; a gyűjtött pont látható és a 100 pont egy kis meglepetést ad. A meglévő 95%-os záró szabály
(`ADVENT_GIFT_MESSAGE`, „kérj ajándékot apukádtól”) VÁLTOZATLAN, a 100 pontos ajándék ezt kiegészíti.

## Követelmények
- P1 Jó megfejtéskor (a most rögzített helyes válasznál) a visszajelzésben gyerekbarát gratuláló animáció: csillag-/hópehelyszórás,
  dicsérő felirat és „+10 pont”. Csökkentett mozgásnál (`prefers-reduced-motion`) nincs futó animáció, csak a felirat.
- P2 Megoldott (`solved`) ablakra koppintva NEM a kérdés nyílik (nincs `/open` kérés), hanem a dicsérő nézet: a nap képe, dicséret,
  „+10 pont”, az eddigi pontszám. Javítható (`repairable`), hibás (`failed`) és zárt ablak viselkedése változatlan.
- P3 Pont: minden megoldott ablak 10 pont (javítással megoldott is; első próbás bónusz NINCS). A szezon ÖSSZES körének megoldott
  ablakai számítanak (új kör kérésekor a pont nem vész el). A pontot a SZERVER számolja a tárolt próbákból
  (`AdventState.points`, `AdventAnswerResult.points`), kliensállapot nem forrás. Nincs DB-séma-változás, nincs migráció.
- P4 A pontsáv a naptár fejléce alatt: „⭐ 70 / 100 pont az ajándékig” haladássávval; 100 pont felett „⭐ 120 pont” + ajándék-gomb.
- P5 100 pontnál (10 megoldott ablak) „Adventi csillag” digitális ajándék: egyszeri meglepetés-animáció (ajándékdoboz kinyílik), a
  jelvény a tanuló keresztnevével (ha van) és dátummal, nyomtatható mini-oklevélként. Utána a pontsáv ajándék-gombjával bármikor
  újra megnyitható, de a meglepetés-animáció nem ismétlődik kényszeresen (eszközönként egyszer, `localStorage`, szezon szerint).
- P6 A meglévő elérhetőségi szabályok érvényesek: ≥ 48 px célok, ≥ 12 px betű, nincs oldalgörgetés 360–1366 px-en, fókusz-visszaadás.

## Kívül esik
Pontbolt, rangsor, új jelvényrendszer, szerveroldali „ajándék megnézve” jelző, e-mail.

## Elfogadás
- e2e: jó válasz → `advent-celebrate` látható, pontsáv 10; megoldott ablak újranyitása → nincs `advent-question`, van `advent-praise`;
  10 megoldott → ajándék egyszer megjelenik, újratöltés után a gombbal elérhető, a meglepetés nem nyílik magától újra.
- Szerverteszt: a pont a tárolt próbákból, körökön át összegezve (javított = 10, hibás / javítható = 0).
- Képernyőkép 1366 és 390 px (előtte / utána) a PR-leírásban.
