# Előfizetés S2d – eredménylevél a szülőnek – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-s2d-szuloi-level.md · Ág: `potlas/2026-12-26` (az `integracio/2026-12-26` ágra épül)

1. **Séma:** `0057_family_result_emails.sql` (`families.result_emails boolean NOT NULL DEFAULT true`), `shared/schema.ts`; a tesztkeret a
   migrációból hozza létre, kétszer.
2. **`server/result-recipients.ts`:** `ResultRecipient = { to, key }`; `resultRecipientsFor(learnerId)` → `{ recipients, family }`.
3. **Küldés:** `lesson-result-email.ts` a nyomot `key`-jel vezeti; a részleges pillanatkép csak címzettnek viszi a `learnerId`-t (tevékenységet
   nem ír); `/api/material-result` és az adventi levél ugyanezt a feloldót hívja. `sendAdminNotification` `logRecipient` opciója.
4. **Család:** `getFamily` / `exportFamily` + `setResultEmails`; `PATCH /api/player/family`; törléskor a félretett sorok törlése.
5. **Webhook:** `suppress` a családi kapcsolót is lekapcsolja.
6. **Felület:** kapcsoló a `/csalad` oldalon; a levél alján „Miért kaptad?” sor és link.
7. **Teszt:** `family-result-email-db.integration.ts` (D1–D8), `family-page.spec.ts` (D6), a meglévő zár-teszt a D9-re.
8. **Ellenőrzés:** `check`, `check:test`, `lint`, racsni, `build`, `test:learning-db`, böngészős tesztek, `gate:push`.
