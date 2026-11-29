# Spec: Kisfilm feltűnőbb megjelenítés

> Dátum: 2026-11-29 · Állapot: TERVEZETT  
> Tulajdonosi döntés 2026-11-29: „legyen feltűnőbb, pl. nagy gomb a fejezet elején / a lecke fejlécében"

## 1. Cél

A kész kisfilmek jelenleg kis kerek gombbal (`clip-btn`) láthatók a fejezetcím mellett.
A tulajdonos kéri, hogy feltűnőbb legyen:

1. **Fejezet-banner (`ClipChapterBanner`):** nagy kártya a fejezet `</h2>` után — az első
   kép előnézete (`clipMediaUrl(clip.shots[0].image)`), lejátszás-ikon, „Nézd meg a fejezet
   kisfilmjét!" felirat + a kisfilm címe. Csak kész kisfilmnél jelenik meg (régi leckéknél
   nincs clip, ott semmi).
2. **Hős-gomb a lecke fejlécében:** a `<header className="lesson-hero">` blokkban egy
   „Kisfilmek megnézése (N)" gomb, ahol N a kész kisfilmek száma. Csak ha van legalább egy
   kész kisfilm.

## 2. NEM cél

- A meglévő fejezetcím melletti kis gomb eltávolítása (megtartjuk).
- Régi leckékhez kisfilm generálás.
- A lejátszó (Clip2Player) módosítása.

## 3. Érintett fájlok

| Fájl | Változás |
|---|---|
| `client/src/lesson-runtime/clips/ClipContext.tsx` | `ClipChapterBanner` és `ClipHeroButton` export |
| `client/src/lesson-runtime/clips/lesson-clips.css` | `.clip-chapter-banner`, `.clip-hero-btn` stílusok |
| `client/src/lesson-runtime/LessonRuntime.tsx` | Banner beillesztés `</h2>` után; hős-gomb a header-ben |
| `client/src/lesson-runtime/LessonExperienceView.tsx` | Hős-gomb a fusion nézetben is |
| `tests/lesson-clips.spec.ts` | E2e: banner megjelenik, kattintásra lejátszó nyílik; hős-gomb megjelenik |
| Egységteszt (új) | `ClipChapterBanner` és `ClipHeroButton` renderelés |

## 4. Viselkedés

### ClipChapterBanner
- **Megjelenik:** ha a `clips` Map tartalmaz kész klipet az adott sectionIndex-hez.
- **Tartalom:** bal oldalon az első shot képe (100×75 px, border-radius), jobb oldalon „🎬 Nézd meg a fejezet kisfilmjét!" + kisfilm cím, és egy lejátszás gomb.
- **data-testid:** `clip-banner-{sectionIndex}` — ELTÉRŐ a meglévő `clip-play-{sectionIndex}`-től (Playwright strict mode).
- **aria-label:** `Kisfilm a fejezethez: {title}` — ELTÉRŐ a meglévő aria-label-ektől.
- **Kattintás:** `clips.open([sectionIndex])`.

### ClipHeroButton
- **Megjelenik:** ha van legalább egy kész kisfilm (`clips.clips.size > 0`).
- **Tartalom:** „🎬 Kisfilmek megnézése (N)" — nagy, feltűnő gomb.
- **data-testid:** `clip-hero-play`.
- **aria-label:** `Az összes kisfilm lejátszása`.
- **Kattintás:** `clips.open([...clips.clips.keys()].sort((a,b) => a - b))`.

### Mobil (≤560px)
- A banner teljes szélességű, kisebb kép (60×45).
- A hős-gomb szöveges marad (nem rejtjük el, mint a kis gombot).

## 5. Elfogadási feltételek (EARS)

- [ ] Kisfilm nélkül sem banner, sem hős-gomb nem jelenik meg.
- [ ] 1 kész kisfilm → banner az 1. fejezet után + hős-gomb (1).
- [ ] 2 kész kisfilm → 2 banner + hős-gomb (2).
- [ ] Banner kattintásra a lejátszó nyílik az adott fejezettel.
- [ ] Hős-gomb kattintásra az összes kész kisfilm sorban lejátszódik.
- [ ] Mobil ≤560px: banner és hős-gomb egyaránt megjelenik, olvasható.
- [ ] A meglévő kis gomb és a „Kisfilmek lejátszása" is megmarad, működik.
- [ ] TSC clean, lint clean, meglévő tesztek zöldek.
