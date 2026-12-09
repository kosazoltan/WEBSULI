# Szünet alatti rajzolás (G-7, #74) — végrehajtás

Terv: docs/specs/2026-12-01-szunet-rajzolas.md

1. RED: `tests/pause-no-draw.spec.ts` — WebGL-rajzhívás-számláló (`addInitScript`, `drawArrays`/`drawElements`/példányos
   változatok mindkét kontextuson); Szökőár, Brain Rot, Szólétra: szünetben 1 s alatt 0 rajzhívás, a vászon elmosott, Folytatás
   után a számláló nő.
2. Javítás: `modalLayer.ts` `requestGameFrame` / feloldás a szünetre is; `index.css` elmosás.
3. Ellenőrzés: célzott e2e, `game-touch-controls`/modalLayer egységtesztek, tsc, check:test, eslint.

4. gate:full-bukás (2026-12-06 05:10, lánc `szunet-rajz`) elemzése:
   - `space-asteroid-play.spec.ts` „review #486 — elforgatás nyitott kérdésnél”: az ág okozta, determinisztikus (2/2 próba,
     4,6 s / 6,8 s; a várt `crystalShownAt` pontosan a régi érték: 283,3 → 283,3, 400 → 400; más fákon 31/31 zöld, az éjszakai
     mainen is). Ok: a Playwright `isMobile` `setViewportSize` `orientationchange`-et küld (mérve: portrait/landscape mindhárom
     váltásnál) → `useAutoPause` szünet menüt nyit → G-7 óta szünetben a képkocka-hurok áll (`armClockRef` nem nő) és az
     átméretezés a folytatásig vár (`runWhenFramesFlow`). A teszt a régi viselkedést (szünet alatt is fut a játékóra) feltételezte;
     a D-10 (a) döntés szerint ez szándékosan megszűnt. Javítás: a teszt az elfordulás után a valódi felhasználói utat járja
     (szünet menü látszik → Folytatás), minden korábbi állítás változatlan.
   - `lesson-word-grid.spec.ts:198` (30 s időtúllépés 2×) és `single-run-follow.spec.ts:8` (retry-n átment): terhelés — a
     szelet 1 (03:31–03:41 helyi) alatt párhuzamosan futott az éjszakai teljes main-E2E (02:31–04:27), az `e2e-repo-zar`
     gate-e2e (03:36-tól) és az `s3b1-szokeret` gate:stage/gate:push (03:36–03:43); a word-grid medián 12,4 s (32 futás), az
     éjszakai mainen is 30,1 s volt.
