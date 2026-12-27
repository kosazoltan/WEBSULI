# Spec: Előfizetés F9 – jogi oldalak (impresszum, adatkezelés, sütik, ÁSZF, elállás)

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-27: „készítsd el a gdpr és egyéb impresszum részt is … Keress hasonló alkalmazásokat és azok mintájára”)
> Előfeltétel: F1–F8.

## 1. Cél

A látogató, a szülő és a gyerek közérthetően megtalálja, ki üzemelteti a WebSulit, mit kezelünk róla, és milyen feltételekkel fizethet elő. A szöveg a program
tényleges működését írja le, nem mintaszöveg.

## 2. NEM cél

- Ügyvédi jóváhagyás helyettesítése: az ÁSZF, az elállási és az adatkezelési szöveg „tervezet” jelzéssel jelenik meg, és élesben nincs vásárlás, amíg a
  jogász jóvá nem hagyta (`BILLING_TERMS_VERSION`, `FAMILY_CONSENT_VERSIONS` változatlan).
- Süti-hozzájáruló ablak: csak a működéshez szükséges süti és helyi tárolás van, mérő- és hirdetéskövető nincs.

## 3. Érintett területek

- Új: `source/shared/legal.ts` (szolgáltatói adatok, dokumentumok szövege), `source/client/src/pages/Legal.tsx`, `source/client/src/components/SiteFooter.tsx`, tesztek
- Módosul: `source/client/src/{App.tsx,pages/Family.tsx,pages/PlayerLogin.tsx,components/FamilyBilling.tsx,components/EmailSubscribeDialog.tsx}`, `source/server/routes.ts` (oldaltérkép)

## 4. Rögzített döntések

1. Öt oldal: `/impresszum`, `/adatvedelem`, `/sutik`, `/aszf`, `/elallas`. A lábléc minden nyilvános listaoldalon elérhető; leckében és játékban nem zavar.
2. Az ár, a türelmi idő, a havi keret és a törlési határidők a program állandóiból kerülnek a szövegbe, így nem térhetnek el tőle.
3. Az adatvédelmi oldal elején rövid, gyereknek szóló összefoglaló áll (GDPR 12. cikk (1)).
4. A nyilatkozatok (családi fiók, megrendelés, belépés, feliratkozás) az adott oldalra hivatkoznak, új lapon nyílnak, a kitöltött űrlap nem vész el.
5. Az elállási tájékoztató tartalmazza a 45/2014. (II. 26.) Korm. rendelet 2. melléklete szerinti nyilatkozatmintát, és az online funkcióra vezet.
6. Szolgáltató az EXCLUSIVE BEST Change Zrt.; az adatok a cég saját impresszumából valók.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| J1 | Mind az öt oldal belépés nélkül, közvetlen címről is megnyílik; 360 és 1280 képpontnál nincs vízszintes görgetés |
| J2 | A szolgáltató neve, székhelye, cégjegyzékszáma, adószáma, e-mail-címe, telefonszáma és a tárhelyszolgáltatók az impresszumban |
| J3 | Az árak és határidők egyeznek a program állandóival (teszt) |
| J4 | Tervezet állapotnál látszik a jelzés; végleges változatnál eltűnik |
| J5 | A nyilatkozatok és a belépés mellől a megfelelő oldal nyílik |
| J6 | A böngésző tárolókulcsai a süti-oldal egyik felsorolt céljához tartoznak (teszt) |
