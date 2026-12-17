# Végrehajtási jegyzet — REVIZIO-TELJES ellenőrzőlista

Terv: docs/specs/2026-12-02-revizio-teljes-ellenorzolista.md

## Lépések

1. Tételenkénti mérés (feladat-DB, pótlási terv, mainen lévő fájlok, nyitott / beolvadt PR-ok, mai D:/tmp-démonok, cronok).
2. A már most mérhető revíziós pontok mérése (R1–R16), eredmény a terv 2. szakaszában.
3. Eltérésekre PR / al-tétel / DÖNTÉS-KELL (terv 3–4. szakasz).

## Mérések

- `gyujt.py --fetch -q` rc=0; `revizio.py ellenoriz` → revízió #10.
- Hook-próba (4 hook × 8 eset) a mainen: kapu-hook 6/8 DENY.
- E2E-súlyok: 35/114 spec súly nélkül; mért artefaktum 114/114.
- `tukor-elteres.sh` 10/10 AZONOS; memória-index cron rc=0 a `vezerlo-regiszter` lépéssel.

## Eltérés a tervtől

- Nincs (csak dokumentum).
