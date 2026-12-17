# KISFILM-NYELVI-DE-FR — végrehajtási jegyzet

Terv: docs/specs/2026-12-04-kisfilm-nyelvi-de-fr.md

## Sorrend
1. docs (ez + terv) → 2. RED teszt (`tests/lesson-clip-nyelvi-de-fr.test.ts`: német → Lea, francia → Anaïs natív ElevenLabs-hang,
   tagolás, a natív lánc az OpenRouter-hívásban ezt a hangot küldi, env-felülírás elsőbbsége, prompt-jelölés `[de]` / `[fr]`)
   → 3. kód: `shared/clip-lang.ts` (`nativeVoice` a `nemet` / `francia` bejegyzésben), az audit-szkript nyelvfüggetlen
   jelölési szabálya.

## Eltérés a tervtől
- Nincs.

## Ellenőrzés
Célzott tesztek + `npx tsc --noEmit -p .` + `npm run check:test` + eslint a változott fájlokra + `git diff --check` + preflight;
teljes kapu a láncban.

## Eredmény (2026-12-04)
- Fiók-hangok (`/v2/voices`): 32 hang, natív német / francia nincs. Könyvtári jelöltek (`/v1/shared-voices`, `language=de|fr`,
  `informative_educational`, éves használat szerint): de — Carola, Stephan, Petra, … Lea; fr — sok québeci (fr-CA, kizárva),
  fr-FR: Antoine, Anaïs, Koraly ….
- Próbahangok (OpenRouter `elevenlabs/eleven-v4-turbo`, mondatonként egy kérés, 0,9× + 300 ms, majd Whisper):
  `de-Carola-tagolt.mp3` 5,5 s „german”; `de-Lea-tagolt.mp3` 5,4 s „german” („Guten Morgen! Der Apfel. Ich heiße Anna.”);
  `fr-Anais-tagolt.mp3` 5,4 s „french” („Bonjour, la pomme. Je m'appelle Anna.”) — `D:/tmp/kisfilm-nyelvi/proba-defr/`.
  Ismeretlen hangazonosítóra az OpenRouter 400 „Unknown voice” → a könyvtári hang valóban szól. Közvetlen ElevenLabs (3.
  tartalék) a két hanggal: 200 / 200 (`direkt-Lea.mp3`, `direkt-Anais.mp3`). Költség: 0,009 USD (+ 13 karakter ElevenLabs-kredit).
- Választás: Lea (de-DE, fiatal, meleg — az angol Jessica párja), Anaïs (fr-FR standard, oktató).
- RED: 4 bukó / 1 zöld (a jelölés-prompt a nyelvi ágon már nyelvfüggetlen volt); GREEN: 32/32 (de-fr + angol natív + lib +
  elevenlabs tesztfájl), `tsc` 0, `check:test` 0, eslint 0, `git diff --check` tiszta.
- Élesítés: nincs env-változás (a hang a kódban); a 11 kész francia kisfilm újrahangosítása az angol ág szkriptjével a fő session
  döntése (a „kész kisfilmek maradnak” szabály vs. a 12-03-i „ellenőrizd és javítsd” nyelvi kiegészítés).
