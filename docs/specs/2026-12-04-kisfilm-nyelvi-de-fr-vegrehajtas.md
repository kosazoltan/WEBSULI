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
