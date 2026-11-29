# Végrehajtás: FLAKE — lesson-design.spec.ts billentyűs fókusz hideg szerveren

Terv: docs/specs/2026-11-29-flake-lesson-design-fokusz.md

Ág: `fix/flake-lesson-design-fokusz`, munkafa `.claude/worktrees/flake-ld-fokusz`.

1. Docs-commit (terv + ez a fájl + TRAP-sorok).
2. Javítás: `source/tests/lesson-design.spec.ts` — várakozás a kijelölt lapfülre a Tab-ciklus előtt.
3. Ellenőrzés: friss vite-indítással `npx playwright test --config <ideiglenes vite-config> tests/lesson-design.spec.ts -g "billenty"`
   (javítás előtt: az első futás bukik; utána zöld), `npm run check:test`, eslint a tesztfájlon.
