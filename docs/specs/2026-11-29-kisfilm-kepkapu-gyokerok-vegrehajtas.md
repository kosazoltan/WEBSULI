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

## Eredmény (élő, 2026-11-29)

- **Újragyártás az ág kódjával (`_kepkapu-regen.mts`, a workerrel azonos DB-írás): 23/23 korábban bukott fejezet kész (100%)**;
  élő DB utána: 286 kész, 0 `failed`. 92 jelenet, 96 kép: 88 elsőre átment, 4 (mind `text`) a 2. fokon (célzott javítás) — átírás
  és tartalék nem kellett. A forgatókönyv 23-ból 10 fejezetnél kért javító kört (a 3 körös plafon alatt).
  Költségkeret miatt mozgókép NÉLKÜL (állókép + kameramozgás — érvényes kisfilm).
- **Létra-próba szándékosan bukásra hajlamos leírásokkal (`_kepkapu-letra.mts`)**: lándzsás hoplita-falanx → 3. fok (átírt,
  fegyvertelen jelenet) átment; ábécékártyás tanterem → első futásban a tartalékig jutott (a kalandos sáv stílusa a tantermet
  kanyonba tette → `matches:false`), a sávstílus javítása után a 3. fokon átment; feliratos bolti polc → elsőre átment.
- Költség: OpenRouter (szöveg + képkapu) ≈ 0,15 USD saját; OpenAI kép 135 db × ~0,05 USD ≈ 6,8 USD (becslés). Összesen
  ≈ 7 USD a 15 USD-s keretből. (Az OpenRouter-egyenleg két ugrása — 0,23 és 0,84 USD — a párhuzamosan futó éles workeré.)
- Hozzácsatolt kis szelet (tulajdonosi döntés, KISFILM-HANG-EGYSEG, külön commit): egy kisfilmben egy narrátorhang — ha egy jelenet
  hangja a Gemini (Aoede) hibája miatt az OpenAI (nova) tartalékból jön, a fejezet minden jelenete nova hangon készül újra
  (`unifyVoice`, a szolgáltató `speech(…, { only })` és `ttsOrder`); teszt: `tests/lesson-clip-hang-egyseg.test.ts`.
- Eltérés a tervtől: a kalandos sáv `imageStyle` kiegészült („a classroom stays a classroom”) — a létra-próba mérte gyökerokként.
