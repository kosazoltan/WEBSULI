# Leiratkozás az értesítő levelekről – végrehajtás

Terv: docs/specs/2026-12-27-leiratkozas.md · Ág: `elofizetes/f10-leiratkozas`

1. **`server/email/unsubscribe.ts`:** titkosított link, levélsor és fejlécek, közös kikapcsolás, végpont.
2. **Küldők:** `notice: true` minden nem admin címzettű értesítőnél; a webhook a közös kikapcsolást hívja.
3. **Oldal:** `/leiratkozas`, útvonal, lábléc; az adatkezelési tájékoztató szövege.
4. **Teszt:** `unsubscribe.test.ts` (L1, L2, L4), `unsubscribe-db.integration.ts` (L3), `unsubscribe.spec.ts` (L5).
