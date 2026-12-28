# Spec: Előfizetés F16 – a Számlázz.hu bekötése

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-28: a könyvelő válaszának megvalósítása)
> Előfeltétel: F6 (számlasor, cserélhető számlázó). Forrás: docs.szamlazz.hu, Számla Agent.

## 1. Cél

A várakozó számla- és sztornósorokból valódi bizonylat készüljön a Számlázz.hu-ban, és a szülő e-mailben megkapja.

## 2. NEM cél

- Áfakezelés eldöntése a programban: marad a `BILLING_VAT` beállítás.
- Az alanyi mentesség éves értékhatárának figyelése.
- Helyesbítő számla, díjbekérő, nyugta.

## 3. Érintett területek

- Új: `source/server/billing/szamlazz.ts`, `source/tests/billing-szamlazz.test.ts`
- Módosul: `source/server/billing/{config,readiness}.ts`, `source/shared/{billing,legal}.ts`, `source/client/src/components/BillingDocumentsCard.tsx`, `source/.env.example`, tesztek

## 4. Rögzített döntések

1. Éles szerveren csak a `SZAMLAZZ_AGENT_KEY`, azon kívül csak a `SZAMLAZZ_TEST_AGENT_KEY` érvényes: próbafizetésből nem lehet éles számla.
2. A `SZAMLAZZ_PREFIX` külön számlatömböt ad a WebSulinak; nélküle a fiók alapértelmezett tömbje él.
3. A mi azonosítónk külső azonosítóként és (számlánál) rendelésszámként is elmegy. Az első a keresés alapja, a második a szolgáltató saját dupla-védelme.
4. Az ár bruttó. 27%-nál áfa = kerekít(bruttó × 27 / 127), nettó = bruttó − áfa. Alanyi mentesnél nettó = bruttó, áfa 0.
5. Előfizetésnél a teljesítés napja a kiállítás napja, egyszeri vásárlásnál a fizetés napja. A napok budapesti idő szerint értendők.
6. A bizonylat elektronikus számla, a levelet a Számlázz.hu küldi. A sztornó összege nála negatív, nálunk pozitív.
7. Ismeretlen hibakód átmeneti: növekvő várakozással újrapróbáljuk, 24 óra után adminértesítés megy. A biztosan adathibát jelző kódok azonnal figyelmet kérnek.
8. Az éles bekapcsolást továbbra is rögzített akadály tiltja, amíg valódi próbafiókkal nem futott le.

## 5. Szerződések

```yaml
contract: "createSzamlazzInvoicer – find és issue"
date: "2026-12-28"
status: "JÓVÁHAGYVA"
preconditions:
  - "van a környezethez illő Agent kulcs"
postconditions:
  - "issue: bizonylatszám és bruttó végösszeg a szolgáltató válaszából"
  - "find: a külső azonosítóhoz tartozó bizonylat, vagy null, ha a szolgáltató nem ismeri (7-es kód)"
invariants:
  - "a kulcs, a név, a cím és az e-mail-cím soha nem kerül hibaüzenetbe vagy naplóba"
  - "nettó + áfa = bruttó = a fizetett összeg, egész forintban"
error_contracts:
  - "nincs válasz, HTTP-hiba, értelmezhetetlen válasz, belépési, csomag- vagy ismeretlen hibakód -> átmeneti"
  - "57, 71, 152, 259–264 -> végleges"
behavioral:
  - "egy hívás legfeljebb 20 másodperc; az ismétlés a számlasor dolga"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| Z1 | A számla XML-je a szolgáltató elemsorrendjét követi; különleges karakter a névben nem töri el |
| Z2 | 27% és AAM összegei minden árra helyesek, összegük a bruttó |
| Z3 | Sztornó az eredeti számlaszámra, a saját azonosítónkkal; pozitív végösszeggel tér vissza |
| Z4 | Keresés: találat, nem található, hiba |
| Z5 | Végleges és átmeneti hibák szétválnak; titok és vevőadat nincs a hibában |
| Z6 | Élesben próbakulcs, próbán éles kulcs nem köt be számlázót |
| Z7 | Az ellenőrzőlista a kulcsot kéri; az adatkezelési tájékoztató megnevezi a Számlázz.hu üzemeltetőjét |
