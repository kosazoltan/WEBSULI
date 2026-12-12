# KISFILM-HANG-TERMESZETES — ElevenLabs v4 Turbo (OpenRouter) kisfilm-hang + magyar kimondási átalakító

**Feladat:** KISFILM-HANG-TERMESZETES
**Dátum:** 2026-12-02
**Állapot:** terv

## Mért ok

- Kutatás és mért mintapróba: `D:/tmp/kisfilm-hang/JELENTES.md` (57 hangfájl, 0,247 USD). A mostani lánc (Gemini Aoede →
  OpenAI Nova) a Gemini napi kvótája (Tier 1 ≈ 100 kérés/nap, egy kisfilm ≈ 11 kérés) miatt szinte mindig Nova-hangon szól, a
  `gpt-4o-mini-tts` pedig **2027-01-06-án megszűnik**.
- Az OpenRouter OpenAI-alakú `POST /api/v1/audio/speech` végpontja a meglévő `OPENROUTER_API_KEY`-jel az ElevenLabs Eleven v4
  Turbót a saját magyar Csaba / Vera hangazonosítónkkal adja (mérve: F0 Csaba 134–136 Hz, Vera 209 Hz), napi plafon nélkül,
  40 USD / 1M karakter. Bizonyítottan működő kéréstörzs (`work/gen.py`): `{"model": "elevenlabs/eleven-v4-turbo",
  "input": <szöveg>, "voice": <hangazonosító>, "response_format": "mp3"}` → mp3-bájtok (szóidő nincs a válaszban).
- Kiejtési hibák (JELENTES.md 3.2): az élő kisfilm „40 km/h”-t „kilométer hálús”-nak mondja; a képleteket (HCl, H₂O) több
  szolgáltató szóként olvassa („H cél”); a tizedes tört „nulla vessző öt”. A meglévő `spokenHu` (shared/hu-numbers.ts) a
  számjegyeket szóra írja, de a képletet szétszedi („H2O” → „HkettőO”), a mértékegységhez nem nyúl, és „kettő egész”-et ad.

## Tulajdonosi döntés (2026-12-02, űrlap)

Kisfilm-hang = ElevenLabs Eleven v4 Turbo az OpenRouteren át. Felsős (5–12. évfolyam): Csaba (`TCjj4QxGBFJeq0ODYm1f`), alsós
(1–4.): Vera (`xjlfQQ3ynqiEyRpArrT8`), egymás tartalékai. Ez felülírja a Gemini-Aoede elsődleges / OpenAI-Nova tartalék irányt.

## Cél

1. Új hangszolgáltató a meglévő láncban: `openrouter-elevenlabs` (a lecke évfolyamához tartozó hang) és
   `openrouter-elevenlabs-alt` (a másik hang). Kapcsoló: `LESSON_CLIP_TTS_PRIMARY=openrouter-elevenlabs` → sorrend
   Csaba/Vera → a másik ElevenLabs-hang → Gemini (Aoede) → OpenAI (Nova) → (közvetlen ElevenLabs, ha van kulcs). Az alap (kapcsoló
   nélkül) VÁLTOZATLAN: Gemini → OpenAI → ElevenLabs; az élesítés env-vel megy.
2. Hangválasztás évfolyam szerint: `clipVoiceForClassroom(classroom)` — 1–4. évfolyam Vera, minden más (5–12., 0 / ismeretlen /
   nem egész) Csaba. A videós és a kódos kisfilm is ezt használja (eddig a sáv adta: az `adventure` sáv a 3–5. évfolyam, így az
   5. évfolyam Verát kapott volna).
3. Hangegység (KISFILM-HANG-EGYSEG) marad: a két ElevenLabs-hang külön szolgáltatónév a láncban, így a vegyes (Csaba + Vera, vagy
   ElevenLabs + Gemini) kisfilmet a meglévő `unifyVoice` egy hangra hozza.
4. Párhuzamosság ≤ 2 (a mért mintapróba szerint), átmeneti hibára (429 / 5xx) a meglévő újrapróba, 402 a meglévő
   fizetésihiba-riasztás (KISFILM-HANG-402).
5. Tempó és időzítés változatlan: ×1,05 mesélő-tempó, 75 s-os plafon és atempo-igazítás, szóidő a meglévő `whisper-1` úton (az
   OpenRouter-válaszban nincs szóidő), a hangkapu a független OpenAI-felismerő.
6. Költségkönyvelés: az ElevenLabs-hívás díja karakterár szerint (40 USD / 1M kimondott karakter) kerül a fejezet
   költségnaplójába (`ttsUsd`); a többi szolgáltató a régi egységárral (0,002 USD / hívás) — kapcsoló nélkül a szám változatlan.
