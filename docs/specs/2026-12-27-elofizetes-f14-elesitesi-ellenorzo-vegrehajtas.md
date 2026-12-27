# Előfizetés F14 – végrehajtás

Terv: docs/specs/2026-12-27-elofizetes-f14-elesitesi-ellenorzo.md · Ág: `elofizetes/f14-elesitesi-ellenorzo`

1. **`server/billing/readiness.ts`:** a tények összegyűjtése és a lista; végpont a `routes.ts`-ben az admin fizetési végpontok mellett.
2. **`client/src/components/BillingReadinessCard.tsx`:** kártya az admin „Szülői összesítő” fül tetején.
3. **Teszt:** `billing-readiness.test.ts` (R1–R3), `billing-readiness.spec.ts` (R4); az admin-őrséget az `admin-route-guard.test.ts` méri.
