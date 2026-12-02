# Szökőár — a szélre kormányzott figura teljes teste a képen (kanban #197)

Dátum: 2026-12-02. Függés: a `fix/szokoar-tema-es-sebesseg` ág (Szökőár téma és sebesség) — erre az ágra épül.

## Mért hiba
Élő QA (2026-12-01, `D:/tmp/qa1201/tsunami.mjs` képei): álló nézetben a bal / jobb szélre kormányzott figura részben
kilóg a képből — 390×844-en 12 % / 21 %, 360×640-en 16 % / 23 % (a kirajzolt doboz arányában); fekvő nézetben 0 %.

Ok (kód): a mag (`client/src/lib/tsunami/water.ts`) a figura vízszintes helyét rögzített 8–92 %-ra korlátozza. Álló nézetben
a játéktér keskeny (360–390 px), így 8 % csak 29–31 px, míg a figura (deszkával) kirajzolt fél szélessége ennél nagyobb; ráadásul
a figura a kamera felé eső síkon áll (PLAYER_Z = 0,5), ezért a talppontja a z = 0 síknál kissé kijjebb vetül.

## Megoldás
1. A mag kap egy `setXBounds(min, max)` hívást: a vízszintes korlát a 8–92 %-on BELÜL szűkíthető (a rögzített sim / teszt
   alapértéke változatlan 8–92, így a determinisztikus szimuláció nem változik).
2. A 3D-jelenet a kirajzolt figura kiterjedéséből (`figureExtentPx`) és a talppont vetítéséből kiszámolja azt a legszélső
   x-arányt, amelynél a doboz még a képen belül marad (+4 px ráhagyás), és visszaírja (`live.edgeLimitPct`); a lapos (2D)
   tartalék ugyanezt a rajz méretéből.
3. A lap képkockánként átadja a magnak (`core.setXBounds`).

## Elfogadás
- e2e: 390×844, 360×640, 844×390 — valódi billentyűvel a bal és a jobb szélig kormányozva a kirajzolt figura-doboz 0 %-a lóg ki.
- A sim-determinizmus és a meglévő Szökőár-tesztek változatlanul zöldek.
