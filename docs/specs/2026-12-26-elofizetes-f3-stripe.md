# Spec: Előfizetés F3 – Stripe-fizetés, szerveroldal

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26 este: „Igen, a terv ajánlásaival”)
> Előfeltétel: F1, F2. Felület: F4. Számla: F6. Elállás és visszatérítés: F7.

## 1. Cél

A szülő a Stripe fizetőoldalán előfizethessen, és a hozzáférést kizárólag a Stripe által igazolt állapot adja meg.

## 2. NEM cél

- Felület, levelek a szülőnek, számla, visszatérítés, egyszeri vásárlás (F8), PayPal.
- **Csomagváltás.** A Stripe az időarányos különbözetet fillérre számolja; hogy ebből mikor lesz egész forint, csak próbafiókkal igazolható.
- Éles bekapcsolás: a `BILLING_LAUNCH_BLOCKERS` nem üres.

## 3. Érintett területek

- Új: `source/server/billing/{stripe-client,stripe-webhook,service,routes,config}.ts`, `source/migrations/0060_billing_checkout.sql`,
  `source/scripts/stripe-prices.ts`, tesztek
- Módosul: `source/server/billing/store.ts`, `source/shared/{billing,schema}.ts`, `source/server/{index,routes}.ts`,
  `source/server/player/{account-store,family-routes}.ts`

## 4. Rögzített döntések

1. Nincs új függőség: vékony kliens, rögzített `Stripe-Version` (`2026-12-16.endive`), 15 mp időkorlát.
2. `BILLING_ENABLED` alapból KI, és csak az ÚJ vásárlást zárja. A webhook, a lemondás és az egyeztetés a kulcs meglétéig fut.
3. Éles kulcs csak éles szerveren, próbakulcs csak azon kívül él; eltérésnél a fizetés egésze ki van kapcsolva.
4. Az ár a Stripe-ban `lookup_key`-jel áll; fizetés előtt összeg, pénznem és időszak összevetve a saját listával.
5. Az esemény tartalmából csak az azonosító számít; az állapotot mindig a Stripe-tól kérdezzük le, előfizetésenként zár alatt.
6. Nyitott fizetőoldalból fiókonként egy élhet: új indítása előtt a régit lezárjuk. Ha mégis két előfizetés jön létre, a másodikat a
   rendszer azonnal lemondja, és az admin értesítést kap (a pénzt vissza kell adni).
7. Törölt fiók előfizetését a rendszer lemondja; ha a hívás hibás, az óránkénti egyeztetés pótolja. Tiltott fiók előfizetése az időszak végén megszűnik.
8. Fióktörléskor fizetés nélküli számlázási adat nem marad meg; fizetésnél a bizonylatőrzés miatt igen.
9. A Stripe a szülő nevét, címét és e-mail-címét kapja meg. Gyerekadatot soha.
10. Eltérő összegű, de kifizetett tétel (pl. a Stripe-felületen adott kedvezmény) a valódi összeggel rögzül, és az admin értesítést kap.

## 5. Szerződések

```yaml
contract: "startCheckout – POST /api/player/billing/checkout"
date: "2026-12-26"
status: "JÓVÁHAGYVA"
preconditions:
  - "belépett, nem tiltott szülői fiók, saját családdal; gyerek eszközjele nem elég"
  - "product: a shared/billing.ts előfizetéses eleme; összeget a kliens nem küldhet"
  - "számlázási név és cím: nem üres, hosszkorlátos; magyar cím, négyjegyű irányítószám"
  - "terms, immediateStart, withdrawalNotice: mindhárom literal true"
  - "idempotencyKey: kötelező UUID, egyedi (DB unique constraint)"
postconditions:
  - "pontosan egy billing_orders sor létezik a kulcshoz, az ár- és szövegváltozattal és a nyilatkozatok idejével"
  - "a fizetőoldal ára = a lista ára (Stripe: ár * 100)"
  - "a fiók korábbi nyitott fizetőoldala lezárva"
invariants:
  - "hozzáférés NEM változik"
  - "gyerekadat nem hagyja el a rendszert"
error_contracts:
  - "kapcsoló KI -> 404; nincs belépés -> 401; tiltott -> 403"
  - "hiányzó nyilatkozat -> 400 CONSENT_REQUIRED; hibás cím -> 400 BAD_ADDRESS"
  - "nincs család -> 409 NO_FAMILY; élő előfizetés -> 409 ALREADY_SUBSCRIBED"
  - "azonos kulcs más kéréssel vagy lezárt megrendeléssel -> 409 KEY_REUSED"
  - "a szolgáltatói ár eltér -> 503 PRICE_MISMATCH, adminértesítés"
  - "a szolgáltató nem érhető el -> 502 PROVIDER_UNAVAILABLE; azonos kulccsal újrapróbálható"
behavioral:
  - "idempotens: azonos kulcs ugyanazt a fizetőoldalt adja, párhuzamosan is"
  - "naplózás: megrendelés-azonosító és eredmény; név, cím, e-mail soha"
---
contract: "applyPaymentEvent – POST /api/webhooks/stripe és a pótló feldolgozás"
date: "2026-12-26"
status: "JÓVÁHAGYVA"
preconditions:
  - "érvényes aláírás a nyers törzsön, időeltérés <= 300 mp"
  - "az esemény livemode jelzése egyezik a kulcs módjával"
postconditions:
  - "az előfizetés sora egyezik a szolgáltató AKTUÁLIS állapotával"
  - "kifizetett tételenként pontosan egy billing_payments sor"
  - "processed_at kitöltve; hibánál attempts nőtt és van következő próba"
invariants:
  - "hozzáférést kizárólag a szolgáltatótól lekért állapot ad"
  - "végállapotból nincs visszalépés; fiókonként egy élő előfizetés"
error_contracts:
  - "hiányzó titok vagy kulcs -> 503; hibás aláírás -> 401; lejárt időbélyeg -> 400; mind írás nélkül"
  - "ismert eseményazonosító -> 200, mellékhatás nélkül"
  - "ismeretlen vevő, csomag, állapot vagy tört összeg -> félretéve hibakóddal, adminértesítés, hozzáférés nem változik"
  - "a szolgáltató nem érhető el -> növekvő várakozás, 12 próba után félretéve, adminértesítés"
  - "adatbázishiba a mentésnél -> 500 (a szolgáltató újraküldi)"
behavioral:
  - "idempotens és sorrendfüggetlen"
  - "naplózás: eseményazonosító, típus, eredmény; nyers törzs soha"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| P1 | 20 párhuzamos indítás azonos kulccsal → egy megrendelés, egy fizetőoldal |
| P2 | A visszatérés önmagában nem ad hozzáférést; a feldolgozott esemény igen |
| P3 | Események bármilyen sorrendben, ismételve → ugyanaz a végállapot, tételenként egy fizetés |
| P4 | Módosított törzs, rossz titok, lejárt időbélyeg, rossz mód → nincs írás |
| P5 | Kimaradt webhookot az egyeztetés pótol (előfizetés és fizetés) |
| P6 | Második előfizetés → lemondva, adminértesítés, a hozzáférés az elsőé |
| P7 | Törölt fiókot nem terhelünk, akkor sem, ha a törléskor a Stripe elérhetetlen |
| P8 | Eltérő ár, pénznem vagy időszak → nincs fizetőoldal |
| P9 | A szolgáltatónak küldött egyetlen kérésben sincs gyereknév, évfolyam, tanulóazonosító |
| P10 | Minden hibaág a szerződés szerinti választ adja |
