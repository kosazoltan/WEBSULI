# SEC-02 — Nagy (150 MB) body csak hitelesített adminnak (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-02, magas).

## Probléma (mért)
A `server/index.ts` a 150 MB-os JSON/urlencoded parsert a munkamenet, a Passport és az admin-őr ELŐTT futtatja minden
POST/PUT/PATCH `/api/admin/`, `/api/studio/`, `/api/html-files` kérésre, ha a `Cookie` fejlécben szerepel a `connect.sid=`
szöveg (`lib/body-limits.ts` `needsLargeBody`). A süti hamisítható: helyi próbán 40 MB-os testtel hamis sütivel a szerver
41 943 051 bájtot dolgozott fel (+232 MB RSS), mielőtt a 401 megszületett; süti nélkül 413. Néhány párhuzamos 150 MB-os kérés
a 2 GB-os példányt kimeríti (teljes API-kiesés), belépés nélkül.

## Döntés
- A nagy parser CSAK a munkamenet + Passport UTÁN, hitelesített admin felhasználónak (`isAdminUser`) fut.
- Korai szakasz (`index.ts`): a nagy-body útvonalak (metódus + előtag) testét NEM dolgozza fel (halasztás); minden más a
  standard (1 MB) parsert kapja, változatlanul.
- Késői szakasz (`app-routes.ts`, közvetlenül a `setupAuth` után): a halasztott kérés admin esetén a nagy, mindenki másnak a
  standard parsert kapja (nagy testre 413, mielőtt bármi más futna).
- A süti-előszűrő (`hasSessionCookie`) megszűnik — nem védelem.

## Elfogadás
- Hamis `connect.sid` sütivel, nem admin kérésre a 1 MB feletti test 413 (a test nem kerül feldolgozásra).
- Hitelesített admin kérésre a 150 MB-ig terjedő test feldolgozódik (a Studio-képfeltöltés, mentés-import nem törik).
- GET/DELETE és a nem nagy-body útvonalak viselkedése változatlan.
