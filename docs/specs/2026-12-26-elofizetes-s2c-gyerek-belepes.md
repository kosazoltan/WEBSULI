# Spec: Előfizetés S2c – a gyerek belépése a saját eszközén

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „Gyerek belépése”)
> Előfeltétel: S2b (docs/specs/2026-12-26-elofizetes-s2b-szuloi-oldal.md).

## 1. Cél

A gyerek e-mail-cím és jelszó nélkül, a szülőtől kapott QR- vagy rövid kóddal lépjen be a saját profiljába a saját eszközén.

Mért kiindulás:

- Az eszközpárosítás kész: aláírt tanulói token (`server/lib/learner-token.ts`), a böngésző tárolja (`client/src/lib/learnerProfile.ts`),
  a `learners.token_version` léptetése minden eszközt kiléptet.
- `firstNameOf` a kétszavas név MÁSODIK szavát adja: a „Villám Róka” becenévből „Róka” lenne.
- A párosított tanuló eredményét a szerver névvel együtt az ADMINOKNAK küldi (`lesson-result-email.ts`, `/api/material-result`).

## 2. NEM cél

- S2d: eredmények a szülőnek. Főoldali menüpont. Jogosultság a tananyagokhoz.

## 3. Érintett területek

- Új: `source/migrations/0056_family_pair_codes.sql`, `source/client/src/pages/ChildLogin.tsx`,
  `source/client/src/components/ChildLoginDialog.tsx`, `source/tests/child-login.spec.ts`
- Módosul: `source/shared/{family,schema}.ts`, `source/server/player/{family-store,family-routes}.ts`, `source/server/{learners,routes}.ts`,
  `source/client/src/{App.tsx,hooks/useFamily.ts,lib/learnerProfile.ts,pages/Family.tsx}`, tesztkeret és tesztek

## 4. Rögzített döntések

1. **Kód:** 8 jel, 31 jelű készletből (nincs 0, O, 1, I, L), 10 percig él, egyszer használható. Gyerekenként egy élő kód; az új a régit
   érvényteleníti. Kb. 8,5 · 10^11 lehetőség és IP-nként 30 próba / 15 perc mellett a találgatás kilátástalan.
2. Az adatbázisban csak a kód HMAC-lenyomata van. Naplóba, URL-lekérdezésbe nem kerül; a QR-link a kódot a `#` után viszi, amelyet a
   böngésző nem küld el a szervernek, és az oldal azonnal kiveszi a címsorból.
3. **A link nem léptet be magától:** a gyereknek gombot kell nyomnia. Ha az eszközön másik profil aktív, az oldal ezt kiírja.
4. Beváltás: `POST /api/learner/pair`, CSRF, Origin és korlát mögött. Hibás, lejárt, felhasznált kód és tiltott szülő ugyanazt a választ adja.
5. **Kiléptetés:** a szülő gyerekenként minden eszközt kiléptethet; ez a függő kódot is törli. A gyerek a `/gyerek` oldalon a saját
   eszközén kiléphet.
6. A családi gyereket a teljes becenevén szólítjuk.
7. **Indulási zár:** élesben a családi fiók nem kapcsolható be, amíg a `FAMILY_LAUNCH_BLOCKERS` lista nem üres. Most egy tétele van: az
   eredménylevelek útja (S2d).

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| C1 | A szülő kódja a saját gyerek profiljába léptet; a token a `/api/learner/me`-n a teljes becenevet és az évfolyamot adja |
| C2 | A kód egyszer használható, párhuzamos kéréseknél is; lejárt, lecserélt és hibás kód elutasítva |
| C3 | Más család gyerekéhez nem kérhető kód, és nem léptethető ki (404) |
| C4 | Kiléptetés után a régi token 401, a függő kód érvénytelen |
| C5 | Tiltott szülő és törölt gyerek kódja nem váltható be; kikapcsolva minden végpont 404 |
| C6 | Élesben indulási akadály mellett a kapcsoló hatástalan |
| C7 | A nyers kód az adatbázisban nem szerepel |
| C8 | Az oldal a QR-linkből kitölti a kódot, a címsorból eltünteti, és csak gombnyomásra léptet be; 360 px-en is használható |
