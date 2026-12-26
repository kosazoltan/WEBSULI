# Spec: Előfizetés F1 – tartalomzár

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „Igen, kikapcsolva”)
> Előfeltétel: F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md).

## 1. Cél

A fizetősnek jelölt tananyag tartalma csak annak menjen ki a szerverről, akinek jár. Ma minden kész tananyag belépés nélkül letölthető.

Mért kiindulás – a tartalom ma ezeken az utakon jut ki:

| Út | Mit ad | Döntés |
|---|---|---|
| `GET /api/html-files/:id` | a teljes HTML / PDF | zár: tartalom nélkül, `locked` jelzővel |
| `GET /dev/:id` | a futó HTML-anyag, másik eredeten (nincs süti) | zár: rövid életű jegy |
| `GET /api/pdf/:id` | a PDF, egy évig nyilvános gyorsítótárban | zár: jegy, `private, no-store` |
| `GET /api/lessons/by-file/:id` | a teljes lecke, megoldásokkal | zár |
| `GET /api/lessons/:id/clips` | kisfilmek szövege és médialinkjei | zár |
| `POST /api/lessons/:id/proba` | pontozás, kupon (a kupon a lecke kérdéseit adja) | zár |
| `/api/lessons/practice/:lessonId/{start,review}`, `/api/lessons/review/:lessonId` | a lecke kérdései, kártyái | zár |
| `GET /api/games/material-quizzes`, `GET /api/games/quiz-bank/:gameId` | a leckék kérdései megoldással | szűrés: csak ingyenes anyagból |
| `/api/lesson-clips/media/:id`, TTS, forrásképek | médiafájl | nyitva: az azonosító 128 bites lenyomat, csak a zárt válaszból ismerhető meg |
| `/api/lessons/arbiter`, `/api/lessons/:id/results`, megkezdett gyakorlókör | ítélet, nyugta, saját kör | nyitva: tartalmat nem ad, illetve a kör a zár mögött indult |

## 2. NEM cél

- Vásárlás, csomagválasztó, admin felület a jelöléshez, lakatjel a listán. Éles bekapcsolás.

## 3. Érintett területek

- Új: `source/migrations/0059_material_access.sql`, `source/server/billing/{gate,ticket}.ts`, `source/client/src/components/LockedMaterial.tsx`,
  `source/client/src/lib/material-ticket.ts`, tesztek
- Módosul: `source/server/{routes,storage,gameQuizBankService}.ts`, `source/server/studio/lesson-routes.ts`, `source/server/billing/store.ts`,
  `source/shared/schema.ts`, `source/client/src/lib/{learnerProfile,queryClient}.ts`, `source/client/src/pages/{Preview,pdf-view}.tsx`,
  a kvízt lekérő oldalak

## 4. Rögzített döntések

1. `html_files.access_level`: `free` / `paid`, alapból `free`. A migráció semmit nem zár le.
2. Kapcsoló: `CONTENT_PAYWALL`, alapból KI. Kikapcsolva minden nyilvános válasz bájtra a mai, és nincs többlet adatbázis-olvasás.
   Élesben addig hatástalan, amíg a `BILLING_LAUNCH_BLOCKERS` nem üres.
3. Kinek jár: admin; az admin által felvett tanuló; előfizető szülő; előfizető család gyereke (a tanulói jelével). Tiltott szülő családjának nem.
4. Egyetlen függvény dönt a szerveren (`mayOpenPaid`), a jogosultság a `shared/billing.ts` `entitlementOf`-ja.
5. Hiba esetén a fizetős út hibát ad, nem nyílik ki; az ingyenes anyag ettől független.
6. A jegy egy anyagra szól, 5 percig él, HMAC-aláírt, a kulcs a `SESSION_SECRET`-ből származik. Jegyet csak a `GET /api/html-files/:id` ad.
7. A megnyitott anyag nem töltődik újra attól, hogy a jegy közben lejárt vagy megújult.
8. A zárt anyag címe, leírása és évfolyama nyilvános marad; az oldalon a csomag ára és a családi oldal linkje áll.
9. Elutasítás: `402`, `code: "SUBSCRIPTION_REQUIRED"`; hibás vagy lejárt jegy: `403`.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| Z1 | Kapcsoló KI: fizetősnek jelölt anyag minden válasza azonos az ingyeneséével |
| Z2 | Kapcsoló BE: belépés nélkül egyetlen nem admin végpont válaszában sincs a fizetős anyag tartalma (az összes útvonal bejárva); ellenpróba: KI állapotban a bejárás megtalálja |
| Z3 | Előfizető szülő és gyereke megnyitja; előfizetés nélküli, lejárt, tiltott szülőé nem |
| Z4 | Admin és admin-tanuló változatlanul megnyitja |
| Z5 | Lejárt, módosított vagy más anyagra szóló jegy → 403 |
| Z6 | Az ingyenes anyag és a kérdései mindig elérhetők |
| Z7 | Éles módban nyitott indulási akadály mellett a kapcsoló hatástalan |
| Z8 | A zárt oldal telefonon és nagy képernyőn is olvasható, a tartalom helyett magyarázat látszik |
| Z9 | Anyag visszaállítása mentésből nem oldja fel a jelölést |
