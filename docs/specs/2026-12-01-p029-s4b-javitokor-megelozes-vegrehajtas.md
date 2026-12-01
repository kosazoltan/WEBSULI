# Végrehajtás: P-029 S4b — idézet-áthelyezés, zárt világ-lista, szókeret-mondat, javítási okok

Terv: docs/specs/2026-12-01-p029-s4b-javitokor-megelozes.md

Ág: `fix/gyartas-javitokor-megelozes`, munkafa `.claude/worktrees/p029s4b` (origin/main 2e5ca358-ról). Feladat: P-029-S4B.

## Lépések

1. Docs-commit (a terv + ez a fájl).
2. RED: `tests/single-run-engine.test.ts` (E23 áthelyezés + ellenpróba, E24 világ, E26 állomás-ok), `tests/run-telemetry.test.ts`
   (61 ok → 60 + számláló, nézet-sor), `tests/source-visual-coverage.test.ts` vagy új `tests/outline-world-autofix.test.ts`
   (`autofixOutlineWorld`), `tests/lesson-visuals.test.ts` (zárt lista a kért alakban), szókeret-mondat (E25).
3. Kód: `engine.ts`, `tools/outline-autofix.ts`, `step-io.ts`, `shared/run-telemetry.ts`, `single-run/telemetry.ts`.
4. Szándékos promptváltozás → `tests/source-visuals-flag.test.ts` rögzített lenyomatai újra (`tests/helpers/production-prompt-fingerprint.ts`).
5. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight, lánc
   (`LANC_NO_MERGE=1`).

## Eltérés a tervtől

- `quotesRelocated` és `fixReasonsDropped` OPCIONÁLIS mező a `RunGates`-ben (mint a többi 2026-10-20 utáni számláló): a régi
  telemetria olvasható marad, és a meglévő kapusor-tesztek alakja nem változik.
- A végrehajtási terv a hibás `visual.world`-öt „a tantárgyhoz javasolt világra” cserélné; az egyfutásos motor azonban nem javasol
  világot és a mezőt nem olvassa — ott a kéretlen, hibás `visual` mező elhagyódik (a javaslatos ág a függvényben él, teszttel).
- A `step-io.ts` sorszámai a terv óta elcsúsztak (szókeret: 577 / 625; kért alak: `outlineShape`).
