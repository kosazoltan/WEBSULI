# KISFILM-ELEVENLABS-KOLTSEG — az ElevenLabs-hang díja a kisfilm-költségplafonban

Feladat: KISFILM-KODBOL-POTLAS (tulajdonosi döntés 2026-12-05, űrlap: „ElevenLabs legyen az elsődleges hang, előbb javítsd a
költségszámítást, a 40 USD-s plafon marad.”)

## Mért kiinduló állapot (main a863e806, 2026-12-05)

- Az ElevenLabs env-vel elsődleges hang lehet: `LESSON_CLIP_TTS_PRIMARY=elevenlabs` → `clipTtsOrder` = elevenlabs → gemini →
  openai. A hang sávonként a `shared/clip-style.ts`-ből jön: Vera (`xjlfQQ3ynqiEyRpArrT8`, `eleven_v4`, a kicsiknek és a
  kalandsávnak) és Csaba (`TCjj4QxGBFJeq0ODYm1f`, `eleven_flash_v2_5`, a nagyoknak). Mindkettő a fiók `Hungarian` hangja
  (`/v1/voices` mérve: Vera = `hu`, `professional`). A tulajdonos 2026-11-10-én választotta őket — új hangot nem választunk.
- A tartalék NEM kapcsolható ki: az elérhető kulcsú szolgáltatók mind a láncban maradnak (a Gemini/OpenAI csendben átveszi).
- A költség a kódos kisfilmnél `codeClipCostUsd` = `speeches × 0,002 USD` (Gemini-becslés) — szolgáltatótól független, az
  ElevenLabs karakterdíját NEM számolja. A pótló (`scripts/kisfilm-kod-potlas.mts`) naplója (`≈x USD`) és `osszesito.json`-ja
  ezt az összeget halmozza, így az őr és a `--cap` sem látja az ElevenLabs díját.
- Az ElevenLabs a kvóta kimerülésekor HTTP 401 `quota_exceeded` törzset ad (mérve: „This request exceeds your quota of 90000.
  You have 1 credits remaining, while 3 credits are required”) — ezt a lánc ma átmeneti hibaként kezeli, és a tartalékhangra vált.
- A `/v1/models` mérve: kredit/karakter szorzó `eleven_v4` 1, `eleven_v3` 1, `eleven_multilingual_v2` 1, `eleven_flash_v2_5`,
  `eleven_turbo_v2_5`, `eleven_v4_turbo` 0,5 („Igen.” 5 karakter flash-sel = 3 kredit: felfelé kerekít).
- A Render ElevenLabs-kulcsa `GET /v1/user/subscription`-re 401 `missing_permissions` (nincs `user_read` jog).

## Cél

1. **Karakteralapú díj.** Minden sikeres ElevenLabs-hívás díja = kredit × egységár, ahol kredit = a válasz `character-cost`
   fejléce, ha van, különben `ceil(karakterszám × modellszorzó)` (ismeretlen modell: 1). A díj a fejezet USD-költségébe
   (`codeClipCostUsd`), a megszakított fejezet részköltségébe, a pótló `≈x USD` sorába és az `osszesito.json`-ba kerül
   (`elevenLabsCredits`, `elevenLabsUsd`). A meglévő 0,002 USD/hívás átalány marad (felső becslés, nem vonjuk le).
2. **Egységár a csomagból.** `elevenLabsUsdPerCredit`: fix havidíjas csomagnál határköltség = havidíj / karakterkeret
   (`/v1/user/subscription` `tier`, `character_limit`; listaárak: starter 5, creator 22, pro 99, scale 330, business 1320 USD/hó).
   Ha az előfizetés nem olvasható vagy a csomag ismeretlen: `ELEVENLABS_USD_PER_CREDIT` env, ennek hiányában az óvatos felső
   becslés 0,0003 USD/kredit (= a Creator-csomag keret feletti díja, 0,30 USD / 1000 kredit; minden listacsomag határköltsége
   ez alatt van).
3. **Keretőr.** A pótló ElevenLabs-elsődleges futásnál induláskor olvassa az előfizetést; fejezet csak akkor indul, ha
   `character_count + a futás kreditje < 90% × character_limit`. Ha az előfizetés nem olvasható, kötelező a
   `--el-credit-budget <kredit>` (a futás saját kreditkerete) — enélkül nem indul (fail closed).
4. **Kvóta = fizetési hiba.** Az ElevenLabs `quota_exceeded` (401/429) `elevenlabs-hang: HTTP 429 kvóta (quota_exceeded)` hibát
   ad: `billingAbort` mellett a futás leáll, tartalékhang nem szól.
5. **Tartalék kikapcsolása.** `LESSON_CLIP_TTS_FALLBACK=off`: a lánc csak az elsődleges szolgáltatót tartalmazza (jobb, ha a
   fejezet bukik, mint ha rossz hanggal készül).

## Nem cél

- Hangválasztás változtatása, az élő szerver env-jének átállítása (a Render `LESSON_CLIP_TTS_PRIMARY` marad), újrahangosítás.

## Elfogadás

- Tesztek: kredit-számítás (fejléc / szorzó / kerekítés), egységár (csomag / env / alap), `quota_exceeded`-felismerés,
  fallback-off sorrend, `codeClipCostUsd` a `ttsUsd`-vel, a kódos fejezet a beszéd-bufferek `usd`-jét összegzi, a provider a
  `character-cost` fejlécből árazza a hangot, és `quota_exceeded`-nél `billingAbort`-tal nincs tartalékhívás.
- `npm run check:test`, `tsc`, eslint zöld; preflight zöld.
