# Terv: kisfilm memóriaőr — a határ a nyugalmi plató fölé (KISFILM-ELAKAD)

## Mért tény (2026-11-29)

- Tulajdonosi jelzés: a legutóbbi lecke (16950f8f, publikálva 10:05Z) kisfilmjei ~30 perce „készülnek”, de nem halad.
- `lesson_clips`: a leckéhez egyetlen sor sincs. Render-napló: `[lesson-clips] a kör kimarad: a folyamat memóriája 346 MB (határ: 320 MB)`.
- Render-metrika: friss példány 190 MB → ~1 óra alatt 320–346 MB, utána plató. A 320 MB-os határ mellett ezután egyetlen kör sem fut.

## Megoldás

- `CLIP_RSS_LIMIT_BYTES` 320 → 512 MB. A példány 2026-11-29-én 2 GB-ra nőtt (tulajdonosi döntés): 512 + fejezet ~50 + átkódolás ~75 ≈ 640 MB ≪ 2 GB.
- Teszt: a határ a mért plató (346 MB) fölött, és határ + 125 MB ≤ 1 GB.

## Elfogadás

- A régi kódon a teszt bukik, javítva zöld; élesben a deploy után a kör lefut (`[lesson-clips] kör: … kisfilm kész`).

## Nem cél

- A kész kisfilmek újragyártása; a Render-példány méretének kódból állítása (a `render.yaml` `plan` csak a valós csomagot rögzíti).

## Szélső esetek

- Kisebb (512 MB-os) példányra visszaállás: a `render.yaml` `plan: standard` rögzíti a 2 GB-ot; ha mégis visszaállna, a memóriaőrt vissza kell venni (TRAP).
- Átkódolás közbeni RSS-növekedés: a sorból kivételkor újramérés (meglévő).

## Elfogadás (EARS)

- HA a folyamat RSS-e ≤ 512 MiB, AKKOR a kisfilm-kör lefut.
- HA a folyamat RSS-e > 512 MiB, AKKOR a kör kimarad, és óránként legfeljebb egy figyelmeztetés kerül a naplóba.
- AMIKOR a deploy él, AKKOR a Render-naplóban `[lesson-clips] kör:` sor jelenik meg (élő ellenőrzés a merge után, a feladat-DB-ben rögzítve).
