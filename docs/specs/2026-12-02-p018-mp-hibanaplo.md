# P-018 — többjátékos (élő meccs) hibanapló

Feladat-DB: P-018 (Párbaj JM3b). Tulajdonosi döntés (2026-12-02, űrlap), szó szerint: „Ezt az admin kibekapcsolgatást, egy döntés
már született, hogy hagyjuk bekapcsolva a játékok közt majd megmérjük, helyezze egy hibalogot ebbe a szakaszba, és akkor látni
fogjuk, hogy van-e javítandó.” Következmény: `MP_MODE` marad `on` mindenkinek (Render env mérve 2026-12-02: `MP_MODE=on`); az
admin-pilot PR (#830) lezárva, ága törölve. Helyette: a meccs-hibák struktúrált rögzítése és admin-összesítő.

## Követelmények (EARS)
- **E1** — WHEN a szerver a valós idejű rétegben elutasít / hibát jelez (`metrics.reject(code)`: kézfogás, üzenet, korlát,
  belső hiba), THE rendszer SHALL egy hibaeseményt rögzíteni: oldal `server`, típus (csatlakozás `connect`, szinkron `sync`,
  megszakadás `disconnect`, érvénytelen állapot `invalid-state`, socket `socket`, belső `internal`, egyéb `other`), kód.
- **E2** — WHEN egy meccs megszakítva ér véget (`aborted`), THE rendszer SHALL `server / disconnect / MATCH_ABORTED[_<ok>]`
  eseményt rögzíteni.
- **E3** — WHEN a kliens (`rtClient`) csatlakozási hibát (`connect_error`), nem kért szétkapcsolást (`disconnect` ok ≠
  `io client disconnect`), szerver `error` eseményt vagy sorrenden kívüli szobaállapotot lát, THE kliens SHALL egy
  `POST /api/mp-error` `{ kind, code }` jelzést küldeni — oldalanként legfeljebb 20, azonos kulcs 30 s-on belül egyszer.
- **E4** — THE végpont SHALL csak engedélyezett típust és `[A-Za-z0-9_.:-]{1,40}` kódot fogadni (más kód → `OTHER`),
  Origin/Referer-engedélylistával és IP-korláttal (30 / perc) őrizve; személyes adatot (név, e-mail, IP, szobakód) nem tárol.
- **E5** — THE rögzítés SHALL memóriában összesíteni (kulcs: oldal + típus + kód, legfeljebb 200 kulcs, túlcsordulás →
  `OVERFLOW`) és percenként EGY UPSERT-tel írni a meglévő `error_logs` táblába (`error_type = mp:<oldal>:<típus>`,
  `fingerprint` = a kulcs md5-je, `occurrence_count += n`, `last_seen_at`; `email_sent = true` → levelet nem küld).
- **E6** — THE admin `GET /api/admin/mp-errors` SHALL az összesítőt adni: hibatípus × kód × darab × első / utolsó előfordulás.
- **E7** — Megőrzés: a `error_logs` tábla a P-054 J10B elfogadott szabálya alá esik (utolsó előfordulás után 90 nap; a söprés
  2026-12-16-ig dry-run, utána P-054-J10C élesíti) — külön törlő kód itt nincs.
- **E8** — Teszt / E2E környezetben (nincs bekötött író) a rögzítés csak memóriában összesít, adatbázisba nem ír.

## Hatókörön kívül
Az `MP_MODE` értékének módosítása; a meccs-logika javítása (a napló mutatja meg, kell-e); kliens-felület az admin-összesítőhöz
(az admin API elég az első méréshez).

## Beolvasztás előtti pontosítás

E3–E4. A szerver error eseményéről is érkezzen jelzés. A formailag helyes kód is tartalmazhat nevet, szobakódot vagy IP-címet, ezért csak az ismert protokoll- és kapcsolathibák mehetnek át. Ismeretlen értékből OTHER lesz.
E5–E6. A túlcsordulás a teljes keret része, oldalanként egy fenntartott hellyel. Egyetlen atomi SQL-művelet írja a teljes köteget. A soros ürítés hiba esetén visszateszi a számlálókat, az admin összesítő hibát jelez. Leálláskor a kapcsolat lezárása előtt legyen záró ürítés.
