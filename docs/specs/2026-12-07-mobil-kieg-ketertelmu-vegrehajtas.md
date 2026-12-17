# MOBIL-KIEG-KETERTELMU — végrehajtás

Terv: docs/specs/2026-12-07-mobil-kieg-ketertelmu.md

## Lépések

1. RED: `source/tests/fill-blank-math.test.ts` (a modul még nincs; gyártási kapu + forrásőr).
2. Kód: `source/shared/fill-blank-math.ts`; bekötés: `shared/try-scoring.ts` (`generatedTryProblems`),
   `client/src/lesson-runtime/blocks/try-blocks.tsx` (`FillBlank`).
3. Ellenőrzés: célzott unit, `npm run check` + `npm run check:test` (a preflight futtatja), eslint a változott fájlokra,
   `git diff --check`, preflight.
4. 0 USD élő felmérés (csak olvasó DB) az érintett publikált leckékről.

## Jegyzet

- Élő mérés: `D:/tmp/mobil-ut/leletek.md` K6; a blokk az élő DB-ből olvasva (lecke `c6e58c75…`, 5. fejezet, 5. blokk).

## Mérés / ellenőrzés (2026-12-07)

- RED: `node --import tsx --test tests/fill-blank-math.test.ts` → ERR_MODULE_NOT_FOUND, fail 1 (a modul még nincs).
- GREEN: ugyanez → 8 pass, 0 fail. Próbahiba (javítás után, visszaállítva): `open` → `wrong` ítélet → az élő-példa teszt bukik;
  a `solved` elfogadás törlése → a hibás-kulcs teszt bukik; a `generatedTryProblems` bekötés kiiktatása → a gyártási kapu
  tesztje bukik.
- Szomszédos unitok: try-scoring 9, text-answer 7, lesson-try-assignment 4, lesson-try-voices 9, lesson-schema 10,
  lesson-card-form 15, lesson-arc 30, lesson-progress-persistence 3, lesson-metrics 11, studio-grounding 21, release-gate 19 —
  mind pass, 0 fail.
- 0 USD élő felmérés (csak olvasó DB, `begin read only`, az osztályozó offline a kimentett blokkokon,
  `D:/tmp/mobilkieg-felmeres.json`): 274 publikált lecke, ebből 33-ban van kiegészítő (39 blokk, mind a legfrissebb
  változatban). Kiszámítható (`solved`) helyet 3 blokk tartalmaz — mindegyik kulcsa egyezik a kiszámított értékkel;
  `open` (alulhatározott, „= ?”) hely 1 blokkban van: **egyetlen érintett lecke** a `c6e58c75…` „Kivonás 10-es átlépéssel -
  3. osztály”, 5. fejezet 5. blokk (`answers: ["12","3"]`). Tartalmi javítás (lecke-javító út, nem élő DB-írás): a 2. hely
  szövege pl. „A tízeseknél: ___ − 8 = 5” (kulcs 13) vagy „3 tízesből kölcsönzés után ___ tízes lesz” (kulcs 13).

## A #903 javítása

1. A source/tests/fill-blank-math.test.ts fájlban reprodukáld a hatványos, előjeles és implicit szorzásos hibákat. Vizsgáld a fordított oldalsorrendet, a helyes kulcsot és a téves részmegoldást.
2. A source/shared/fill-blank-math.ts fájlban ellenőrizd a kifejezés mindkét határát. A meglévő egyszerű és nyitott esetekkel együtt futtasd a source könyvtárban a `node --import tsx --test tests/fill-blank-math.test.ts` parancsot. Elvárt kilépési kód 0.
3. Ismételd meg a helyi kapukat, a független ellenőrzést és a PR helyi eredményének hitelesítését az új fejen.
