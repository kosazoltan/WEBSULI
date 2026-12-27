# Spec: Előfizetés F12 – saját tananyag egyszeri vásárlása

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (árak: tulajdonos, 2026-12-26; keret és elállás: a fizetési terv ajánlásai, tulajdonos, 2026-12-26 este)
> Előfeltétel: F3, F6, F7, F8.

## 1. Cél

A VIP előfizető szülő a havi egy saját tananyag mellé továbbiakat vehessen: 1 darabot 4 990 Ft-ért vagy 3 darabot 12 990 Ft-ért, egyszeri fizetéssel.

## 2. NEM cél

- Csomagváltás Alapról VIP-re. PayPal. Vásárlás Alap csomaggal vagy előfizetés nélkül.
- Részben felhasznált hármas csomag visszatérítése a felületen: e-mailben megy, az admin a Stripe felületén rendezi.

## 3. Érintett területek

- Új: `source/migrations/0065_billing_purchases.sql`, `source/client/src/components/{CheckoutParts,OwnMaterialPurchase}.tsx`, `source/tests/billing-purchase-db.integration.ts`
- Módosul: `source/shared/{billing,schema,legal}.ts`, `source/server/billing/{service,store,routes,withdrawals,documents,mails,stripe-client,runtime}.ts`,
  `source/server/own-materials/store.ts`, `source/client/src/components/{FamilyBilling,OwnMaterials,WithdrawalsCard}.tsx`,
  `source/client/src/hooks/useBilling.ts`, `source/scripts/{stripe-prices,run-learning-db-tests,learning-db-parallel}.ts`, tesztek

## 4. Rögzített döntések

1. Csak élő VIP csomag mellett vásárolható. A megvett keret a VIP megszűnése után is használható.
2. A keret a fizetéstől 12 hónapig él. Darabonként egy sor; a leghamarabb lejáró fogy először, így a havi VIP-keret a vásárolt előtt.
3. A fizetés egyszeri: a Stripe nem ment el kártyát hozzá, és nem újul meg. Jóváírás csak a Stripe-tól lekért, kifizetett állapotra.
4. **Elállás** a fizetéstől számított 14 napig, a teljes árra, amíg a vásárlásból egyetlen kérés sincs beküldve. A sorra váró kérés visszavonható, utána
   elállhat. A megkezdett készítés utáni szabályt ügyvéd erősítse meg. A visszatérítés útja az F7-é: admin hagyja jóvá.
5. Elállás és bankkártyás vita alatt a keret nem használható; megnyert vita után újra igen.
6. A vásárlást levél igazolja vissza. Számla és sztornó az F6 útján készül.
7. Ha a fizetéskor már nincs családi fiók, a pénz rögzül, és az admin értesítést kap, hogy vissza kell adni.

## 5. Szerződések

```yaml
contract: "startCheckout – egyszeri vásárlás (POST /api/player/billing/checkout, sajat_1 / sajat_3)"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "az F3 összes előfeltétele, és élő VIP hozzáférés"
postconditions:
  - "egy megrendelés és egy egyszeri fizetőoldal; keret nem változik"
error_contracts:
  - "nincs élő VIP -> 409 VIP_ONLY"
  - "a fiók előző egyszeri fizetése közben teljesült -> 409 JUST_PAID, új fizetőoldal nem indul"
behavioral:
  - "idempotens: azonos kulcs ugyanazt a fizetőoldalt adja"
---
contract: "applyPurchase – kifizetett egyszeri vásárlás átvezetése"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "a fizetőoldal a Stripe szerint teljesült és kifizetett, a megrendelés a miénk"
postconditions:
  - "egy fizetés, egy számlasor, pontosan 1 vagy 3 egység; a megrendelés lezárva"
invariants:
  - "ismételt, párhuzamos vagy megszakadt feldolgozás sem ír jóvá többet"
error_contracts:
  - "teljesült, de még nem kifizetett -> nincs írás, az óránkénti egyeztetés folytatja"
  - "tört összeg vagy más pénznem -> félretéve, adminértesítés"
---
contract: "withdrawPurchase – POST /api/player/billing/withdraw-purchase"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "belépett szülő saját, kifizetett vásárlása; most < határidő; egyetlen egysége sincs kéréshez kötve"
postconditions:
  - "vásárlásonként pontosan egy nyilatkozat; a keret azonnal nem használható; elismervény megy"
invariants:
  - "az előfizetést nem érinti"
error_contracts:
  - "más vásárlása, vitatott vagy nem kifizetett -> 409 NO_PURCHASE; már kértek belőle -> 409 PURCHASE_USED; határidőn túl -> 409 WITHDRAWAL_EXPIRED"
behavioral:
  - "a beküldéssel a család zára alatt sorosodik: vagy a kérés, vagy az elállás érvényesül"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| V1 | VIP nélkül és Alap csomaggal 409; VIP-nél a fizetőoldal egyszeri, az ára a lista ára; gyerekadat nem megy ki |
| V2 | Ismételt, párhuzamos események és egyeztetés → egy fizetés, egy számlasor, 1 vagy 3 egység, egy levél |
| V3 | A visszatérés önmagában nem ad keretet; kifizetetlen, lejárt fizetőoldal sem |
| V4 | A havi keret fogy előbb; a vásárolt 12 hónapig és a VIP vége után is él |
| V5 | Elállás: a keret azonnal zárt, az előfizetés él, a teljes ár jóváhagyás után visszamegy, sztornósor készül; felhasznált vásárlásnál nem; más családé nem |
| V6 | Párhuzamos beküldés és elállás → pontosan az egyik érvényesül |
| V7 | Vita alatt a keret zárt, megnyert vita után nyitott |
| V8 | Felület: ár és egyszeri jelleg egyértelmű, három nyilatkozat, köszönő üzenet, elállás; 360 képponton is |
