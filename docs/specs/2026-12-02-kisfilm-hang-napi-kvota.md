# KISFILM-HANG-NAPI-KVOTA — Gemini napi kvóta (HTTP 429) után a nap hátralévő részére OpenAI-hang

**Feladat:** KISFILM-HANG-KVOTA (szülő: KISFILM-KODBOL-POTLAS; kapcsolódik: KISFILM-AOEDE-UJRAHANG, KISFILM-HANG-EGYSEG)
**Dátum:** 2026-12-02
**Állapot:** terv

## Tulajdonosi döntés (2026-12-02, űrlap, szó szerint)

„Amikor kimerítetted a Google szabad kvótát egy napra, akkor onnantól kezdve az OpenAI-jal csináld a hangot. Legalább
változatosabbak lesznek a hangok.”

Ez felülírja a 2026-12-01-es KISFILM-HANG-KVOTA tervet a NAPI kvótára: a napi 429 eddig fizetési hibaként (🚨 + a pótlásban
`billingAbort` → megállás) futott; mostantól engedélyezett, naplózott átváltás.

## Mért állapot (main b3ae28dd)

- `geminiOnce` a `fetchPatiently(…, RETRY_TRANSIENT)`-tel MINDEN 429-et háromszor kér (2,5 s + 5 s várakozás), csak utána
  olvassa a törzset → a napi kvótánál mondatonként 3 felesleges kérés + ~7,5 s.
- A hanglánc a napi 429-et (`HTTP 429 kvóta (…PerDay…)`) a 402-vel azonosan kezeli: `billingAbort` mellett (kisfilm-pótlás)
  `ClipAbortError` → a pótlás megáll (ezért fut most `LESSON_CLIP_TTS_PRIMARY=openai`-jal); nélküle (szerver) 🚨 riasztás és
  a tartalékhang — de a KÖVETKEZŐ mondat ismét a Geminivel kezd (újabb 3 kérés), a nap végéig minden mondatnál.
- A kvóta-állapot sehol nem tárolódik: minden új `clipProviders` (szerver: körönként) és minden új folyamat (helyi pótló,
  áthangoló) elölről próbálkozik.
- Egy kisfilmen belüli hangegység (KISFILM-HANG-EGYSEG, `unifyVoice`) már helyes: ha a film közepén fogy el a kvóta, a vegyes
  hangú film minden jelenete a sorban hátrébb álló (OpenAI) hangon készül újra.

## Cél

1. Napi kvóta = a 429-es törzs `quotaId`-je `PerDay`-t tartalmaz (`GenerateRequestsPerDayPerProjectPerModel[-FreeTier]`).
   Erre a Gemini-hang NEM próbál újra (egy kérés), `GeminiDailyQuotaError`-t dob.
2. A hanglánc a napi kvótát megjegyzi (`markExhausted`) a Google napi nullázásáig (a csendes-óceáni idő — America/Los_Angeles —
   szerinti nap vége), és addig a Gemini-lépést KIHAGYJA (nincs kérés): az OpenAI-hang szól. `billingAbort` mellett sem áll meg.
3. Napló: folyamatonként és Pacific-naponként EGY sor: `[lesson-clips] Gemini napi kvóta kimerült (<quotaId>) — <nap> végéig
   (Pacific éjfél) OpenAI-hang`. Ha a kvóta-azonosító `FreeTier` (a projekt ingyenes szinten), a sor `logger.error` 🚨 (a
   számlázás ellenőrizendő), egyébként `logger.warn`.
4. Folyamatközi állapot: a Render-szerver és a helyi gépi szkriptek (pótló, áthangoló) külön gépen futnak — közös fájl nincs.
   Tervezett megoldás: folyamaton belül modulszintű állapot (minden `clipProviders` példány közös), és ha a
   `LESSON_CLIP_TTS_QUOTA_FILE` környezeti változó meg van adva, ugyanaz egy JSON-fájlban (`{ day, quotaId, at }`) — a helyi
   futtatók egy közös fájlt adnak meg, így a pótló és az áthangoló egymás kimerülését is látja. A szerver fájl nélkül fut: egy
   újraindítás után legfeljebb EGY 429-es kérés (díjmentes) jelzi újra a kimerülést. DB-tábla elvetve: migráció + minden
   hangkérés előtti DB-olvasás a kockázatos gyártási úton, a megtakarítás napi ≤ 1 kérés / folyamat.
5. `only: "gemini"` (áthangolás, KISFILM-AOEDE-UJRAHANG) kimerült kvótánál NEM vált OpenAI-ra: `GeminiDailyQuotaError`; az
   áthangoló szkript ezt `megállt: Gemini napi kvóta` okkal zárja (nem hiba, a fejezet nem kerül a `failed` listára), és
   indulás előtt is ellenőrzi az állapotot. A foglalt kisfilm-zárra (a pótló fut) 20 × 30 s-ig vár, mint a pótló.
6. Változatlan: percenkénti (nem `PerDay`) 429 → újrapróba (legfeljebb 3 kérés), majd tartalék; nem-napi `FreeTier` 429 és
   HTTP 402 → fizetési riasztás / `billingAbort` (KISFILM-HANG-402).

## EARS-elfogadás

- WHEN a Gemini napi kvótás 429-et ad, THEN pontosan egy Gemini-kérés megy ki, az OpenAI-hang szól, `billingAbort` mellett is.
- WHILE a kvóta aznapra (Pacific) kimerült, WHEN új mondat (akár új `clipProviders` példányon) hangot kér, THEN Gemini-kérés
  nincs, az OpenAI szól; a napló egyetlen kvótasort tartalmaz.
- WHEN a Pacific nap fordul, THEN a Gemini ismét az első.
- WHEN `LESSON_CLIP_TTS_QUOTA_FILE` adott és egy MÁSIK folyamat jelölte a kimerülést, THEN ez a folyamat sem hívja a Geminit.
- WHEN percenkénti 429 jön, THEN újrapróba (3 kérés), a kvóta nem jelölődik.
- WHEN `only: "gemini"` és a kvóta kimerült, THEN `GeminiDailyQuotaError`, OpenAI nem hívódik.
- WHEN egy kisfilm közepén fogy el, THEN az egész film OpenAI-hangú (`unifyVoice`, meglévő viselkedés, teszttel rögzítve).

## Nem-cél

- A Hermes cron bekötése (a fő session végzi); a napi áthangoló futtató a repón kívül van (`D:/tmp/kisfilm-aoede/napi.sh`).
- A kisfilm hangjának tárolása a klip-JSON-ban (külön feladat lehet: melyik film Nova-hangú).
