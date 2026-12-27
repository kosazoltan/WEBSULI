# Spec: Előfizetés F6 – számlasor, sztornó és vitatott fizetés

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos: „Igen, a terv ajánlásaival”, 2026-12-26; „folytasd”, 2026-12-27)
> Előfeltétel: F3, F7.

## 1. Cél

Minden befizetéshez pontosan egy számla, minden teljes visszatérítéshez pontosan egy sztornó tartozzon, akkor is, ha a számlázóprogram közben
kiesik. A bankban vitatott fizetés idejére a hozzáférés szüneteljen.

## 2. NEM cél

- **A valódi számlázóprogram bekötése.** A program neve és az áfakezelés a könyvelő döntése; addig a sorok várakoznak, és élesben nincs vásárlás.
- Helyesbítő számla: részleges visszatérítés nálunk nincs.
- Elvesztett vita könyvelése: az admin értesítést kap, a bizonylatról a könyvelő dönt.

## 3. Érintett területek

- Új: `source/server/billing/{documents,document-admin}.ts`, `source/migrations/0063_billing_documents.sql`, `source/client/src/components/BillingDocumentsCard.tsx`, tesztek
- Módosul: `source/shared/{billing,schema}.ts`, `source/server/billing/{config,store,service,withdrawals,stripe-client,routes,runtime}.ts`, `source/server/routes.ts`,
  `source/client/src/{components/FamilyBilling.tsx,hooks/useBilling.ts,pages/admin.tsx}`, `source/.env.example`

## 4. Rögzített döntések

1. A számlasor a fizetéssel azonos utasításban, a sztornósor a visszatérítés lezárásával azonos utasításban jön létre. A vevő neve, címe, a csomag és az
   időszak a fizetéskori állapot szerint rögzül.
2. A számlázó cserélhető: két művelet, keresés saját azonosító alapján és kiállítás. Minden kiállítás előtt keresünk, így elveszett válasz után sincs dupla számla.
3. Az áfakezelés beállítás (`BILLING_VAT`: `27` vagy `AAM`), alapérték nincs. Nélküle vagy számlázó nélkül a sorok várakoznak, és élesben nem indul vásárlás.
4. Végleges hibánál (pl. hibás cím) a sor figyelmet kér: az admin a vevő adatait javíthatja és újraindíthatja. A 24 óránál régebbi kiállítatlan sorról
   egyszer értesítés megy.
5. Sztornó csak kiállított számlához készül; addig vár.
6. Számlázási hiba nem érinti a hozzáférést, a terhelést és a visszatérítést.
7. Bankban vitatott fizetés: az előfizetés `suspended`, nincs hozzáférés. Megnyert vagy lezárt vita után visszaáll. Elvesztett vita után az előfizetés
   azonnal megszűnik. A bank puszta érdeklődése (`warning_*`) csak értesítés.

## 5. Szerződések

```yaml
contract: "issueDocument – számla és sztornó"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "van rögzített fizetés, illetve lezárt teljes visszatérítés; van számlázó és áfabeállítás"
  - "a sor azonosítója egyedi, a számlázó is megkapja; (fizetés, fajta) egyedi (DB unique index)"
postconditions:
  - "a bizonylat végösszege = a fizetett összeg; bizonylatszám és kiállítási idő tárolva"
invariants:
  - "egy fizetéshez legfeljebb egy számla és egy sztornó; sztornó csak kiállított számlához"
  - "gyerekadat nem kerül a bizonylatra"
error_contracts:
  - "átmeneti hiba vagy elveszett válasz -> növekvő várakozás, a következő futás előbb keres"
  - "végleges adathiba vagy eltérő végösszeg -> attention, adminértesítés, nincs önműködő ismétlés"
  - "24 óránál régebbi kiállítatlan sor -> egyszeri adminértesítés"
behavioral:
  - "idempotens, párhuzamos futásnál is"
  - "naplózás: sorazonosító, bizonylatszám, hibakód; név és cím soha"
---
contract: "applyDispute – charge.dispute.created / closed"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "a vita állapotát a szolgáltatótól kérdezzük le; a fizetésből az előfizetés azonosítható"
postconditions:
  - "nyitott vita -> suspended; megnyert / megelőzött / lezárt -> a szolgáltató szerinti állapot; elvesztett -> megszűnt"
error_contracts:
  - "nem azonosítható előfizetés vagy ismeretlen állapot -> adminértesítés, hozzáférés nem változik"
behavioral:
  - "idempotens és sorrendfüggetlen; minden vitáról adminértesítés megy"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| B1 | Ismételt és párhuzamos feldolgozás → fizetésenként egy számlasor, egy kiállított számla |
| B2 | Elveszett válasz után is egy számla |
| B3 | Hibás cím → figyelmet kér; javítás után kiállítva; a hozzáférés végig él |
| B4 | Teljes visszatérítés → egy sztornó, a számla után; véletlen menetben: számlák − sztornók = fizetések − visszatérítések |
| B5 | 24 óra után egy értesítés; számlázó nélkül a sorok várnak |
| B6 | Élesben számlázó és áfabeállítás nélkül nincs vásárlás |
| B7 | Csak admin javíthat és indíthat újra; a szülő a bizonylatszámot látja a fizetéseinél |
| V1 | Nyitott vita → nincs hozzáférés; megnyert → visszaáll; elvesztett → megszűnik; eseménysorrendtől függetlenül |
| V2 | Érdeklődés, ismeretlen fizetés vagy állapot → csak értesítés |
