# KISFILM-KLIP-HANG-TAROLAS — a kisfilm tárolja, melyik hang mondta fel

Szülő: KISFILM-AOEDE-UJRAHANG. Kapcsolódó: KISFILM-NYELVI-UJRAHANG (feat/kisfilm-nyelvi-de-fr, még nem beolvadt).

## Cél és ok

Az áthangolók (Aoede-újrahang `scripts/kisfilm-ujrahang.mts`, nyelvi újrahang) ma nem tudják, melyik kész kisfilm milyen hangon
szól: a `--since` óta készült MINDEN kódos kisfilmet újrahangolnák (mért 12-02: 1376 vár), akkor is, ha az már a célhangon
(pl. `gemini/Aoede`) készült. Ez kvóta- és pénzpazarlás, és sérti a tulajdonosi szabályt: „a már elkészült kisfilmek maradjanak
úgy, ahogy vannak”.

## Felmérés (mért, origin/main 08297998)

- Hang-mező NINCS: a jelenetek/lépések átmeneti `tts` jelölője (a hangot adó szolgáltató neve, `lesson-clips-providers.ts`
  `Object.assign(bytes, { tts: step.name })`) a kisfilm összeállításakor levágódik (`steps.map(({ tts: _tts, ...s }) => s)`),
  a hang neve (Vera / Csaba / Aoede / nova) csak a naplósorban él (`hang: elevenlabs/Csaba`).
- A `lesson_clips.clip` JSON sémái (`clip2Schema`, `codeClipSchema`) `.strict()`-ek, és a szerver a kész sort a sémával
  szűri (`servableClips`, `clipTodo`): ismeretlen kulcsú kész kisfilmet a RÉGI kód érvénytelennek lát és ÚJRAGYÁRT. Egy
  automatikus visszaállás (élő próba FAIL → rollback) így minden új kisfilmet újragyártatna — ezért a hang NEM a JSON-ba kerül.

## Döntés: új oszlop `lesson_clips.voice`

- Migráció `source/migrations/0052_lesson_clip_voice.sql` (0050 a mainen, 0051 a nyitott #837 `fix/kisfilm-napi-keret`
  `producer` oszlopa): `ALTER TABLE lesson_clips ADD COLUMN IF NOT EXISTS voice varchar(160)`. Additív, NULL-ozható,
  idempotens; a régi kód nem olvassa (visszaállás biztonságos). **A migráció a merge előtt tulajdonosi jóváhagyást kér
  (G4.5, `tulajdonos-jovahagyta` címke).**
- Formátum (`source/shared/clip-voice.ts`): `<szolgáltató>/<hang>` (pl. `elevenlabs/Vera`, `gemini/Aoede`, `openai/nova`);
  vegyes narráció (sikertelen egységesítés) `+`-szal (`gemini/Aoede+openai/nova`); natív nyelvi szegmensek `|<nyelv>=<szolg>/<hang>`
  (`elevenlabs/Vera|en=elevenlabs/Rachel`). NULL = ismeretlen (a mező előtt készült, vagy a hang nem határozható meg).
- Töltés: a hangszolgáltató a bájtokon a hang nevét is visszaadja (`ttsVoice`); a fejezet egy rögzítővel gyűjti a
  szolgáltató → hangnév párokat, a kész (egységesített) jelenetek `tts`-éből áll össze a címke; a `store.upsert` írja.
  Sikertelen sor: NULL. Az áthangoló a saját írásánál az új hangot írja.
- Szűrés: `clipVoiceSatisfies(tárolt, cél)` — csak akkor igaz, ha a narráció EGYETLEN hangja a cél (és a cél natív nyelvei
  egyeznek). Az Aoede-áthangoló (`kisfilm-ujrahang.mts`) a `gemini/Aoede` kisfilmeket kihagyja és megszámolja; ismeretlen
  (NULL) hang = áthangolandó (a mai viselkedés).
- Nyelvi újrahang: a szkript (`kisfilm-nyelvi-ujrahang.mts`) csak a defr ágon létezik; a közös segéd a mainre kerül, a bekötés
  a defr beolvadása után (külön tétel).

## Visszamenőleges kitöltés (egyszeri, DRY-RUN)

`source/scripts/kisfilm-klip-hang-backfill.mts`: a helyi gyártási naplókból (`D:/tmp/kisfilm-kodbol-potlas/**`,
`D:/tmp/kisfilm-aoede/*`, …) a soros futások `hang: <szolg>/<hang>` sorait a fejezet lezáró soráig (`kódos kész: <lecke> / N.
fejezet`, `[ujrahang] … kész`) gyűjti, és a kész élő sorhoz CSAK akkor rendel hangot, ha (1) a lecke+fejezet egyezik, (2) a lezáró
napló ideje a sor `updated_at`-jéhez ±120 s-on belül van, (3) pontosan egy ilyen esemény van, (4) az esemény hangja egyértelmű
(egy hang). Minden más: ismeretlen (NULL marad), okkal. Alapból csak olvas (dry-run, kimenet: hány klip melyik hanggal);
`--write` csak a migráció élesítése után, feltételes `UPDATE … WHERE voice IS NULL AND updated_at = <mért>`.

## Elfogadás

- RED → GREEN: a kész kódos és videós kisfilm sora a hangot tárolja (egy hang, vegyes, ismeretlen esetek), sikertelen sor
  NULL; az Aoede-áthangoló a célhangú sort kihagyja; a napló-elemző determinisztikus.
- `npm run check`, `npm run check:test` zöld; preflight zöld; backfill dry-run számai a PR-leírásban.
