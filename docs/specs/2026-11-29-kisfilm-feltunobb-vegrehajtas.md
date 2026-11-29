# Végrehajtási utasítás: Kisfilm feltűnőbb megjelenítés

> Terv: docs/specs/2026-11-29-kisfilm-feltunobb.md

## Fázisok

### 1. Docs commit
- `2026-11-29-kisfilm-feltunobb.md` (terv) + ez a végrehajtási fájl.

### 2. RED teszt commit
- `tests/lesson-clips.spec.ts`: új tesztek:
  - „banner megjelenik kész kisfilmnél" — `serveV2` → `clip-banner-0` látható, kép + szöveg.
  - „banner kattintásra lejátszó nyílik" — `clip-banner-0` kattintás → `clip-player` megjelenik.
  - „hős-gomb megjelenik a fejlécben" — `clip-hero-play` látható, szöveg „Kisfilmek megnézése (1)".
  - „kisfilm nélkül nincs banner és nincs hős-gomb" — `clip-banner-0` count=0, `clip-hero-play` count=0.

### 3. Kód commit
- `ClipContext.tsx`: `ClipChapterBanner` és `ClipHeroButton` komponensek exportálása.
- `lesson-clips.css`: `.clip-chapter-banner` és `.clip-hero-btn` stílusok.
- `LessonRuntime.tsx`: `ClipChapterBanner` beillesztés a `</h2>` utáni sorba; `ClipHeroButton` a `<header>` blokk végébe.
- `LessonExperienceView.tsx`: `ClipHeroButton` a fusion nézetben.

### Eltérés a tervtől
Nincs ismert eltérés.
