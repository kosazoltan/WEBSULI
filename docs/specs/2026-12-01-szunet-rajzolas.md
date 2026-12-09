# Szünet alatti rajzolás (G-7, kanban #74) — 2026-12-01

Terv-forrás: `docs/specs/2026-11-19-websuli-potlasok-terv.md` G-7; tulajdonosi döntés D-10 (a): szünetben a 3D és a díszítő
háttér nem rajzol, az utolsó képkocka álló, elmosott képként marad.

## Mért hiba
- `source/client/src/game-engine/mobile/modalLayer.ts` `requestGameFrame` csak a lejárt kuponra parkolja a képkocka-kéréseket
  (#58); a nyitott szünet menü alatt a `useThreeScene` hurka (Szökőár, Brain Rot, Szólétra, kvíztábla, Matek-torony) és a lapok
  saját hurkai tovább rajzolnak (akku, GPU). Mérés: lásd a végrehajtási jegyzetet (WebGL-rajzhívás-számláló a szünet alatt).

## EARS
- WHEN a szünet menü nyitva THEN a játékok `requestGameFrame` hurkai nem futnak: a WebGL-rajzhívások száma 1 s alatt 0.
- WHEN a szünet menü bezárul (Folytatás / Újrakezdés) THEN a félretett képkocka-kérések a következő képkockában futnak, a játék
  rajzolása folytatódik (a rajzhívás-számláló nő).
- WHEN a szünet menü nyitva THEN a játéktér vászna elmosott (CSS `filter: blur(...)`), csökkentett mozgásnál is (álló kép).

## Megoldás
- `requestGameFrame`: a lejárt kupon MELLETT a nyitott szünet menü alatt is parkol; a menü zárásakor (közös `emit`) a parkolt
  kérések visszakerülnek a `requestAnimationFrame`-be (meglévő ág, feltétel kiterjesztve).
- CSS: `html[data-game-paused] [data-game-root] canvas` → `filter: blur(6px)` (a `data-game-paused` jelölőt a `setPauseMenuOpen`
  már írja). Ha nincs közös gyökér-jelölő, a vászon-szelektor a játéktér-konténerekre szűkül (végrehajtáskor ellenőrizve).

## Kockázat
- A lapok saját játékhurkai (pl. Kockavadász) a szünetben eddig is álltak (játéklogika); a dt a folytatáskor vágott (0,05 s).
- Az Újrakezdés a szünetből: a menü zárása elengedi a parkolt kéréseket.
