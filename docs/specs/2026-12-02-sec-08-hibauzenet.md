# SEC-08 — 5xx-válaszok: belső hibaszöveg kiszűrése (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-08, alacsony).

## Probléma
Kb. 56 kezelő `res.status(500).json({ message: err.message })`-t ad (pl. a nyilvános `/api/html-files*`). Az `index.ts`
`res.json`-szűrője csak a `Failed query:`, `does not exist`, `violates` szövegre cserél általános üzenetre. Átjut például
a hálózati hiba (`connect ECONNREFUSED 10.x.x.x:5432`, `ETIMEDOUT`, `ENOTFOUND <gépnév>`), az SQL-szintaxis- / oszlophiba,
a Neon / Postgres hitelesítési hiba, a JS-belső hiba (`Cannot read properties of undefined`) és a fájlútvonal / stack.

## Döntés
- A szűrő tiszta függvénybe kerül (`server/lib/error-response.ts` `sanitizeServerErrorMessage`), bővített mintalistával
  (DB, hálózat, JS-belső, útvonal/stack). Egyezésnél a válasz „Szerver hiba történt”. A szándékos magyar
  felhasználói üzenetek (pl. „Nem sikerült feliratkozni…”) érintetlenek.
- Az `index.ts` a függvényt hívja (élesben; fejlesztői módban a nyers üzenet marad, mint eddig).

## Elfogadás
- A felsorolt belső hibaszövegek mind „Szerver hiba történt”-re cserélődnek; a magyar felhasználói üzenetek nem.
