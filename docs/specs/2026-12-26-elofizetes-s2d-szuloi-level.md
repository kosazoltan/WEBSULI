# Spec: Előfizetés S2d – eredménylevél a szülőnek

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „készítsd el a teljes pótlást”)
> Előfeltétel: S2c (docs/specs/2026-12-26-elofizetes-s2c-gyerek-belepes.md).

## 1. Cél

A családi fiók gyerekének eredménye a szülőhöz menjen, és semmilyen úton ne jusson névvel együtt az adminokhoz.

Mért kiindulás:

- A párosított tanuló eredménylevele az `ADMIN_EMAILS` címeire megy (`lesson-result-email.ts`, `/api/material-result`, `advent/result-email.ts`).
- A kézbesítés nyoma (`lesson_result_emails.delivered`) és az `email_logs` nyers címet tárol; szülőnél ez a fiók törlése után is megmaradna.
- A félretett eredmények (`lesson_result_pending`, `lesson_result_partial_handoff`) a gyerek nevét és válaszait hordozzák; a profil törlése ma nem
  viszi őket.
- Az adventi levél a kétszavas becenév második szavát írná ki (`firstNameOf`).

## 2. NEM cél

- Heti összegző a szülőnek, eredménylista a `/csalad` oldalon, jogosultság a tananyagokhoz. Éles bekapcsolás.

## 3. Érintett területek

- Új: `source/migrations/0057_family_result_emails.sql`, `source/server/result-recipients.ts`
- Módosul: `source/server/{lesson-result-email,lesson-result-combine,routes,resend}.ts`, `source/server/advent/{result-email,store,identity}.ts`,
  `source/server/player/{family-store,family-routes}.ts`, `source/shared/{family,schema,lesson-result-email}.ts`,
  `source/client/src/{hooks/useFamily.ts,pages/Family.tsx}`, tesztek

## 4. Rögzített döntések

1. **Egy címzett-feloldó** (`resultRecipientsFor(learnerId)`), az adatból dönt, nem a kapcsolóból: nem családi tanuló vagy vendég → adminok (mint
   ma); családi gyerek → csak a szülő megerősített címe. Tiltott szülő, kikapcsolt levél vagy törölt profil → senki.
2. **Hiba esetén soha nem az admin a tartalék:** a feloldás hibája sikertelen küldés, a meglévő újrapróba pótolja.
3. „Senki” esetén a küldés lezárt: nincs újrapróba, a félretett tartalom a szokásos úton törlődik. A tanuló felülete ettől nem változik.
4. A kézbesítés nyoma szülőnél `family:<fiókazonosító>`, az `email_logs`-ban a cím helyett `csaladi-fiok`. Adminnál változatlan.
5. **Kapcsoló a szülőnek:** `families.result_emails`, alapból BE; a `/csalad` oldalon állítható, és a levél alján link vezet oda.
6. A gyerek és a fiók törlése a félretett eredményeket is törli.
7. Kemény visszapattanás vagy spam-panasz a szülő címén a családi levelet kikapcsolja.
8. A `FAMILY_LAUNCH_BLOCKERS` kiürül. A „tervezet” jogi szövegek továbbra is zárják az éles bekapcsolást.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| D1 | Családi gyerek végleges, összevont, félbehagyott és feltöltött anyagos eredménye csak a szülőnek megy; admin nem kap |
| D2 | Admin-tanuló, vendég és bejelentkezett felhasználó levele változatlanul az adminoké |
| D3 | Kikapcsolt levél, tiltott szülő, törölt gyerek: nincs levél, nincs végtelen újrapróba |
| D4 | A szülő címe sem a kézbesítési nyomban, sem az `email_logs`-ban nem szerepel |
| D5 | A feloldás hibájakor nem megy levél az adminnak |
| D6 | A szülő a levelet ki- és bekapcsolhatja; más család kapcsolója érintetlen; az adatletöltésben szerepel |
| D7 | Gyerek és fiók törlése után nincs félretett eredménye |
| D8 | Adventi levél: családi gyereknél a szülőnek, teljes becenévvel |
| D9 | Élesben a kapcsoló a „tervezet” szövegek miatt továbbra is hatástalan |
