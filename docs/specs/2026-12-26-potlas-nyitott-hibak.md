# Spec: Pótlás – a feladat-adatbázis igazoltan nyitott hibái

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „készítsd el a teljes pótlást”)
> Teljes leltár: docs/potlas-leltar-2026-12-26.md.

## 1. Cél

A feladat-adatbázis, a kanban és a mai utasítások nyitott tételeiből azok pótlása, amelyek a mai kódban mérhetően hiányoznak, és nem kell hozzájuk
tulajdonosi döntés, fizetős futás vagy éles adat.

## 2. NEM cél

- Új játékfunkciók (tulajdonos, 2026-11-26: a játékok a sor végén). Éles adatjavítás. Főverziós függőség-frissítés. Kapu-eszközök.

## 3. Érintett területek

- `source/server/{material-viewport,push-delivery,routes,subscribe-email,storage}.ts`, `source/server/email/resend-webhook.ts`,
  `source/server/studio/{experience-builder.ts,gates/quote-gate.ts}`, `source/shared/{lesson-split,lesson-experience}.ts`,
  `source/scripts/kisfilm-nyelvi-{audit,ujrahang}.mts`, `source/client/src/components/{UserFileList,EmailSubscribeDialog}.tsx`,
  `source/client/src/pages/SubscribeConfirm.tsx` (új), tesztek

## 4. Tételek és elvárt működés

| # | Tétel | Elvárt működés |
|---|---|---|
| H1 | MOBIL-VIEWPORT-RAWTEXT | A viewport-javítás a `<script>`, `<style>`, `<textarea>`, `<title>` szövegéhez és a megjegyzésekhez nem nyúl |
| H2 | MOBIL-DEV-HTML-ROUTE-TESZT | Teszt a `/dev/:id` ténylegesen kiszolgált HTML-jére |
| H3 | P-054-J8C | Az admin próbaértesítés is a védett `deliverPush` úton megy (cím-ellenőrzés, 404/410 törlés) |
| H4 | P054-J3-DOMAINSZURO | A webhook csak a saját feladótartomány (`RESEND_FROM_EMAIL`) eseményére tilt címet |
| H5 | STUDIO-BANKJAVITO-METHOD-MEZOK | Azonos kérdésű módszernél a kihagyott `options`, `correctIndex`, `steps` öröklődik; új opciólistánál a kulcs nem |
| H6 | STUDIO-BANKJAVITO-ID-NORMALIZALAS | A javítás szélső szóközös azonosítója az eredeti tételhez illeszkedik |
| H7 | REVIEW-KOVETO-832 | Kettőspont utáni stíluslista („rövid, érthető”) nem lecketéma |
| H8 | REVIEW-KOVETO-894 | Idézetkapu: szerző szerinti szűkítés csak azonos címen belül; azonos című másik mű állítása nem mérődik; a be nem szerzett mű is számít a fő műnél |
| H9 | REVIEW-KOVETO-882 | A fizetős audit minden kisfilm után ment; az újrahangosítás „kész” jelzője a szöveghez kötött |
| H10 | MOBIL-P3-APROSAGOK | A főoldali kereső telefonon 16 px (iOS nem nagyít bele) |
| H11 | SEC-06b | Kétlépcsős feliratkozás `SUBSCRIBE_CONFIRM=on` mögött, alapból KI: megerősítésig semmi nem tárolódik; aláírt, 48 órás link; az oldal gombnyomásra iratkoztat fel; ismert címre nem megy levél, a válasz mindig ugyanaz; címenként 10 percenként egy levél |

## 5. Elfogadás

Minden tételhez előbb bukó, utána zöld teszt. Meglévő teszt nem gyengül.
