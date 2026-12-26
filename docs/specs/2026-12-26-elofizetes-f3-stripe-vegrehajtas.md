# Előfizetés F3 – Stripe-fizetés – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-f3-stripe.md · Ág: `elofizetes/f3-f8-fizetes` (az `elofizetes/f1-f2-tartalomzar` ágra épül)

1. **`config.ts`:** `stripeConfig(env)` (kulcs, titok, mód), `billingEnabled(env)`. **`stripe-client.ts`:** űrlapkódolás, változat, hibatípus.
2. **`0060_billing_checkout.sql`:** `billing_orders.checkout_id`. **`store.ts`:** megrendelés, fizetés, eseménysor, zár, gazdátlan fiókok.
3. **`service.ts`:** `startCheckout`, `syncSubscription`, `syncInvoice`, `processEvents`, `reconcile`, `setCancel`, `cardUpdateUrl`.
4. **`stripe-webhook.ts`:** aláírás, a JSON-feldolgozó előtt bekötve. **`routes.ts`:** a szülő végpontjai. Óránkénti és percenkénti futás.
5. **`scripts/stripe-prices.ts`:** a négy ár létrehozása, ismételhetően (a tulajdonos futtatja a próba-, majd az éles fiókon).
6. **Teszt:** `billing-stripe.test.ts` (P4, P8, kliens), `billing-stripe-db.integration.ts` (P1–P3, P5–P7, P9, P10) Stripe-utánzattal.
7. **Ellenőrzés:** `check`, `check:test`, ESLint, `test:learning-db`, `gate:push`.
