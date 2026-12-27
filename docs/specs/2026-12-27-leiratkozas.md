# Spec: Leiratkozás az értesítő levelekről

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-27: „Leiratkozó link a levelekbe” – egy kattintással leállítható minden értesítő levél)
> Előzmény: 2026-10-18-napi-emlekezteto.md. A név szerint felvett tanulókra a tulajdonos ott hozott döntése marad (megerősítve 2026-12-27).

## 1. Cél

Aki értesítőt kap a WebSulitól, a levélből egyedül, belépés nélkül leállíthatja. A hozzájárulás visszavonása legyen olyan egyszerű, mint a megadása (GDPR 7. cikk (3)).

## 2. NEM cél

- A belépő, a fizetési, a saját tananyagról szóló és a feliratkozást megerősítő levél: ezek a kért szolgáltatás részei, nincs bennük link.
- Az `ADMIN_EMAILS` címzettjei: az üzemeltető saját listája, a környezeti beállításban módosítható.
- Levélfajtánkénti választás.

## 3. Érintett területek

- Új: `source/server/email/unsubscribe.ts`, `source/client/src/pages/Unsubscribe.tsx`, `source/client/src/lib/link-token.ts`, tesztek
- Módosul: a levélküldők (`resend.ts`, `daily-reminder.ts`, `newsletter.ts`, `learner-reports.ts`, `lesson-result-email.ts`, `advent/*`, `routes.ts`), `email/resend-webhook.ts`, `gameScoreService.ts`, `shared/legal.ts`

## 4. Rögzített döntések

1. Nincs új tábla: a meglévő három jelző vált (`email_subscriptions.is_subscribed`, `extra_email_addresses.is_active`, `families.result_emails`), ugyanaz a kód, mint visszapattanásnál.
2. A link a címet titkosítva viszi (AES-256-GCM, a tanulói link titkából képzett kulccsal), nem jár le, ugyanarra a címre mindig ugyanaz.
3. A link megnyitása nem iratkoztat le; ehhez gombnyomás vagy a levelező `POST` kérése kell (RFC 8058 fejlécek).
4. A végpont CSRF-token nélkül hívható, mert a levelezőnek nincs; a titkosított link a jogosultság, és csak kikapcsolni lehet vele. IP-korlát véd.
5. Leiratkozott címet az admin nem vehet fel újra, és kézzel sem küldhet rá. Visszakapcsolás: megerősített feliratkozás, illetve a Családom oldal.
6. A leiratkozás nem vesz el játékfunkciót: a felhő-ranglistához elég, hogy a cím szerepel a listán.
7. A név szerint felvett tanuló (`student_name` vagy tanulói profil) levelében nincs link és fejléc, hanem ez a sor: a leveleket a szülő kérésére állítjuk le, e-mail-címmel.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| L1 | Minden szülőnek és feliratkozónak szóló értesítő alján ott a link és a két fejléc; a név szerint felvett tanulónál a szülői kérés sora áll; admin- és szolgáltatási levélben egyik sincs |
| L2 | A link más címre nem írható át; hibás linkre 400, írás nélkül |
| L3 | Leiratkozás után egyik értesítő sem tekinti címzettnek a címet; más cím nem változik; ismétlésre is sikeres |
| L4 | GET nem ír, a gombos oldalra irányít |
| L5 | Az oldal 360 és 1280 képpontnál használható; hálózati hiba után újra próbálható |
