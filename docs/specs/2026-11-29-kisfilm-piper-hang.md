# Kisfilm — saját Piper-hang (Berta) a narrációhoz

Feladat: KISFILM-SAJAT-HANG. Tulajdonosi döntés (2026-11-29): a kisfilmek narrátora a saját szerveren futó Piper TTS
magyar `hu_HU-berta-medium` hangja; az ElevenLabs csak akkor szól, ha van kulcs ÉS sikerül.

## Mért tények (2026-11-29)

- Az ElevenLabs-kvóta elfogyott (HTTP 401 `quota_exceeded`, 90 000 kredit): a 2026-11-29-i pótolt kisfilmek mind a kliens
  tartalék (Google-fordító) hangjával szólnak.
- Helyi kísérlet (`D:/tmp/piper`, Windows, `piper-tts` Python): 15,3 s hang 6,4 s alatt készült asztali CPU-n, a modell
  betöltésével együtt (≈ 0,42 × valós idő).
- Render `websuli-api-eu` (srv-d6h9oq9drdic73cied30): natív Node futtatókörnyezet, terv `1c-2g` (1 CPU / 2 GB), Frankfurt.
  A szolgáltatás TÉNYLEGES build-parancsa (Render API) azonos a `render.yaml`-éval:
  `npm ci --include=dev --legacy-peer-deps && npm run db:migrate && npm run build` → a Piper letöltése az `npm run build`
  végére kerül (a `render.yaml` módosítása a dashboard-beállítást nem írná át).
- A Render-gépen van `ffmpeg` (a napló 72 órán át nem írt „nincs ffmpeg a szerveren” sort; 2026-11-29 00:23 egy kör 7 mozgóképet
  kódolt át).
- A Render-környezeten `OPENAI` kulcs (`AI_INTEGRATIONS_OPENAI_API_KEY`) van → a hangkapu (beszédfelismerés) a független
  OpenAI-felismerő, nem függ az ElevenLabs-tól.
- Rögzített letöltések (sha256 helyben mérve):
  - `https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz` —
    `a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992` (26 460 462 bájt; benne `piper/piper`, onnxruntime,
    espeak-ng + `espeak-ng-data`).
  - `https://huggingface.co/rhasspy/piper-voices/resolve/7d1912925c997866f80a3948d2122926c87a6058/hu/hu_HU/berta/medium/hu_HU-berta-medium.onnx`
    — `dfab34c778ca19b3c8aa9a87dc1f542def96810419920f51330567093068478b` (63 221 984 bájt).
  - ugyanott `….onnx.json` — `82683edde9a71a9779660bfa5b06e277236d8c196dc75141d363a00c8aac8efa`.
  A HF-cím commit-hashre rögzített (nem `main`), a tartalom a `main` alatti fájlokkal bájtra egyezik.
- Docker-próba (Debian 12, `node:22-bookworm-slim`, 2026-11-29): a 2023.11.14-2-es C++ Piper a Berta-modell konfigurációján
  ELHASAL („"aɪ" is not a single codepoint”, SIGABRT) — a modell új tanítóval (piper 1.5.0) készült, a magánhangzó-párokat
  (`vowel_clusters`: aɪ, aʊ, eɪ, oʊ, ɔɪ) egy-egy azonosítóra vonja össze. A magyar tanítóadatban ezek nem fordulnak elő
  (`phoneme_counts`), ezért a telepítő a letöltött (hash-ellenőrzött) konfigurációból a többkarakteres kulcsokat és a
  `vowel_clusters`-t elhagyja — utána a próba OK.
- Sebesség Dockerben: 24 magon 4,3 s hang 1,7 s (0,4× valós idő); egy magra korlátozva (`--cpuset-cpus=0`) 7,3 s
  (≈ 1,7× valós idő, ebből ~0,9 s a modellbetöltés) → a Render 1 CPU-ján várhatóan 1,5–3× valós idő; élőben mérjük.

## Terv

