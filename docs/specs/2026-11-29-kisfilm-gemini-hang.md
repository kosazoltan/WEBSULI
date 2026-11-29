# Kisfilm — Gemini-hang (Aoede) fő narrátor, OpenAI nova tartalék

Feladat: KISFILM-SAJAT-HANG. Tulajdonosi döntés (2026-11-29): a Piper-hang (Berta) elvetve (#686 lezárva); a kisfilm-narráció
fő hangja a Google Gemini TTS `Aoede` hangja, tartaléka az OpenAI `gpt-4o-mini-tts` `nova` hangja. A jóváhagyott minta:
`D:/tmp/hangminta/gen.py` (ugyanaz az utasítás, modell és hang).

## Viselkedés

- Hangszolgáltatók sorrendje (`deps.speech`): **Gemini → OpenAI → ElevenLabs** (az ElevenLabs csak kulccsal), majd a meglévő
  kliensoldali tartalék hang (a jelenet `audio` nélkül marad). Csak az elérhető (kulccsal rendelkező) szolgáltató kerül a sorba.
- `LESSON_CLIP_TTS_PRIMARY` = `gemini` | `openai` | `elevenlabs` az adott szolgáltatót előre veszi (a többi sorrendje marad);
  `off` kikapcsolja a szerveroldali hangot; ismeretlen érték = alap.
- Hangnevek: `LESSON_CLIP_TTS_GEMINI_VOICE` (alap `Aoede`), `LESSON_CLIP_TTS_OPENAI_VOICE` (alap `nova`). Minden sáv (Vera /
  Csaba szerep) ugyanazt a hangot kapja — a tulajdonos egy hangot választott; az ElevenLabs-tartalék a sáv saját hangját tartja.
- Utasítás (szó szerint a mintából): „Kedves, nyugodt, közepes tempójú magyar mesélő, általános iskolás gyerekeknek. Tiszta,
  természetes magyar kiejtés.”
- Gemini: `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent`,
  `x-goog-api-key: GEMINI_API_KEY`, törzs: `contents[0].parts[0].text = <utasítás> + " Olvasd fel: " + <szöveg>`,
  `generationConfig.responseModalities=["AUDIO"]`, `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName`. Válasz:
  `candidates[0].content.parts[0].inlineData.data` = base64 PCM s16le, mono, 24 kHz → a szerver ffmpeg-jével mp3 (44,1 kHz,
  128 kbit/s mono — a `CLIP_AUDIO_FORMAT` megfelelője). Lassú (~11 s / kérés): saját sor, egyszerre legfeljebb 2 kérés;
  időkorlát 60 s; 429/5xx esetén a meglévő `fetchPatiently` minta szerint újrapróba.
- OpenAI: `POST https://api.openai.com/v1/audio/speech` `{model:"gpt-4o-mini-tts", voice, input, instructions, response_format:"mp3"}`
  a szerver meglévő OpenAI-kulcsával (`OPENAI_API_KEY` / `AI_INTEGRATIONS_OPENAI_API_KEY`, `clipKeys`).
- Minden jelenetnél napló: melyik szolgáltató adta a hangot (`[lesson-clips] hang: gemini/Aoede (… ms)`), hibánál a következőre
  lépés oka (csak lépésnév + HTTP-státusz, törzs nélkül).
- Hangkapu (`deps.hear`): OpenAI-kulccsal a független OpenAI-felismerő; az ElevenLabs-felismerő csak akkor, ha az ElevenLabs a sor
  eleje — kvótahiány nem buktathat jelenetet (a meglévő `speakChecked` a hangkapu hibáját amúgy is elnyeli).
- A jelenet ideje (`ms`) továbbra is a valódi mp3 hosszából (`mp3DurationMs`).

## Utólagos hangpótlás (egyszeri)

A kész (`READY`) kisfilmek közül azok jelenetei, amelyeknek nincs tárolt hangja (`scene.audio` hiányzik → a kliens Google-fordító
tartalékhangja szólt), új hangot kapnak a szerver hangfüggőségével; kép / mozgókép nem készül újra. Előbb száraz futás (darabszám,
karakterszám, költségbecslés: karakter × 0,023 USD / 1000; 20 USD fölött nem fut), mentés `D:/tmp/hang-ujra-backup.jsonl`-be,
kisfilmenként egy tranzakció. A szkript a scratch munkafa figyelmen kívül hagyott `scripts/measure/` mappájában él, nem a repóban.

## Elfogadás

- Teszt (hálózat nélkül, befecskendezett fetch / ffmpeg): sorrend, Gemini-hibánál OpenAI, a PCM→mp3 átalakítás meghívódik,
  ElevenLabs-kulcs nélkül nincs ElevenLabs-hívás, `LESSON_CLIP_TTS_PRIMARY` felülírás, `off`.
- Élesben a Render-naplóban Gemini-hangos jelenet; egy pótolt kisfilm hangja letölthető és meghallgatva helyes.
