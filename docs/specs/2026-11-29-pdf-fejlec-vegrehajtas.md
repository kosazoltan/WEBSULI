# PDF-FEJLEC — végrehajtás

Terv: docs/specs/2026-11-29-pdf-fejlec.md

## Lépések

1. RED: `tests/pdf-view-header.test.ts` (E1, E2) — a `PdfViewHeader` komponens még nem létezik.
2. `client/src/pages/pdf-view-header.tsx`: a fejléc kiemelése (Vissza, cím, leírás, jobb oldali elemek slotként),
   `text-card-foreground`, mobilon tördelő elrendezés.
3. `client/src/pages/pdf-view.tsx`: a komponens használata; a gyökér-állapotok `text-foreground`-ot kapnak; a néző
   mobil magassága `100dvh-7rem`.
4. Ellenőrzés: teszt, `tsc`, `check:test`, eslint; beolvadás után élő Playwright-mérés (E3, E4).

5. Review #689: a mobil `calc(100dvh-7rem)` helyett képernyő-magas flex-oszlop (`h-screen h-dvh`, néző `flex-1 min-h-0`);
   a teszt a cím színfelülírásának hiányát és az oszlop-elrendezést is ellenőrzi (E5); a Vercel-előnézeten
   beolvadás előtti Playwright-mérés (E6).

## Eltérés a tervtől

- Nincs (a 3. döntés a review alapján pontosítva a tervben).
