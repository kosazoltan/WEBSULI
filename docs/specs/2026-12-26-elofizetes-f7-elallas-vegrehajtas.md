# Előfizetés F7 – elállás és visszatérítés – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-f7-elallas.md · Ág: `elofizetes/f7-elallas`

1. **`shared/billing.ts`:** `withdrawalDeadline`, `refundDeadline`, `past_due → revoked`. **`migrations/0062`, `schema.ts`:** `billing_withdrawals`, `billing_refunds`.
2. **`stripe-client.ts`:** számla fizetései, visszatérítések listája és indítása. **`stripe-webhook.ts`:** `refund.updated`.
3. **`withdrawals.ts`:** adatbázis-műveletek és a teendők futása (elismervény, leállítás, visszatérítés, emlékeztető). **`service.ts`, `runtime.ts`:** bekötés.
4. **`routes.ts`, `withdrawal-admin.ts`:** szülői és admin végpontok. **`FamilyBilling.tsx`, `WithdrawalsCard.tsx`:** felület.
5. **Teszt:** `billing-withdrawal.test.ts` (E1), `billing-withdrawal-db.integration.ts` (E2–E8), `family-billing.spec.ts`, `withdrawals-admin.spec.ts` (E9).
