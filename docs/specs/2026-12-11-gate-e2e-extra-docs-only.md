# GATE-E2E-EXTRA-DOCS — a csak dokumentumos PR-t ne buktassa az E2E-kiegészítő

Feladat: GATE-E2E-EXTRA-DOCS (lánc-egészség 12-11 19:31 / 20:02: „JAVITAS-NEM-HATOTT K03” — revteljes 19:29, secaudit 20:13).

## Mérés

`revteljes` (#825, 6 dokumentumfájl) és `secaudit` (#771): `gate:full` → `e2e-kiegeszito` FAIL 69,6 s. `.gate/e2e-extra.log`:
`Error: ..\.gate\e2e-local-invert.txt: Cannot read test list file: ENOENT`. A `.gate/e2e-summary.txt`: `scope=nincs — csak dokumentum`.

Gyökérok: a `gate:e2e --erintett` csak dokumentumos PR-nál (scope `nincs`) korán, böngésző nélkül kilép — a karantén- / platform-
inverz listát (`e2e-quarantine-invert.txt`, `e2e-local-invert.txt`) NEM írja meg. A `--extra` (e2e-kiegeszito) ettől függetlenül
elindul, és a nem létező listát adja a harness `--test-list-invert`-jének → ENOENT → FAIL. Nem a K03 (zárvárakozás) ismétlődése:
a K03-osztály a `full:e2e-kiegeszito` bukási helyről jött.

## Szabály

- R1 `--extra`: ha az ugyanerre a HEAD-re írt `e2e-summary.txt` `scope=nincs`, a kiegészítő is kihagyott (exit 0, napló-sor).
- R2 `--extra`: ha egyik inverz lista sincs meg (és nem R1), a kiegészítő maga készíti el a listázással (mint a fő E2E), nem bukik.
- R3 Minden más esetben a viselkedés változatlan.

## Elfogadás

- A1 `extraPlan` egységteszt: R1 (azonos fej → skip; más fej → nem skip), R2 (nincs lista → `needList`), R3 (van lista → az a lista).
