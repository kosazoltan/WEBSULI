# Előfizetés F4–F5 – szülői fizetési oldal és levelek – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md · Ág: `elofizetes/f3-f8-fizetes` (az F3 után)

1. **`shared/billing.ts`:** `SELLABLE_PRODUCTS`; az indulási akadályok közül a kész tétel törlése.
2. **`0061_billing_mails.sql`**, `store.ts`: `mailCandidates`, `claimMail`, `mailSent`, `forgetCancelMails`.
3. **`mails.ts`:** `dueMail` (tiszta, melyik levél esedékes), `buildBillingMail`; `service.ts` `sendMails`; `runtime.ts` percenként.
4. **Kliens:** `useBilling.ts`, `FamilyBilling.tsx`, bekötés a `Family.tsx`-be.
5. **Teszt:** `billing-mails.test.ts`, `billing-stripe-db.integration.ts` (L1–L4), `family-billing.spec.ts` (S1–S6).
6. **Ellenőrzés:** `check`, `check:test`, ESLint, `test:learning-db`, böngészős tesztek, `gate:push`.
