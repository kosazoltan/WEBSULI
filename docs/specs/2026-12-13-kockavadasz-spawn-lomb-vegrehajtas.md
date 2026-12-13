# FLAKE-BLOCK-CRAFT-REAL-TOUCH — végrehajtás

Terv: docs/specs/2026-12-13-kockavadasz-spawn-lomb.md

1. RED: `source/tests/kockavadasz-spawn-lomb.test.ts` — napi seed × menet × pálya: a spawn talajon áll, a kezdő nézés bányászható
   (nem rúnaérc) blokkra mutat.
2. Kód: `client/src/lib/voxelcraft.ts` `findVoxelSpawn` — LOMB / TÖRZS tetejű oszlop kimarad.
3. Ellenőrzés: célzott + voxel/blockcraft egységtesztek, `tsc -p tsconfig.test.json`, három-fázis; helyben a
   `block-craft-real-touch.spec.ts` (mai dátum); lánc.
