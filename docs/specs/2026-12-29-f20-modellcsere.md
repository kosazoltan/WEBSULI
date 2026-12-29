# F20 — AI-modellek cseréje, megszűnő hangmodellek kiváltása

Tulajdonosi döntés (2026-12-29 14:11, a bekötött modellek táblázatára írt utasítás).

## Döntések
| Feladat | Elsődleges | Tartalék |
|---|---|---|
| Leckegyártás, javítás, kvízkérdés, internetes gyűjtés, vak ellenőrző | `claude-opus-5-6`, **low** | `gpt-6.3-astra`, **medium** |
| Döntőbíró | `gpt-6.3-astra`, medium | `claude-sonnet-5-6`, medium |
| Témakör-besorolás (két független modell) | `claude-sonnet-5-6` | `gpt-6.3-astra` (második vélemény) |
| Tanulói hírlevél | `claude-sonnet-5-6`, medium, Anthropic `web_search` | nincs (mint eddig) |
| Borító és kisfilm szövege, képkapu (OpenRouter) | `anthropic/claude-opus-5.6`, medium | `openai/gpt-6.3-astra`, medium |
| Kisfilm kép | `gpt-image-2.5-flare` | Seedream 5.0 Pro (változatlan; olcsóbb jelölt csak mérés után) |

Olvasat a döntőbírónál: a táblázat Opus 5.5 sorában a döntőbíró is szerepel, a sor új modellje a GPT-6.3 Astra medium; a tartalék sora
Sonnet 5.6. A két szolgáltató így továbbra is különböző.

## Megszűnő modellek (forrás: developers.openai.com/api/docs/deprecations, 2026-12-29)
- `gpt-4o-mini-tts`: 2027-01-06. Utódja nem a Speech végponton fut, és nem garantálja a szó szerinti felolvasást. Kikerül.
- `gpt-4o-transcribe`, `whisper-1`: 2027-02-26. Helyettük `elevenlabs/scribe-v3` (hangkapu és szóidő); a hangkapu tartaléka `openai/gpt-transcribe`.

## Egy útvonal, két hangszolgáltató (tulajdonosi döntés, 2026-12-29 14:26: tartalék nélkül nem maradhat hang)
- Minden hang az OpenRouteren szól. Sorrend: az évfolyam mesélője (ElevenLabs) → a másik mesélő (ElevenLabs) → Microsoft MAI-Voice-2.1
  magyar hangja (Csaba helyett Levente, Vera helyett Lilla). Idegen szó: ElevenLabs anyanyelvi hang → Microsoft anyanyelvi hang
  (Olivia, Mia, Soleil). Idegen szöveget magyar hang továbbra sem olvas.
- A Gemini-hang, az OpenAI-hang és a közvetlen ElevenLabs-út kikerül: egy mondat egy helyen fizetendő.
- A `LESSON_CLIP_TTS_FALLBACK=off` a mesélő tartalékait kikapcsolja. Ha élesben így áll, a tartalékhoz törölni kell.
- Az OpenRouter teljes leállása ellen ez nem véd: ilyenkor a fejezet vár, és a háttérfolyamat később újrapróbálja.
- A már tárolt `gemini/…`, `openai/…`, `elevenlabs/…` hangcímkék olvashatók maradnak (régi filmek).

## Mérés (2026-12-29, OpenRouter, a program saját `speechDistance` mértékével)
| Felismerő | Hibátlan felvétel téves jelzése (12) | Átírt szó jelezve (12) | Kivágott hang jelezve (12) | Átlagár |
|---|---|---|---|---|
| scribe-v3 | 0 (a „4-gyel” = „néggyel” javítás után) | 10 | 6 | 0,00017 USD |
| gpt-transcribe | 0 | 10 | 5 | 0,00028 USD |

A két át nem ment átírás mindkettőnél ugyanaz (elírt betű, amelyet a felismerő helyesre javít). Szóidő: a scribe-v3 és a whisper-1 eltérésének
mediánja 0,04 s. A Microsoft-hangok 15 idegen és 20 magyar mondatából minden érthető; a `en-US-Harper` az egyszavas „apple”-t kétszer
mondta, ezért az angol tartalék Olivia. A hangok természetességét csak hallgató tudja megítélni.

## Megmaradó szabályok
- A megkezdett gyártás (mentett beszélgetés, mentett forrásgyűjtés) új fizetős hívás nélkül folytatható.
- A döntőbíró gyorsítótár-kulcsa verziót vált, a régi ítéletek nem öröklődnek.
- A költségszámítás a hívás tényleges modelljének ára: Opus 5.6 4/20, gyorsítótár-olvasás 0,20, 1 órás írás 8 USD/M token.
- Éles beállítás, élesítés, kulcs nem változik ebben a szeletben.