7. Magyar kimondási átalakító (`spokenHu`, minden szolgáltatóra, determinisztikus, csak ismert minták):
   - kémiai képlet → betűnevek kötőjellel: „HCl” → „há-cé-el”, „H2O” / „H₂O” → „há-kettő-o”, „Na₂CO₃” → „en-á-kettő-cé-o-három”;
     ion: „Cl⁻” / „Cl-” → „cé-el mínusz”, „H3O+” → „há-három-o plusz”, „Ca²⁺” → „cé-á kettő plusz”. Képletnek csak a teljes
     egészében vegyjelekből álló szó számít, ha van benne szám / töltés / kétbetűs vegyjel (és legalább két nagybetű vagy szám),
     vagy a szűk engedélylistán van (CO, NO, HF, KOH). Egyetlen vegyjel („Na”, „Te”, „Be” — magyar szavak) és csupa egybetűs
     nagybetűs rövidítés (római szám: „IV”, „VI”) NEM alakul;
   - mértékegység csak számjegy után: km/h → kilométer per óra, m/s → méter per szekundum, km, m, cm, mm, kg, g, dkg, l, dl, ml,
     °C → Celsius-fok, ° → fok, % → százalék (és néhány fizikai: N, J, W, kW, kWh, Pa, Hz); a kötőjeles rag hozzátapad, a szóvégi
     a/e megnyúlik („40 km/h-val” → „negyven kilométer per órával”, „20 %-kal” → „húsz százalékkal”);
   - negatív szám: „−5” → „mínusz öt”;
   - tizedes tört: „2,25” → „két egész huszonöt század” (a „kettő” → „két” csak az „egész” előtt);
   - évszám, sorszámnév és a számjegy utáni rag a régi viselkedés (a számjegy szóvá íródik, a rag kötőjellel marad).
8. A 900 karakteres narráció-korlát becslője (`estimateNarrationMs`, #754) már a `spokenHu` kimenetét méri — az átalakított
   (hosszabb) alak így automatikusan a becslésbe kerül; teszt rögzíti.

## Nem-cél

- Az alapsorrend élesítése (a fő session Render-env-vel állítja a merge után).
- Évszám / sorszámnév / szám+rag összevonása („1912-ben” → „ezerkilencszáztizenkettőben”): a magyar ragillesztés („3-at” →
  „hármat”) szabályalapon hibás lenne — konzervatívan marad a kötőjel.
- MAI-Voice / Gemini 3.8 az OpenRouteren (a kutatás 2–3. jelöltje) — nem kért.
- A közvetlen ElevenLabs-előfizetés (kimerült) használata.

## EARS-elfogadás

- WHEN `LESSON_CLIP_TTS_PRIMARY` nincs beállítva, THEN a sorrend Gemini → OpenAI → ElevenLabs (változatlan).
- WHEN `LESSON_CLIP_TTS_PRIMARY=openrouter-elevenlabs`, THEN a sorrend `openrouter-elevenlabs` → `openrouter-elevenlabs-alt` →
  `gemini` → `openai` (→ `elevenlabs` kulccsal), és az első kérés `https://openrouter.ai/api/v1/audio/speech` a
  `elevenlabs/eleven-v4-turbo` modellel, az évfolyam hangjával, `response_format: "mp3"`-mal.
- WHEN a lecke 1–4. évfolyamos, THEN Vera; WHEN 5–12. vagy ismeretlen, THEN Csaba.
- WHEN az elsődleges ElevenLabs-hang hibázik, THEN a másik hang szól; WHEN mindkettő, THEN a Gemini; WHEN az is, THEN az OpenAI.
- WHEN egy kisfilmben két hang szólna, THEN az egész kisfilm a sorban hátrébb álló hangon készül (KISFILM-HANG-EGYSEG).
- WHEN az ElevenLabs-hang elkészül, THEN a költségnapló karakterár szerint számol (40 USD / 1M karakter).
- WHEN a narrációban „HCl”, „H₂O”, „Na₂CO₃”, „Cl⁻”, „H3O+”, „0,5”, „2,25”, „40 km/h”, „20 °C”, „15%” áll, THEN a hangmodell a
  kimondott alakot kapja; WHEN „Na”, „Te”, „IV”, „USA” áll önmagában, THEN változatlan.

## Mérés (fizetős, keret 1 USD)

2 valódi kódos kisfilm a helyi gyártó úton (`makeChapterCodeClip`, a pótló szkript mintájára), éles DB-be NEM írva: egy alsós
(Vera) és egy felsős (Csaba); mp3-ak és napló: `D:/tmp/kisfilm-hang/eles-proba/`; mért költség / kisfilm.

## Élesítés (merge után, a fő session)

Render env: `LESSON_CLIP_TTS_PRIMARY=openrouter-elevenlabs` (a `OPENROUTER_API_KEY` már megvan) → deploy → Render-napló:
`hang: openrouter-elevenlabs/Csaba` vagy `/Vera`.
