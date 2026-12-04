# P-054 J3 — Resend-webhook: aláírt visszapattanás / panasz → címletiltás + értesítés

Feladat-DB: P-054 (szkript-őrök J3–J10), terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5.
Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd: a futás előtt száraz próbát csinálsz, és az éles adathoz csak olvasásra
nyúlsz, ahol lehet”. Élő Resend-hívás és éles DB-írás ebben a szeletben NINCS; a webhook-titok és a Resend-oldali
feliratkozás tulajdonosi lépés (DÖNTÉS-KELL a végrehajtási jegyzetben).

## Probléma (mérve, kódolvasással)
A Resend-küldések (`newsletter.ts`, `daily-reminder.ts`, `learner-reports.ts`, …) kemény visszapattanás vagy spam-panasz után is
újra és újra ugyanarra a címre mennek: a szerveren nincs Resend-webhook (`rg -i "svix|email.bounced" source/server` = 0 találat).
A Resend a visszapattanó / panaszkodó címekre küldést a fiók hírnevének rontásaként számolja.

## Termék-belépő
- `POST /api/webhooks/resend` — `source/server/email/resend-webhook.ts` `mountResendWebhook(app)`, a `source/server/index.ts`
  CORS után, a JSON-feldolgozó ELŐTT (nyers törzs kell az aláíráshoz; `express.raw`, 256 KB).

## Viselkedés
1. Titok: `RESEND_WEBHOOK_SECRET` (`whsec_…`). Hiányzik → 503 `{ ok:false, reason:"disabled" }`, semmi nem íródik (zárt alapállás).
2. Aláírás (Svix, a Resend webhook-formátuma): `svix-id`, `svix-timestamp`, `svix-signature` (szóközzel elválasztott
   `v1,<base64>` lista); várt = base64(HMAC-SHA256(base64dekód(titok `whsec_` nélkül), `${id}.${timestamp}.${nyers törzs}`)),
   időállandó összevetés. Időbélyeg ±5 percen kívül → 400. Rossz / hiányzó aláírás → 401. Hibás JSON → 400.
3. Események:
   - `email.bounced`: `data.bounce.type === "Transient"` → csak napló (átmeneti); minden más (Permanent / hiányzó típus) → tiltás.
   - `email.complained` → tiltás.
   - Minden más típus → 200 `ignored` (a Resend ne próbálja újra).
4. Tiltás (címenként, kisbetűsítve, a `data.to` minden címére): `email_subscriptions.is_subscribed = false`,
   `extra_email_addresses.is_active = false`, és egy `email_logs` sor (`status` = `bounced` / `complained`,
   `resend_id` = `data.email_id`). Idempotens: ugyanarra a `resend_id` + státuszra második sor nem készül.
5. Értesítés: `logger.warn("[RESEND-WEBHOOK] …")` a cím maszkolt alakjával (`a***@domain`) — a teljes cím nem kerül naplóba.
6. Válasz: 200 `{ ok:true, action:"suppressed"|"logged"|"ignored", recipients:n }`.

## Szintetikus szerződéses teszt
`source/tests/resend-webhook.test.ts`: helyben aláírt Svix-üzenetek (ismert titokkal), memóriabeli tároló — 503 titok nélkül,
401 rossz aláírásra, 400 lejárt időbélyegre, tiltás kemény visszapattanásra és panaszra, átmeneti visszapattanás csak napló,
ismeretlen esemény `ignored`, idempotencia, maszkolt napló.

## Nem cél
- Új tábla / migráció (a meglévő `is_subscribed` / `is_active` jelző a tiltás).
- A Resend-oldali webhook-regisztráció és a Render env beállítása (tulajdonosi lépés).
