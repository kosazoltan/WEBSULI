# MOBIL-KIEG-KETERTELMU — egyértelmű kiegészítő (fillBlank) feladat: ellenőrzés és gyártási kapu

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás 2026-12-06, lelet K6). Feladat-DB: `MOBIL-KIEG-KETERTELMU`.

## Probléma (mért)

3. o. „Kivonás 10-es átlépéssel” (lecke `c6e58c75…`, publikált), 5. fejezet, `try/fillBlank` blokk (élő DB, csak olvasva):

```json
{"text": "Ha 742 − 586-ot számolunk, először az egyeseknél: ___ − 6 = 6, mert kölcsönöztünk. A tízeseknél: ___ − 8 = ? (itt is kell kölcsönzés!)",
 "answers": ["12", "3"]}
```

- „12, 13” → „Nem stimmel minden — nézd át újra!”; „12, 3” → „Helyes!” (élő próba, `probe8`).
- Az 1. hely egyértelmű: `___ − 6 = 6` → 12. A 2. hely NEM számolható ki: `___ − 8 = ?` — az egyenlőség másik oldala is
  ismeretlen, így a hely értéke a szövegből nem adódik. A kulcs (3) a kölcsönzés ELŐTTI számjegy, a gyerek az 1. hely mintájára a
  kölcsönzés UTÁNI értéket (13; 13 − 8 = 5) írja — ez matematikailag a következetes olvasat, mégis hibát kap.

## Gyökérok

1. **Gyártás:** a szerző modell olyan kiegészítőt írhat, amelyben a hely egy olyan egyenletben áll, amelynek a másik oldala
   „?” (alulhatározott). Sem a séma, sem a gyártás-határ try-követelménye (`generatedTryProblems`) nem vizsgálja a
   kiegészítő helyek egyértelműségét, és azt sem, hogy a kulcs kielégíti-e a hely egyenletét.
2. **Ellenőrző:** a `FillBlank` (try-blocks.tsx) csak a kulcs szövegével vet össze (`textAnswerMatches`); a hely egyenletéből
   kiszámítható érték nem számít — ha a kulcs hibás, a helyes szám is „Nem stimmel”.

## Cél (általános, kódból)

- Új, tiszta modul (`shared/fill-blank-math.ts`): a kiegészítő szöveg minden helyét osztályozza:
  - `solved` — a hely egy egyszerű egyenlet (`a ∘ b = c`, `∘ ∈ + − × · * : / ÷`) egyetlen ismeretlene, minden más tag szám → a
    hely értéke kiszámítható;
  - `open` — a hely egyenletének másik oldala „?” (alulhatározott);
  - `text` — minden más (szöveges hely, több hely egy egyenletben, összetett kifejezés).
- Ellenőrzés (`checkFillBlank`): a hely helyes, ha a kulccsal egyezik (a meglévő `textAnswerMatches` szabály), VAGY `solved`
  helyen a beírt szám értéke egyenlő a kiszámított értékkel. `open` helyen a kulcstól eltérő SZÁM „kétértelmű” ítéletet kap:
  ha minden más hely jó, a gyerek nem „Nem stimmel”-t lát, hanem semleges üzenetet a lecke által várt értékkel
  („Jól számoltál! Ez a hely többféleképpen is érthető — a lecke itt ezt várta: 3.”). Nem szám (pl. „asdf”) továbbra is hiba.
- Gyártási kapu (`generatedTryProblems`, csak az új/megváltozott blokkokra, javító fordulót kap): `fillBlank` blokkban
  (a) `open` hely → hiba („nem számolható ki egyértelműen”); (b) `solved` hely, amelynek kulcsa nem egyezik a kiszámított
  értékkel → hiba. A mentett leckék olvasását (séma) nem szigorítja.

## Nem cél

- Az élő lecke tartalmának javítása (éles DB-írás tilos) — a felmérés listázza az érintett publikált leckéket a lecke-javító
  útnak.
- Összetett (több műveletes) kifejezések, egyenletrendszerek, mértékegységes helyek értékelése.

## Elfogadás

- Unit: `source/tests/fill-blank-math.test.ts` — az élő példa (12/13 → 1. hely jó, 2. hely kétértelmű, nem „Nem stimmel”),
  a `solved` helyen a hibás kulcs mellett a kiszámított érték elfogadása, `= ___` alak, osztás, összetett kifejezés
  kihagyása, nem szám az `open` helyen hiba; `generatedTryProblems("fillBlank", …)` jelzi az `open` helyet és az egyenletnek
  ellentmondó kulcsot; forrásőr: a `FillBlank` a közös ellenőrzőt használja.
- 0 USD élő felmérés (csak olvasó DB): hány publikált lecke hány kiegészítő blokkja érintett (`open` / ellentmondó kulcs).

## A #903 felülvizsgálata

Az egyszerű egyenlet felismerése csak önálló kifejezésnél engedélyezett. Az előjeles hiány, a hatvány, az implicit szorzás, a zárójel, a változó vagy más nem támogatott művelet mellett a megadott kulcs döntsön. A tanulói ellenőrzés és a gyártási kapu azonos döntést hozzon. A bevezető szöveg utáni kettőspont, az egyszerű negatív szám és a nyitott kérdést követő szöveges megjegyzés továbbra is működjön.
