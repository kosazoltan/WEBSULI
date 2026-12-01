# KISFILM-AOEDE-UJRAHANG — a Nova-hangú kódos kisfilmek hangja Aoede-re

**Feladat:** KISFILM-AOEDE-UJRAHANG (szülő: KISFILM-KODBOL-POTLAS)
**Dátum:** 2026-12-01
**Állapot:** terv

## Mért helyzet

Élő DB 12-01: 56 kész kódos kisfilm; ebből 43 a 11-30 23:00Z utáni pótlásból — a pótlás naplója szerint mind az 501 lépéshang
`openai/nova` (a Gemini 402-t adott a számlázási fiók váltása alatt). Tulajdonosi döntés: a kisfilm hangja Aoede (Gemini).

## Cél

- A kész kódos kisfilm forgatókönyve (cím, lépések, ábrák) változatlan; CSAK a hang készül újra Gemini/Aoede-del, a tempó és a
  szóidők a meglévő gyártási úton (`makeChapterCodeClip`) — szöveghívás nélkül (a tárolt forgatókönyv a „válasz”).
- `revoiceCodeClip` (server/lesson-clips-code.ts): csak `gemini` szólhat (`only`), a szöveghívás-számláló 0.
- `scripts/kisfilm-ujrahang.mts --since <ISO> [--dry] [--cap USD] [--max N]`: a `--since` után készült kész kódos kisfilmeket
  hangolja újra, a kisfilm-zár alatt; a régi hang a médiatárban árva lesz, a meglévő árva-takarítás viszi el. HTTP 402 vagy
  bármely hang-hiba → megáll (nincs csendes tartalék).

## Nem-cél

- Új forgatókönyv / új változat; a hiányzó kisfilmek pótlása (az a `kisfilm-kod-potlas.mts`).

## EARS-elfogadás

- WHEN egy kész kódos kisfilmet újrahangolunk, THEN a lépések szövege és sorrendje azonos, a hangazonosítók újak, szöveghívás nincs.
- WHEN az újrahangolás fut, THEN minden hangkérés `only: "gemini"`.
- WHEN a Gemini-hang nem készül el, THEN a kisfilm változatlan marad, és a szkript megáll.
