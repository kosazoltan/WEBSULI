# Végrehajtás: kisfilm — a kezdőkép-kapu és a bukott fejezetek gyökerokai

Terv: docs/specs/2026-11-29-kisfilm-kepkapu-gyokerok.md

## Mért bukási taxonómia (100 bukás: Render-napló 7 nap 78 + helyi pótló naplók 22; DB: 23 `failed` sor)

| Kategória | Db | Gyökerok | Javítás |
|---|---|---|---|
| szöveg a képen | 44 (+3) | írást / jelet hordozó tárgy a leírásban; az újrapróba ugyanazt az utasítást küldi; nincs átírás, nincs tartalék | képlétra: célzott javítás → átírás → tartalék |
| `matches:false` | 32 | a kapu betű szerinti (darabszám, kellék), a tiltott írás hiányát is eltérésnek veszi | kapu-kalibráció (24 képen mérve 22/24 → 24/24) + képlétra |
| `unsafe:true` | 10 (+3) | a képutasítás nem tiltja a fegyvert, a kapu igen | fegyvertilalom a képutasításban és a forgatókönyv-kapuban + képlétra |
| say > 480 karakter | 8 | 1 javító kör, számok nélküli hibaüzenet | 3 kör, jelenetenkénti hossz a javító üzenetben |
| új szám | 1 | 1 javító kör | 3 kör |
| kép HTTP 400 | 1 | a képhiba azonnal buktat | egy létrafok |
| kapu: nincs válasz | 1 | ugyanaz az újrakép | egy létrafok, célzott kiegészítéssel |
| ffmpeg | 0 (17 állóképes jelenet) | memóriaőr 320 MB | már javítva (#685, 512 MB) |
| (kalibráció) HTML-jel | 1/8 | a `<`/`>` relációjelet HTML-nek veszi | csak valódi címke tilos; `say`-ben szavakkal |
| (kalibráció) sorszám | 1/8 | dátum-sorszám, 1 javító kör | 3 kör |

## Lépések

1. `source/shared/clip-style.ts`: `CLIP_IMAGE_COMMON` fegyver / zászló / címer tilalom; `clipImageFix`, `CLIP_FALLBACK_SCENE`,
   `clipImagePrompt(brief, band, fix?)`; `CLIP_PROMPT_VERSION = 4`.
2. `source/shared/lesson-clip.ts`: HTML-tilalom csak valódi címkére, `say`-ben relációjel szavakkal; `CLIP_IMAGE_WEAPON` a
   forgatókönyv-kapuban.
3. `source/server/lesson-clips-providers.ts`: kalibrált `matches`; `frameQaVerdict` a jelzőket is visszaadja.
4. `source/server/lesson-clips.ts`: `sceneFirstFrame` (4 fokú létra), `rewriteSceneBrief`, `writeDraft` 3 kör, fejezetenkénti
   hívásszám + becsült USD a naplóban (`clipChapterCostUsd`).
5. Tesztek: `tests/lesson-clip-kepkapu.test.ts` (új ágak), a meglévő stats-elvárások frissítése; tsc 0, eslint 0.
6. Élő mérés: a 23 bukott fejezet újragyártása az ágról (`clip-one`), siker-arány és költség a feladat-DB-be.
