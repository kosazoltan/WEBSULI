# KISFILM-NYELVI-NATIV-HANG — végrehajtási jegyzet

Terv: docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md

## Sorrend
1. docs (ez + terv) → 2. RED tesztek (`tests/lesson-clip-nyelvi-nativ-hang.test.ts`) → 3. kód:
   `shared/clip-lang.ts` (nyelvkonfig, jelölés-elemző), `shared/hu-numbers.ts` (jelölt szegmens kihagyása), `shared/clip-scene.ts`
   (`langSpans`), `server/lesson-clips-code.ts` (prompt-blokk csak nyelvi leckénél, elemzés, szegmentált hang),
   `server/lesson-clips.ts` (hangkapu-korrekció, `unifyVoice` szövege), `server/lesson-clips-tts.ts` (`mp3Concat`),
   `server/lesson-clips-providers.ts` (natív idegen lánc) → 4. audit + újrahangosító szkript → 5. fizetős próba (≤1 USD).

## Eltérés a tervtől
- Az ElevenLabs-ág (KISFILM-HANG-TERMESZETES) nincs a mainen, nincs távoli ága sem: erre épül, egy PR-ban.

## Ellenőrzés
Célzott tesztek + `npx tsc --noEmit -p .` + `npm run check:test` + eslint a változott fájlokra + preflight; teljes kapu a láncban.

## Eredmény (2026-12-03)
- Kód: `shared/clip-lang.ts` (nyelvkonfig: angol → ElevenLabs „Jessica” en-US, OpenAI „coral” angol utasítással; német/francia
  OpenAI-tartalékkal + `LESSON_CLIP_NATIVE_VOICE_EN|DE|FR` env-felülírás; szigorú `[en]…[/en]` elemző), `server/lesson-clips-lang.ts`
  (szegmentált hang + videós újrahangosítás), `mp3Concat`, natív lánc a szolgáltatókban, `langSpans` a kódos lépésben.
- Mért kiejtési csapda (próba): a natív hang a magányos „I.”-t római számként („one”) olvasta → angol „I” → „i.” (teszt).
- Audit (`scripts/kisfilm-nyelvi-audit.mts`, claude-haiku-5.5, 0,353 USD): 42 nyelvi lecke, 276 kész kisfilm (241 kódos, 35 videós);
  224 kisfilmben (1119 lépés/jelenet) idegen szegmenst olvasott magyar hang; nyelvhelyességi hiba 7, tartalmi 8, képernyő ↔ narráció
  eltérés 29 kisfilm; 11 kisfilmre szövegjavítás. A modell jelölését a szkript szó szerint ellenőrzi (19 elutasított egység egy célzott
  második hívással javítva, 0 maradt). Kimenet: `D:/tmp/kisfilm-nyelvi/AUDIT.md` + `audit.json`.
- Újrahangosítás (`scripts/kisfilm-nyelvi-ujrahang.mts`): `--dry` becslés 224 kisfilm ≈ 6,8 USD (mért/becsült ≈ 1,2 → ≈ 8 USD,
  egységesítéssel legfeljebb ×2), `--cap` alapérték 15 USD. Próba (`--local`, élő írás nélkül) 3 kisfilm ≈ 0,13 USD:
  `D:/tmp/kisfilm-nyelvi/proba/`.
- Élesítés a merge után (fő session): `LESSON_CLIP_TTS_PRIMARY=openrouter-elevenlabs` (ha még nincs), deploy, majd
  `bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-ujrahang.mts --write` (a `source/`-ból).
- A képernyő ↔ narráció eltéréseket (29) az újrahangosítás nem javítja (a jelenet/ábra változatlan — tulajdonosi szabály);
  az AUDIT.md listázza őket.
