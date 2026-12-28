# Előfizetés F16 – a Számlázz.hu bekötése – végrehajtás

Terv: docs/specs/2026-12-28-elofizetes-f16-szamlazzhu.md · Ág: `elofizetes/f16-szamlazzhu`

1. **`tests/billing-szamlazz.test.ts`:** Z1–Z6 utánzott HTTP-vel, bukó teszttel kezdve.
2. **`server/billing/szamlazz.ts`:** XML-építés, hívás, válasz és hibakód értelmezése (`createSzamlazzInvoicer({ agentKey, prefix, fetch, now })`).
3. **`config.ts`:** `szamlazzConfig(env)`, `connectedInvoicer(env)`; **`shared/billing.ts`:** az akadály a valódi próbára szűkül.
4. **`readiness.ts`, `BillingDocumentsCard.tsx`, `.env.example`:** a teendő és a hibaokok szövege. **`shared/legal.ts`:** adatfeldolgozó (Z7).
5. **Ellenőrzés:** `check`, `check:test`, egységtesztek, adatbázis-tesztek, `gate:push`. Valódi próbafiókos futás: kulcs után.
