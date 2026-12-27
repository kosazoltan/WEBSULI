# Régi naplósorok törlése – végrehajtás

Terv: docs/specs/2026-12-27-naplo-torles.md · Ág: `elofizetes/f13-naplo-torles`

1. **`server/log-retention.ts`:** számlálás és adagolt törlés, napi ütemezés; bekötés a `server/index.ts` éles feladatai közé.
2. **`shared/legal.ts`:** a megőrzési idők.
3. **Teszt:** `log-retention-db.integration.ts` (N1–N4).
