# Előfizetés S2b – szülői oldal – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-s2b-szuloi-oldal.md · Ág: `feat/elofizetes-s2b-szuloi-oldal` (az S2a-ra épül)

1. `usePlayer.ts`: a `playerWrite` más metódust is küldhet; `clearPlayerCache` a család adatát is törli.
2. `useFamily.ts`: `useFamily`, `openFamily`, `saveChild`, `removeChild`, magyar hibaszövegek.
3. `Family.tsx`: állapotok, nyilatkozatok, gyerekkártyák, űrlap, törlés-megerősítés. Útvonal: `App.tsx`.
4. `PlayerLogin.tsx`: `?cel=csalad`; `google.ts`: `/csalad` az engedélylistán (`tests/player-google-flow.test.ts`).
5. `PlayerAccount.tsx`: családi kártya, a fióktörlés szövege.
6. `tests/family-page.spec.ts`: B1–B7, a meglévő player-tesztek szerint helyettesített válaszokkal. Kézi próba valódi szerverrel és
   adatbázissal: belépés, család nyitása, felvétel, módosítás, törlés; képernyőkép 390 és 1280 px-en.
7. Ellenőrzés: `check`, `check:test`, `lint`, `build`, érintett böngészős tesztek, teljes egységteszt, `gate:push`.
