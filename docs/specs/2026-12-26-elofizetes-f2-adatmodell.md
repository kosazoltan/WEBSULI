# Spec: Előfizetés F2 – csomagok, állapotgép, adatmodell

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „Igen, kikapcsolva”)
> Előfeltétel: S2d (docs/specs/2026-12-26-elofizetes-s2d-szuloi-level.md).

## 1. Cél

Legyen egyetlen hely, amely megmondja: mennyibe kerül egy csomag, milyen állapotban lehet egy előfizetés, és ebből mikor jár hozzáférés.
A fizetési szolgáltató (F3) és a tartalomzár (F1) erre épül.

## 2. NEM cél

- Szolgáltatói hívás, webhook, fizetőoldal, felület, számla. Vásárolni ettől még nem lehet.
- Visszatérítés, elállás, számlasor, saját tananyag kerete: a táblájuk a saját szeletükkel (F6–F8) jön, mert a mezőik a könyvelő és az
  ügyvéd válaszától függenek.

## 3. Érintett területek

- Új: `source/shared/billing.ts`, `source/server/billing/store.ts`, `source/migrations/0058_billing.sql`, tesztek
- Módosul: `source/shared/schema.ts`, `source/scripts/run-learning-db-tests.ts`

## 4. Rögzített döntések

1. Az ár egész forint (bruttó). A Stripe a forintot két tizedessel várja (2 990 Ft = `299000`), a PayPal tizedes nélkül: az átváltás
   egyetlen függvény, oda-vissza tesztelve; a nem egész forintnak megfelelő szolgáltatói összeg hiba.
2. Az árnak változata van; a megrendelés az árat és a változatot is rögzíti.
3. Állapotok: `pending`, `active`, `past_due`, `suspended` (élő), `expired`, `ended`, `revoked` (végállapot). Végállapotból nincs visszatérés.
4. Fiókonként legfeljebb egy élő előfizetés: ezt az adatbázis részleges egyedi indexe őrzi, nem csak a kód.
5. A sikertelen megújítás türelmi ideje 14 nap. A megújítás visszaigazolása késhet: `active` állapotban a hozzáférés az időszak vége után
   még legfeljebb 3 napig él, lemondott előfizetésnél nem.
6. A táblákban gyerekadat nincs. A szülői fiók törlésekor a számlázási sor megmarad, a fiók hivatkozása NULL lesz.
7. Szolgáltatói esemény nyers törzse nem tárolódik.
8. `BILLING_LAUNCH_BLOCKERS`: ami az éles bekapcsolásig hátravan; amíg nem üres, az élesben való bekapcsolás hatástalan.

## 5. Szerződés

```yaml
contract: "saveSubscription – az előfizetés sora a szolgáltató aktuális állapotából"
date: "2026-12-26"
status: "JÓVÁHAGYVA"
preconditions:
  - "accountId: létező billing_accounts sor"
  - "externalId: nem üres, (provider, external_id) egyedi"
  - "periodStart < periodEnd"
postconditions:
  - "a (provider, externalId) sor egyezik a kapott állapottal; új sor csak akkor, ha még nem volt"
  - "past_due állapotban graceUntil ki van töltve, és ismételt mentés nem tolja ki"
invariants:
  - "fiókonként legfeljebb egy élő sor"
  - "végállapotú sor nem változik"
  - "a sor nem kerülhet át másik fiókhoz"
error_contracts:
  - "tiltott állapotváltás -> FORBIDDEN_TRANSITION, írás nélkül"
  - "van másik élő előfizetés -> ALREADY_LIVE, írás nélkül"
  - "a külső azonosító más fióké -> ACCOUNT_MISMATCH, írás nélkül"
behavioral:
  - "idempotens: azonos bemenet ismétlése nem változtat"
derived_tests:
  - "property: véletlen állapotsorok -> végállapotból soha nincs kilépés, élő sorból legfeljebb egy"
  - "integráció: párhuzamos mentés azonos és eltérő azonosítóval"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| A1 | Minden listaárra és 1000 egész összegre forint → szolgáltatói összeg → forint azonos; tört forint hibát ad |
| A2 | Az állapotváltások teljes mátrixa egyezik a 4.3 ponttal |
| A3 | A hozzáférés vége pontosan a határon vált: időszak vége, 3 napos ráhagyás, türelmi idő, lemondás |
| A4 | A migráció kétszer lefut, és oszlopai egyeznek a kódbeli sémával |
| A5 | Párhuzamos mentésnél is egy élő előfizetés marad fiókonként |
| A6 | A szülői fiók törlése után a számlázási sor megmarad, hivatkozás nélkül |
| A7 | A mentés és a visszaállítás az új táblákkal hibátlan |
