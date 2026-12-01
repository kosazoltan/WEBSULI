# Session-relay TMPDIR MSYS-útvonal javítás

**Feladat:** SESSION-RELAY-TMPDIR (0000)
**Dátum:** 2026-12-01
**Állapot:** spec

## Cél

A `scripts/hermes/session-relay.sh` a `${TMPDIR}` alá írja a prompt-fájlt, amit a
`node.exe` (uj-session.mjs) olvas. Ha a `TMPDIR` MSYS-útvonal (pl. `/tmp`), a node
nem találja meg → exit 9 ("az új session nem indult").

## Nem-cél

- Az `uj-session.mjs` módosítása (a hívó felelőssége a natív út).
- Más szkriptek TMPDIR-kezelésének auditja (csak a session-relay.sh érintett).

## Megoldás

A prompt-fájl útvonalát `cygpath -m`-mel natív (forward-slash) útra alakítjuk, mielőtt
a node.exe kapná. Tartalék: ha `cygpath` nincs (nem Git Bash), az eredeti marad.

## Teszt

Bash-teszt: `TMPDIR=/tmp` mellett a konverzió natív útra (`C:/...` vagy `D:/...`)
alakít-e.

## EARS-elfogadás

- WHEN a session-relay.sh MSYS TMPDIR-rel fut, THEN a prompt-fájl útvonala natív
  Windows-útra alakul.
- WHEN a TMPDIR natív (D:/tmp), THEN változatlan marad.
- WHEN cygpath nem elérhető, THEN az eredeti érték marad (graceful fallback).
