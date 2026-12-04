# KISFILM-NYELVI-DE-FR — német és francia nyelvi leckék kisfilmjeiben natív ElevenLabs-hang

**Feladat:** KISFILM-NYELVI-NATIV-HANG (folytatás; szülő: KISFILM-HANG-TERMESZETES)
**Dátum:** 2026-12-04
**Állapot:** terv
**Alap:** a `feat/kisfilm-nyelvi-nativ-hang` ág (angol natív hang, még nincs a mainen) — erre épül, külön ágon
(`feat/kisfilm-nyelvi-de-fr`).

## Tulajdonosi döntés (űrlap 2026-12-04 09:40)

A nyelvleckék kisfilmjeiben az angol natív hang (ElevenLabs Jessica en-US, 0,9× tempó, 0,3 s tagolás) megfelel; a NÉMET és a
FRANCIA lecke is saját natív ElevenLabs-hangot kap ugyanígy. Eredeti utasítás (#309): „csak a nyelvi tananyagoknál mindig egy
natív amerikai hang olvassa fel az angol kifejezéseket tagolva legyen a hang a nyelvekhez”. „A már elkészült kisfilmek maradjanak
úgy, ahogy vannak, csak a maradék, illetve az újak készüljenek az új módon.”

## Mért kiinduló állapot (az angol ágon)

- `shared/clip-lang.ts`: a `nemet` (`de-DE`) és `francia` (`fr-FR`) bejegyzés létezik, de `nativeVoice: null` → natív
  ElevenLabs-hang csak `LESSON_CLIP_NATIVE_VOICE_DE|FR` env-vel; nélküle az idegen szegmenst az OpenAI `coral` (német/francia
  utasítással) olvassa — nem ElevenLabs.
- A fiók 32 hangja (ElevenLabs `/v2/voices`, 2026-12-04): 11 magyar profi hang + 21 angol premade (amerikai/brit/ausztrál);
  **natív (elsődleges nyelvű) német vagy francia hang nincs** — a premade hangok de/fr „verified” jelölése többnyelvű modellt
  jelent, nem anyanyelvi beszélőt.
- Az ElevenLabs nyilvános hangkönyvtárának hangjai (`/v1/shared-voices`) a fiókhoz adás NÉLKÜL is működnek mindhárom natív
  úton: OpenRouter `elevenlabs/eleven-v4-turbo` (ismeretlen hangra 400 „Unknown voice”, a könyvtári hangra 200 — tehát valóban
  az a hang szól) és a közvetlen ElevenLabs-hívás (200).
- Élő állomány (12-03 audit): 276 nyelvi kisfilm, ebből 11 francia, 0 német.

## Cél (EARS)

1. WHEN a lecke tantárgya német (`subjectKeyOf` → `nemet`), THEN az idegen szegmenst a natív német ElevenLabs-hang olvassa
   (`Lea`, `pMrwpTuGOma7Nubxs5jo`, de-DE, fiatal női, „warm and supportive”) — tagolva: 0,9× tempó, 300 ms szünet előtte/utána.
2. WHEN a lecke tantárgya francia (`francia`), THEN a natív francia hang olvassa (`Anaïs`, `5OnMHwgTFgvPVwE8jP6B`, fr-FR
   standard, női, „Instructor”), ugyanígy tagolva.
3. A tartaléklánc változatlan: OpenRouter natív hang → OpenAI (a nyelv utasításával) → közvetlen ElevenLabs natív hang; magyar
   hang SOHA. Az env-felülírás (`LESSON_CLIP_NATIVE_VOICE_DE|FR`) továbbra is elsőbbséget kap.
4. WHEN a tantárgy nem német / francia / angol, THEN semmi nem változik.
5. Az audit-szkript jelölési szabálya nyelvfüggetlen (nem csak angol példák).

## Hangválasztás mérése (≤ 0,5 USD keret)

Próbahangok `D:/tmp/kisfilm-nyelvi/proba-defr/` alatt (mondatonként egy kérés a termelési OpenRouter-hívással, 0,9× + 300 ms,
majd Whisper nyelvfelismerés). A választás szempontja az angol Jessica mintája: fiatal/barátságos női, oktatási, anyanyelvi
locale (de-DE / fr-FR, nem québeci).

## Nem-cél

- A kész (élő) kisfilmek tömeges újrahangosítása — a 12-03-i audit/újrahangosító szkript a francia kisfilmeket is lefedi, a
  futtatás a merge + élesítés után a fő session dolga.
- Videós kisfilm gyártási útja (lásd az angol spec nem-céljait).
