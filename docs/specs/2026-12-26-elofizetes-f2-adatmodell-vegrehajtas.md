# Előfizetés F2 – adatmodell – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-f2-adatmodell.md · Ág: `elofizetes/f1-f2-tartalomzar` (a `potlas/2026-12-26` ágra épül)

1. **`shared/billing.ts`:** csomaglista, `toProviderAmount` / `fromProviderAmount`, `canTransition`, `stateFromStripe`, `entitlementOf`,
   `BILLING_LAUNCH_BLOCKERS`. Tiszta függvények, óra csak paraméterként.
2. **Séma:** `0058_billing.sql` és `shared/schema.ts`: `billing_accounts`, `billing_orders`, `billing_subscriptions`, `billing_payments`,
   `billing_events`; a tesztkeret a migrációból hozza létre, kétszer.
3. **`server/billing/store.ts`:** `ensureAccount`, `saveSubscription` (a fiók sorának zára alatt), `liveSubscriptionOf(ownerAccountId)`.
4. **Teszt:** `billing.test.ts` (A1–A3), `billing-db.integration.ts` (A4–A7).
5. **Ellenőrzés:** `check`, `check:test`, ESLint, `test:learning-db`, `gate:push`.
