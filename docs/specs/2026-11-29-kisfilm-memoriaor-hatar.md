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
