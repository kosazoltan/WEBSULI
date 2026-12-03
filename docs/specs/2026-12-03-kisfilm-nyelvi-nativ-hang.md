# KISFILM-NYELVI-NATIV-HANG — nyelvi leckék kisfilmjeiben az idegen nyelvű szegmenseket natív hang olvassa fel

**Feladat:** KISFILM-NYELVI-NATIV-HANG (szülő: KISFILM-HANG-TERMESZETES)
**Dátum:** 2026-12-03
**Állapot:** terv
**Alap:** a `feat/kisfilm-hang-elevenlabs` ág (KISFILM-HANG-TERMESZETES: ElevenLabs v4 Turbo OpenRouteren, Csaba/Vera) — az ág
még nincs a mainen (a lánca kétszer idegen, izoláltan zöld tesztfájlon bukott), ezért EGY PR-ban megy ezzel a változással.

## Tulajdonosi hibajelentés (2026-12-03, szó szerint)

„hiba: a nyelvleckék kisfilmjeiben az angol kifejezéseket magyarul olvassa fel ami ügye nem angol. megoldás csak a nyelvi
tananyagoknál mindig egy natív amerikai hang olvassa fel az angol kifejezéseket tagolva legyen a hang a nyelvekhez!!”

Kiegészítő utasítás (12-03): „ellenőrizd hogy az elkészült nyelvi filmek helyesek-e és javítsd” — a nyelvi kisfilmekre felülírja
a „kész kisfilmek maradnak” szabályt (audit + újrahangosító szkript; a tömeges futtatás a merge/élesítés után a fő sessioné).

## Mért ok

- A kódos kisfilm narrációja lépésenként EGY hangkérés a magyar narrátorral (`speakChecked(step.say, voice)`), előtte a
  `spokenHu` magyar kiejtés-átalakító a teljes szövegre fut. A forgatókönyv-prompt nem ismeri az idegen nyelvet, a `say` csak
  szöveg — így az angol szót (pl. „apple”, „Good morning”) a magyar hang magyarosan olvassa, a „3 apples”-ből „három apples” lesz.
- Élő előszűrés (fő session, 12-03): ~37 angol lecke, 286 kész kisfilm (251 kódos, 35 videós) érintett.

## Cél (EARS)

1. Nyelvkonfiguráció (`shared/clip-lang.ts`): tantárgykulcs (`subjectKeyOf`) → idegen nyelv: `angol` → `en`/`en-US`, natív
   ElevenLabs amerikai hang, OpenAI angol tartalékhang + angol utasítás; `nemet` (`de-DE`), `francia` (`fr-FR`) bejegyzés
   OpenAI-tartalékkal (natív ElevenLabs-hang env-ből: `LESSON_CLIP_NATIVE_VOICE_DE` / `_FR`; az `_EN` felülírja az alapot).
   WHEN a lecke tantárgya nem idegen nyelv, THEN semmi nem változik (prompt, hang, költség bájtra azonos).
2. Struktúrált jelölés: nyelvi leckénél a forgatókönyv-prompt egy kiegészítő blokkot kap: minden idegen nyelvű kifejezés
   `[en]…[/en]` címkében. A szerver szigorú elemzővel (nem találgatással) a címkét eltávolítja: a tárolt `say` tiszta szöveg
   (felirat, hosszkorlát, ábra-időzítés változatlan), a szegmensek a lépés `langSpans` mezőjébe kerülnek
   (`[{from,to,lang}]`, karakter-eltolás a `say`-ben). Hibás címke (be nem zárt, egymásba ágyazott, üres, más nyelv) → javító
   kör a meglévő hibalistával. A címke nélküli nyelvi forgatókönyv elfogadott (nincs mit natívan felolvasni).
3. Hang: a magyar szegmenseket a magyar narrátor (Csaba/Vera, a meglévő lánc), az idegen szegmenseket a NATÍV hang olvassa,
   „tagolva”: lassítva (`tempo` 0,9), előtte/utána 300 ms szünettel, mondatzáró írásjellel; a szegmensek mp3-ai ffmpeg-gel
   egy lépés-hanggá fűzve. A felirat a tiszta `say`, a szóidők (whisper) a kész, összefűzött hangból jönnek → szinkron marad.
4. A `spokenHu` a jelölt idegen szegmenst NEM alakítja (szám, mértékegység, képlet).
5. Tartaléklánc idegen szegmensre: OpenRouter ElevenLabs natív hang → OpenAI angol hang (angol utasítással) → közvetlen
   ElevenLabs (csak kulccsal, natív hang). SOHA nem magyar hang (Csaba/Vera/Aoede/nova magyar utasítással); ha egyik sem
   érhető el, a lépés (és a fejezet) sikertelen.
6. Hangkapu: a jelölt lépésnél a magyar felismerő eltérése az idegen szegmens betűszámával korrigált (a magyar rész hibája
   számít), így az angol szó nem okoz felesleges fizetős újrapróbát.
7. KISFILM-HANG-EGYSEG: az egységesítés a jelölt szöveggel hangosít újra (az idegen szegmens natív marad).

## Nem-cél

- Videós (`shots`) kisfilm gyártási útja (hibrid módban az angol tárgy a videós útra menne): ott a jelenet-szöveg más úton
  készül; az audit a 35 videós nyelvi kisfilmet jelenti, az újrahangosítás a kódos kisfilmekre készül (DÖNTÉS-KELL a videósokra).
- Az élesítés (Render env) és a tömeges újrahangosítás élő futtatása — a merge után a fő session.

## Audit + újrahangosítás (12-03 kiegészítés)

- `source/scripts/kisfilm-nyelvi-audit.mts` (csak olvas): a nyelvi tantárgyú leckék kész kisfilmjei; kisfilmenként egy olcsó
  modellhívás (JSON): van-e idegen szegmens (→ magyar hang olvasta = HIBA), angol nyelvhelyesség, tartalmi helyesség,
  képernyő ↔ narráció egyezés, és a JAVASOLT jelölt `say` lépésenként. Kimenet: `AUDIT.md` + `.json`, költségnapló.
- `source/scripts/kisfilm-nyelvi-ujrahang.mts`: az audit JSON-ból a kódos kisfilm `say`-ét (szükség esetén javított szöveggel)
  és `langSpans`-ét veszi, a jelenet/ábra változatlan, CSAK a hang készül újra (`revoiceCodeClip`). Idempotens (a már natív
  szegmenses kisfilm kimarad), megszakítható (állapotfájl), költségnapló, `--dry`, `--cap`. Élő írás csak `--write`-tal.
