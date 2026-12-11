# E2E-K5-FLAKY — végrehajtás

Terv: docs/specs/2026-12-10-e2e-k5-flaky.md

1. `source/tests/home-mascot.spec.ts`: a 7 `expect(await bubbleText(page)).toContain(X)` → `await expect(bubble(page)).toContainText(X, { useInnerText: true })`.
2. Ellenőrzés: a spec ismételt futtatása (repeat-each), tsc.
