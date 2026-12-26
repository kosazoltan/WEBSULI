# Spec: Előfizetés S2b – szülői oldal (`/csalad`)

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „Szülői oldal”)
> Előfeltétel: S2a (docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md) beolvasztva.

## 1. Cél

A szülő felületen nyissa meg a családi fiókot, és kezelje a gyerekprofilokat telefonon és asztali gépen is.

## 2. NEM cél

- A gyerek belépése (S2c), eredmények a szülőnek (S2d), fizetés, ÁSZF- és adatkezelési szöveg. Menüpont a főoldalon: a bekapcsoláskor.

## 3. Érintett területek

- Új: `source/client/src/pages/Family.tsx`, `source/client/src/hooks/useFamily.ts`, `source/tests/family-page.spec.ts`
- Módosul: `source/client/src/{App.tsx,hooks/usePlayer.ts,pages/PlayerLogin.tsx,pages/PlayerAccount.tsx}`,
  `source/server/player/google.ts` (visszatérési engedélylista)

## 4. Rögzített döntések

1. A `/csalad` a belépőoldal világos, kártyás stílusát követi (szülői felület, nem játék).
2. Állapotok a szerver válaszából: 404 → „nem található” oldal; 401 → szülői belépés; 403 → tiltott; család nélkül → nyilatkozatok;
   családdal → gyerekprofilok; hiba → újrapróbálás.
3. `/belepes?cel=csalad`: szülőnek szóló szöveg, és belépés után a családi oldal nyílik (e-mailes kód és Google).
4. Amíg a jogi szöveg „tervezet”, az oldal ezt kiírja a nyilatkozatok fölé.
5. A gyerekprofil törlése külön megerősítéssel; a szöveg megmondja, hogy az eredmények is törlődnek.
6. A `/fiok` oldalon családi kártya, ha a funkció be van kapcsolva; a fióktörlés szövege megnevezi a gyerekprofilokat.
7. A család adata fiókhoz kötött gyorsítótár-kulcson van, be- és kilépéskor törlődik.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| B1 | Kikapcsolva a `/csalad` a „nem található” oldal, és a `/fiok` oldalon nincs családi kártya |
| B2 | Vendégnek szülői belépés; belépés után a családi oldal nyílik |
| B3 | A gomb csak mindhárom nyilatkozat után aktív |
| B4 | Felvétel, módosítás, törlés működik; a szerver elutasítása magyarul, érthetően jelenik meg |
| B5 | 4 gyereknél nincs több felvételi űrlap |
| B6 | 360 px-en nincs vízszintes görgetés, a koppintási célok legalább 44 px magasak; minden mezőnek van címkéje |
| B7 | A becenév szövegként jelenik meg, HTML-ként soha |
