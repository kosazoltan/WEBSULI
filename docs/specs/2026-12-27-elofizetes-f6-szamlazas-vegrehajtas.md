# Előfizetés F6 – számlasor, sztornó és vitatott fizetés – végrehajtás

Terv: docs/specs/2026-12-27-elofizetes-f6-szamlazas.md · Ág: `elofizetes/f6-szamlazas`

1. **`migrations/0063`, `schema.ts`:** `billing_documents`, `billing_subscriptions.disputed_at`. **`shared/billing.ts`:** állapotváltások a vitához.
2. **`store.ts`, `withdrawals.ts`:** számlasor a fizetéssel, sztornósor a visszatérítés lezárásával egy utasításban; felfüggesztés.
3. **`documents.ts`:** a számlázó felülete, a sorok feldolgozása. **`config.ts`:** `BILLING_VAT`. **`runtime.ts`:** percenkénti futás.
4. **`service.ts`, `stripe-client.ts`:** vita feldolgozása. **`document-admin.ts`, `BillingDocumentsCard.tsx`:** admin lista, javítás.
5. **Teszt:** `billing-documents-db.integration.ts` (B1–B5, B7, V1, V2), `billing-stripe.test.ts` (B6), `billing-documents-admin.spec.ts`, `family-billing.spec.ts` (B7).
