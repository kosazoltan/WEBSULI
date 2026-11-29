# Végrehajtás: kisfilm — saját Piper-hang (Berta)

Terv: docs/specs/2026-11-29-kisfilm-piper-hang.md

1. `source/scripts/piper-setup.mjs` + `npm run build` vége; `.piper/` a `.gitignore`-ba.
2. `source/server/lesson-clips-piper.ts`: `piperInstall`, `clipTtsOrder`, `piperSpeech` (befecskendezhető futtatóval).
3. `source/server/lesson-clips-providers.ts`: sorrendes `deps.speech`, hangkapu-választás a sorrend szerint, leállítás.
4. Teszt: `tests/lesson-clip-piper.test.ts` (RED a kód előtt), a meglévő `tests/lesson-clip*.test.ts` zöld, tsc 0.
5. Élő ellenőrzés: Render build-napló `[piper-setup]`, futásnapló `Piper-hang` sor + mért valós idejű arány.