1. `source/scripts/piper-setup.mjs` (build végén, `npm run build`): csak Linux x86_64-en ÉS Render-buildben (`RENDER`) vagy
   `PIPER_SETUP=1` mellett fut, különben azonnal 0-val kilép (Windows-fejlesztés, CI, Vercel érintetlen). Letölt, sha256-ot
   ellenőriz, kicsomagol a gitignore-olt `source/.piper/` alá, jelölőfájl (`.piper/KESZ`) a rögzített hashekkel → idempotens.
   Végül egy rövid próbaszintézis (`[piper-setup] próba: OK … ms`). Hiba esetén hangos naplósor, de a build NEM bukik (a
   kisfilm a régi úton megy tovább) — a tartalék hang rosszabb, de a deploy blokkolása rosszabb.
2. `source/server/lesson-clips-piper.ts`:
   - `piperInstall(env, cwd)`: `PIPER_DIR` vagy `<cwd>/.piper`; csak ha a bináris és a modell létezik, különben `null`.
   - `clipTtsOrder(env, { piper, elevenLabs })`: kapcsoló `LESSON_CLIP_TTS=piper|elevenlabs|off`. Alap (üres/ismeretlen):
     Piper → ElevenLabs. `elevenlabs`: ElevenLabs → Piper. `off`: nincs szerveroldali hang (kliens tartalék). Csak az
     elérhető szolgáltatók maradnak a sorban.
   - `piperSpeech(text, install, opt)`: EGYSZERRE EGY Piper-folyamat (sor), a szöveg stdin-en, `--output_file` wav,
     majd `ffmpeg` → mp3 (44,1 kHz, 128 kbit/s mono, a `CLIP_AUDIO_FORMAT`-tal egyező minőség). Időkorlát (Piper 120 s,
     ffmpeg 30 s), SIGKILL; a leállítás jele (shutdown) megöli a futó folyamatot. Ideiglenes mappa mindig törölve.
     Naplósor: `[lesson-clips] Piper-hang: szintézis X ms, hang Y ms (Z× valós idő)` — ezzel mérjük a Render-CPU-t.
3. `clipProviders`: a `deps.speech` a sorrend szerint próbál; egy szolgáltató hibája után a következő jön (figyelmeztetés a
   naplóban), mind bukik → hiba (a meglévő kisfilmkód a kliens tartalék hangjára vált). A `voice` (Vera/Csaba) csak az
   ElevenLabs-nak számít; a Piper minden sávban Berta (egy narrátor — tulajdonosi döntés).
4. Hangkapu: OpenAI-kulcs mellett a független OpenAI-felismerő (változatlan). OpenAI nélkül az ElevenLabs-felismerő csak
   akkor kapcsolódik be, ha az ElevenLabs az ELSŐ hang a sorban — Piper-hangnál a hangkapu kimarad (nem buktat jelenetet).
5. Hiányzó bináris (Windows-fejlesztés, tesztek): a Piper nem elérhető, EGYSZER naplózva, a régi út fut.

## Elfogadás

- [ ] Piper-hang az első: elérhető Piper mellett az ElevenLabs nem hívódik; Piper-hiba után ElevenLabs (ha van kulcs).
- [ ] `LESSON_CLIP_TTS=off` → nincs `deps.speech`; `elevenlabs` → ElevenLabs az első.
- [ ] Hiányzó Piper → a régi viselkedés, egyszeri naplósor; a meglévő kisfilm-tesztek zöldek.
- [ ] Piper-folyamat: egyszerre egy, időkorlát + SIGKILL, leállításkor megszakad (`ClipAbortError`), ideiglenes mappa törölve.
- [ ] ElevenLabs-hangkapu Piper-sorrendnél nincs bekötve.
- [ ] Render build-napló: `[piper-setup]` letöltés + próba OK; élő kör: `Piper-hang` naplósor, mért szintézisidő
      (ha > ~3× valós idő, jelentés számokkal).
