# KISFILM-NYELVI-UJRAHANG — hang-oszlop (#866) és költségplafon a jelölés-javításra

Kapcsolódó: docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md, docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md (#866),
felmérés: `D:/tmp/kisfilm-nyelvi/ujrahang-felkeszultseg.md` (2026-12-09, 4–6. pont).

## Probléma (mérve)

1. **voice/producer NULL a nyelvi újrahang után.** A `feat/kisfilm-nyelvi-de-fr` ág `scripts/kisfilm-nyelvi-ujrahang.mts` upsertje
   (`{...row, status, clip, model}`) a #866 (`lesson_clips.voice`, `producer`) beolvasztása után a `voice`-t a régi értéken hagyja
   (élesben mind a 276 nyelvi kisfilmnél NULL — `_elo-hang.mjs`, csak olvasás), a `producer`-t NULL-ra írja. A narrátor-áthangoló
   (`scripts/kisfilm-ujrahang.mts`, `revoiceTodo`) a NULL hangot „áthangolandónak” veszi → a natív szegmenses kisfilmet egy későbbi
   futás felülírhatná (a natív angol/francia szegmensek elvesznének).
2. **Natív hang címkéje.** A #866 formátuma (`<narrátor>|<lang>=<szolgáltató>/<hang>`) ismeri a natív szegmenst, de a hangrögzítő
   (`recordChapterVoice`) csak a magyar narrátort látja; a natív lánc bájtjain nincs hangnév. A francia natív hang neve (`Anaïs`) a
   címke-regexen (`[A-Za-z0-9 _.-]`) elbukik.
3. **OpenRouter-ElevenLabs narrátor.** Az ág narrátora `openrouter-elevenlabs/Csaba|Vera` (ugyanaz az ElevenLabs-hang OpenRouteren
   át); a tulajdonos választotta hangok listája (`OWNER_CHOSEN_VOICES`) csak az `elevenlabs/…` címkét ismeri → az Aoede-áthangoló
   ezeket is áthangolná.
4. **`--repair-marks`: nincs költségplafon, az `audit.json` helyben felülíródik** (`kisfilm-nyelvi-audit.mts:118-136`, `save()`),
   mentés nélkül.

## Megoldás

- `shared/clip-voice.ts`: a hangnév Unicode-betűt is elfogad (`Anaïs`); `clipVoiceHasNative()`; az `OWNER_CHOSEN_VOICES` az
  `openrouter-elevenlabs/Vera|Csaba` címkét is tartalmazza (ugyanaz a tulajdonosi ElevenLabs-hang).
- `server/lesson-clips-voice.ts`: a rögzítő a natív láncot (`foreignSpeech`) is figyeli; a címke `narrátor|en=<natív>` (a csak-natív
  lépés nem számít narrátornak). `revoiceTodo` a natív szegmenses sort (címkében `|<lang>=`, vagy a sor `native` jelzője —
  `langSpans` a kódos kisfilmben) SOSEM adja vissza.
- `server/lesson-clips-providers.ts`: a natív lánc bájtja `ttsVoice`-t is kap. `server/lesson-clips-lang.ts`: a videós natív
  újrahang eredménye `voice`-t ad.
- `scripts/kisfilm-nyelvi-lib.ts` `nativeRevoiceRow()`: a nyelvi újrahang upsert-sora `producer: "revoice"` és `voice` = a rögzített
  címke, hiányában a rögzített narrátor (`<only>/<osztály szerinti hang>`). `scripts/kisfilm-ujrahang.mts`: a `native` jelzőt
  lekérdezi és átadja.
- `--repair-marks`: `--cap <USD>` (alap 1) a futás költésére (kisfilmenként a legdrágább eddigi javítás, min. 0,02 USD foglalva),
  megállás okkal; az `audit.json` első felülírása előtt `audit.json.bak-<időbélyeg>` mentés (a teljes auditnál is).

## Nem-célok

- Új oszlop / migráció nincs (a #866 oszlopai elegek). Éles futtatás (fizetős) nincs — a lépéslista a jelentésben.
- A 12-05 előtti `elevenlabs/…` kisfilmek és a nem nyelvi kisfilmek viselkedése nem változik.
- A videós kisfilmek újrahangosítása: a 12-03-i spec „Nem-cél” sora DÖNTÉS-KELL; ez a szelet nem dönt, csak a hangcímkét adja.

## Szélső esetek

- Csak idegen szöveges lépés (`[en]I see her.[/en]`): a lépés `tts`-e natív → nem narrátor; a címke a többi lépés narrátorából.
- Natív láncon tartalék (openai-native): a címke a ténylegesen szóló natív szolgáltató (többség).
- A rögzítő nem ad címkét (pl. ismeretlen szolgáltató): a narrátor rögzített (`only` pin), a címke narrátor-only, nem NULL.
- `--repair-marks --cap 0`: egy hívás sem indul, az `audit.json` nem íródik felül hibás állapotra.

## EARS

- AMIKOR a nyelvi újrahang egy kisfilmet ír, a rendszer a sorba `producer = 'revoice'`-t és nem üres `voice`-t ír.
- AMIKOR natív szegmens szólt, a `voice` tartalmazza a `|<lang>=<szolgáltató>/<hang>` részt.
- HA a sor hangcímkéje natív részt tartalmaz VAGY a kódos kisfilm lépésein `langSpans` van, a narrátor-áthangoló NEM veszi fel.
- AMIKOR a `--repair-marks` a következő kisfilm foglalásával túllépné a `--cap`-et, a rendszer megáll és kiírja az okot.
- MIELŐTT az audit-szkript az `audit.json`-t először felülírja, a rendszer `audit.json.bak-<időbélyeg>` másolatot készít.
