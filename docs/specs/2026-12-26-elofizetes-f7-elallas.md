# Spec: Előfizetés F7 – elállás és visszatérítés

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26 este: „Elállás és visszatérítés”)
> Előfeltétel: F3, F4, F5. A bizonylatok (sztornó) F6-ban készülnek.

## 1. Cél

A szülő az előfizetés első 14 napjában online elállhasson, azonnal elismervényt kapjon, és a teljes összeget admin jóváhagyása után visszakapja.

## 2. NEM cél

- Végleges jogi szöveg (ügyvéd). Sztornó számla (F6). Részleges vagy méltányossági visszatérítés (a Stripe felületén).
- Vitatott fizetés automatikus felfüggesztése: az admin továbbra is értesítést kap.
- Törölt fiók elállása online: ez e-mailben megy, az admin a Stripe felületén téríti vissza.

## 3. Érintett területek

- Új: `source/server/billing/{withdrawals,withdrawal-admin}.ts`, `source/migrations/0062_billing_withdrawals.sql`, `source/client/src/components/WithdrawalsCard.tsx`, tesztek
- Módosul: `source/shared/{billing,schema}.ts`, `source/server/billing/{store,service,stripe-client,stripe-webhook,routes,mails,runtime}.ts`, `source/server/routes.ts`,
  `source/client/src/components/FamilyBilling.tsx`, `source/client/src/hooks/useBilling.ts`, `source/client/src/pages/admin.tsx`

## 4. Rögzített döntések

1. Teljes visszatérítés jár, indoklás nélkül; a „megkezdett szolgáltatás” kivételével nem élünk (tulajdonosi döntés).
2. Határidő: a szerződéskötés utáni 14. nap vége, magyar idő szerint. Ha az nem munkanap, a következő munkanap vége (1182/71/EGK rendelet; ügyvéd erősítse meg).
   A benyújtás ideje számít.
3. Az elállás nem lemondás: külön gomb „Elállás a szerződéstől”, majd „Elállás megerősítése”. A `BILLING_ENABLED` nem zárja.
4. A nyilatkozat akkor is érvényes és rögzül, ha a Stripe vagy a levelezés nem érhető el; a teendőket percenkénti futás pótolja.
5. Elálláskor az előfizetés azonnal megszűnik a Stripe-ban, az állapota `revoked`, a hozzáférés véget ér. A pénz jóváhagyás után megy.
6. Visszatérítés csak az eredeti fizetésre, a Stripe-ban még vissza nem térített részre. A Stripe felületén közben visszaadott összeg beleszámít.
7. Meghiúsult visszatérítést a rendszer nem ismétel magától: az admin értesítést kap, és újra jóváhagyhatja.
8. Jóváhagyás nélkül a 7. napon, majd kétnaponta emlékeztető megy az adminnak. A visszatérítés határideje 14 nap.

## 5. Szerződések

```yaml
contract: "withdraw – POST /api/player/billing/withdraw"
date: "2026-12-26"
status: "JÓVÁHAGYVA"
preconditions:
  - "belépett szülő saját, élő (active / past_due) előfizetése; most < határidő"
  - "name: nem üres, hosszkorlátos; confirm: literal true"
postconditions:
  - "előfizetésenként pontosan egy billing_withdrawals sor a beérkezés idejével"
  - "elismervény dátummal, időponttal; az ismétlődő terhelés leállt; állapot revoked"
error_contracts:
  - "határidőn túl -> 409 WITHDRAWAL_EXPIRED, írás nélkül"
  - "nincs élő előfizetés -> 409 NO_SUBSCRIPTION; hiányos kérés -> 400 BAD_REQUEST"
behavioral:
  - "idempotens: ismételt beküldés ugyanazt a nyilatkozatot adja"
  - "naplózás: azonosító és eredmény; név, e-mail soha"
---
contract: "refund – POST /api/admin/withdrawals/:id/approve"
date: "2026-12-26"
status: "JÓVÁHAGYVA"
preconditions:
  - "admin; a nyilatkozat létezik, nincs visszatérítve, és nincs folyamatban jóváhagyott visszatérítés"
postconditions:
  - "rögzül a jóváhagyó és az idő; a teljes befizetés visszatérítése elindult"
  - "billing_refunds soronként a szolgáltató állapotával; teljes sikernél refunded_at és levél a szülőnek"
invariants:
  - "az összes visszatérítés soha nem haladja meg a fizetést"
error_contracts:
  - "ismeretlen -> 404; már jóváhagyott vagy visszatérített -> 409"
  - "a szolgáltató elutasítja -> failed_at, adminértesítés; a nyilatkozat érvényes marad"
  - "a szolgáltató nem érhető el -> növekvő várakozással újra"
behavioral:
  - "idempotens: párhuzamos jóváhagyás -> egy visszatérítés"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| E1 | A 14. nap utolsó pillanatában elfogadott, utána nem; óraátállításkor és ünnepnapon is |
| E2 | Elállás után nincs hozzáférés és nincs terhelés; elismervény dátummal és időponttal; ismétlésre egy sor, egy levél |
| E3 | Elérhetetlen Stripe vagy levelezés mellett is rögzül, és a következő futás pótolja a hátralévőt |
| E4 | 20 párhuzamos jóváhagyás → egy visszatérítés, a teljes összegre |
| E5 | A Stripe felületén már visszaadott rész beleszámít; soha nem megy vissza több a befizetettnél |
| E6 | Meghiúsult visszatérítés → értesítés, nincs önműködő ismétlés, újra jóváhagyható |
| E7 | Más család nem érinthető; az admin végpontok csak adminnak |
| E8 | 7. napi emlékeztető; kikapcsolt vásárlásnál is működik az elállás |
| E9 | Felület: két külön gomb, két lépés, beérkezés ideje és visszatérítési határidő látszik; 360 képponton is |
