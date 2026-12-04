# Végrehajtás: P-054 J3 — Resend-webhook

Terv: docs/specs/2026-12-02-or-j3-resend-webhook.md

Ág: `feat/or-j3-resend-webhook`, munkafa `.claude/worktrees/orj3` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/resend-webhook.test.ts` — a még nem létező `server/email/resend-webhook.ts` függvényeire.
3. Kód: `source/server/email/resend-webhook.ts` (tiszta aláírás-ellenőrzés + eseményosztályozás + kezelő tárolóval),
   bekötés `source/server/index.ts` (CORS után, a JSON-feldolgozó előtt).
4. Ellenőrzés: célzott teszt, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra; száraz próba: a
   kezelő helyi aláírt üzenettel memóriabeli tárolón (élő Resend / éles DB nélkül).
5. Preflight, lánc (`LANC_NO_MERGE=1`).

## DÖNTÉS-KELL (tulajdonosi lépés, NEM hajtom végre)
A merge + deploy után, a webhook élesítéséhez:
1. Resend Dashboard → Webhooks → Add endpoint: URL `https://websuli-api-eu.onrender.com/api/webhooks/resend`, események:
   `email.bounced`, `email.complained`. Mentés után a „Signing secret” (`whsec_…`) másolása.
2. Render → `websuli-api-eu` szolgáltatás → Environment → új kulcs `RESEND_WEBHOOK_SECRET` = a fenti érték → Save (új deploy).
3. Ellenőrzés: Resend Dashboard „Send test event” (`email.bounced`) → a Render-naplóban `[RESEND-WEBHOOK]` sor, a válasz 200.
   Titok nélkül a végpont 503-at ad (nem ír semmit).
