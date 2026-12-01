# Szünet alatti rajzolás (G-7, #74) — végrehajtás

Terv: docs/specs/2026-12-01-szunet-rajzolas.md

1. RED: `tests/pause-no-draw.spec.ts` — WebGL-rajzhívás-számláló (`addInitScript`, `drawArrays`/`drawElements`/példányos
   változatok mindkét kontextuson); Szökőár, Brain Rot, Szólétra: szünetben 1 s alatt 0 rajzhívás, a vászon elmosott, Folytatás
   után a számláló nő.
2. Javítás: `modalLayer.ts` `requestGameFrame` / feloldás a szünetre is; `index.css` elmosás.
3. Ellenőrzés: célzott e2e, `game-touch-controls`/modalLayer egységtesztek, tsc, check:test, eslint.
