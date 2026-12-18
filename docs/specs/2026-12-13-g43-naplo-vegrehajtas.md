# G43-NAPLO — végrehajtás

Terv: docs/specs/2026-12-13-g43-naplo.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — bukó `gate:full` (injektált exec, FAIL-táblával) → megjegyzés + napló.
2. Kód: `scripts/ops/gh-cost-guard/pre-merge.mjs` — `runFullGate` naplót ír és FAIL-sorokat ad; `G4_REPORT_FILES` bővül.
3. Ellenőrzés: a tesztfájl, lint, lánc.
