# Spec: Előfizetés F4–F5 – szülői fizetési oldal és levelek

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26 este: „Igen, a terv ajánlásaival”)
> Előfeltétel: F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md).

## 1. Cél

A szülő a `/csalad` oldalon előfizessen, lássa az előfizetése állapotát, kártyát cseréljen és lemondjon; a sikertelen fizetésről és a
megújulásról időben levelet kapjon.

## 2. NEM cél

- Csomagváltás (F3 2. pont), számla, elállás és visszatérítés, a végleges jogi szövegek oldala.
- VIP és saját tananyag vásárlása: a feltöltés és a családon belüli láthatóság szelete előtt nincs mit adni érte. Az oldal „hamarosan” jelzi.

## 3. Érintett területek

- Új: `source/client/src/components/FamilyBilling.tsx`, `source/client/src/hooks/useBilling.ts`, `source/server/billing/mails.ts`,
  `source/migrations/0061_billing_mails.sql`, tesztek
- Módosul: `source/client/src/pages/Family.tsx`, `source/shared/{billing,schema}.ts`, `source/server/billing/{service,store,routes,runtime}.ts`,
  `source/server/resend.ts`

## 4. Rögzített döntések

1. A megrendelés előtt egy helyen látszik: csomag, bruttó ár, időszak, automatikus megújulás, a lemondás módja. A gomb felirata:
   „Fizetési kötelezettséggel járó megrendelés”. A három nyilatkozat előre nincs bejelölve.
2. Lemondás: két kattintás, indoklás nélkül; az időszak végéig visszavonható.
3. A fizetés utáni oldal a szervert kérdezi; a címsor tartalma semmit nem ad.
4. A `SELLABLE_PRODUCTS` listán kívüli csomagra a szerver sem indít fizetést.
5. A levelek az adatbázis állapotából következnek, nem az eseményekből: kimaradt futás után is kimennek, de egy szakaszhoz egy levél megy.
   Fajták: előfizetés visszaigazolása; sikertelen fizetés (azonnal, a türelmi idő 7. és 13. napján); lemondás; éves megújulás előtt 14 nappal.
6. Sikertelen fizetésnél a levél gombja a Stripe fizetőoldala (ott kártya cserélhető és a banki jóváhagyás is megadható); ha nincs, a `/csalad`.
7. Levélben és naplóban gyerekadat nincs; a naplóba a cím sem kerül. Törölt vagy tiltott fióknak nem megy levél.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| S1 | Kikapcsolt fizetésnél, előfizetés nélkül az oldal a mai; élő előfizetésnél kikapcsolva is kezelhető |
| S2 | A gomb csak a három nyilatkozattal és kitöltött címmel él; a kérésben ár nincs |
| S3 | Azonos űrlap ismételt küldése azonos, módosított űrlapé új ismétlésvédő kulccsal megy |
| S4 | Visszatérés után „feldolgozás alatt”, majd az előfizetés; megszakításnál nincs terhelés-üzenet |
| S5 | Lemondás legfeljebb két kattintás, visszavonható |
| S6 | 360 képponton nincs vízszintes görgetés, minden vezérlő legalább 44 képpont, billentyűzettel is használható |
| L1 | Szakaszonként egy levél, ismételt és párhuzamos futásnál is; kimaradt napok után csak a legfrissebb szakaszé |
| L2 | Sikertelen küldés újrapróbálódik, siker után nem ismétlődik |
| L3 | Lemondás → visszavonás → újabb lemondás: két visszaigazolás |
| L4 | Az éves emlékeztető a megújulás előtti 14 napban megy, havinál és lemondottnál nem |
