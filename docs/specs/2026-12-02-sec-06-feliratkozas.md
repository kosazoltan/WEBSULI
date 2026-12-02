# SEC-06 — Nyilvános e-mail-feliratkozás: felsorolás megszüntetése (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-06, közepes).

## Probléma
`POST /api/subscribe-email` (nyilvános, CSRF-token + IP-korlát; a token nyilvánosan lekérhető): a már feliratkozott címre
400 „Ez az email cím már fel van iratkozva”, új címre 200 „Sikeresen feliratkoztál…”. Így bárki ellenőrizheti, hogy egy adott
cím (szülő, pedagógus) szerepel-e a WEBSULI levelezőlistáján. Emellett megerősítés (double opt-in) nélkül bárki feliratkoztathat
idegen címet.

## Döntés (e szelet)
- Duplikátumra ugyanaz a 200-as válasz, mint új feliratkozásra (a meglévő sor nem változik) → a válaszból nem derül ki,
  szerepelt-e a cím.
- A kezelő külön modulba kerül (`server/subscribe-email.ts`), valódi HTTP-teszttel.
- A megerősítő levél (double opt-in) adatséma- és levélfolyamat-változás: külön szelet (SEC-06b), a feladat-DB-ben rögzítve.

## Elfogadás
- Új és már feliratkozott címre bájtra azonos státusz és válasz.
- Hibás bemenetre (cím, évfolyam) a 400-as válaszok változatlanok; adatbázis-hibára 500.
