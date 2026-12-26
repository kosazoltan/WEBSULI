# Előfizetés F1 – tartalomzár – végrehajtás

Terv: docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md · Ág: `elofizetes/f1-f2-tartalomzar` (az F2 után)

1. **Séma:** `0059_material_access.sql` (`html_files.access_level`, CHECK), `shared/schema.ts`; feltöltéskor a mező nem adható meg.
2. **`server/billing/ticket.ts`:** `issueTicket`, `verifyTicket` (tiszta, az idő paraméter).
3. **`server/billing/gate.ts`:** `contentPaywallEnabled`, `mayOpenPaid(req)`, `requireLessonAccess`; `store.ts`: `accessOfLearner`.
4. **Végpontok:** az 1. táblázat „zár” és „szűrés” sorai; a kvízbank ingyenes változata a meglévő gyorsítótárban, külön kulccsal.
5. **Kliens:** a tanulói jel fejlécben megy (`apiRequest`, `getQueryFn`, kvízlekérések); `LockedMaterial`; a jegy a megnyitáskor rögzül.
6. **Teszt:** `content-paywall.test.ts` (Z5, Z7), `content-paywall-db.integration.ts` (Z1–Z6, Z9), `content-paywall.spec.ts` (Z8).
7. **Ellenőrzés:** `check`, `check:test`, ESLint, `test:learning-db`, böngészős tesztek, `gate:push`.
