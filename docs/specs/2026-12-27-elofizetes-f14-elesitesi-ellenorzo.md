# Spec: Előfizetés F14 – élesítési ellenőrzőlista az admin felületen

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-27: „hozd létre … azt az ideális szoftverkörnyezetet, amelyben a teljes működés biztosított”)

## Cél
A tulajdonos egy helyen lássa, mi hiányzik még a fizetés bekapcsolásához, kinek a dolga, és mi a következő lépés. A lista a futó kiszolgáló valódi állapotát mutatja.

## Nem cél
- Kapcsoló vagy kulcs beállítása a felületről. A tartalomzár, a számlázó vagy más feltétel lazítása.

## Döntések
1. Csak olvasó végpont, csak adminnak: `GET /api/admin/billing-readiness`. Kulcs, titok vagy azok részlete soha nincs a válaszban, csak a megléte.
2. Tételenként: kész / teendő / most nem ellenőrizhető, a felelős (te, könyvelő, ügyvéd, fejlesztés) és egy mondatnyi következő lépés.
3. A Stripe-árakat élőben kérdezi le. Ha a Stripe nem érhető el, a tétel „most nem ellenőrizhető”, a többi attól még látszik.
4. A vásárlás tényleges feltételét továbbra is a `billingEnabled` dönti el; a lista csak kiírja. A két kapcsoló az utolsó helyen áll.

## Elfogadás
- R1: üres környezetben minden teendő a felelősével látszik; minden feltétel teljesülésekor minden kész.
- R2: rossz módú (próba az élesen), hiányos és jó kulcs külön üzenetet ad; a válaszban egyetlen beállított titok sem szerepel.
- R3: hiányzó vagy eltérő ár név szerint látszik; elérhetetlen Stripe nem hiba, hanem „most nem ellenőrizhető”.
- R4: csak admin; 360 képponton is olvasható; betöltési hibánál újrapróbálható.
