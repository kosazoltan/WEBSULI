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
- `gpt-4o-mini-tts`: 2027-01-06. Utódja nem a Speech végponton fut, ezért nem cserélhető névcserével. A tartalék szerepét az azonos
  OpenRouter-útvonal másik mesélője már betölti; az idegen szavaknak saját anyanyelvi ElevenLabs-hangja van. Az OpenAI-hang kikerül.
- `gpt-4o-transcribe`: 2027-02-26 → `gpt-transcribe` (`languages[]` a `language` helyett). Hangkapu; független marad a beszélő hangtól.
- `whisper-1`: 2027-02-26 → `elevenlabs/scribe-v3` OpenRouteren (`verbose_json`, szóidő). Az utód `gpt-transcribe` nem ad szóidőt.
  Hiba esetén a meglévő karakterarányos becslés marad.

## Egyetlen hangútvonal
- A Gemini-hang teljesen kikerül a kódból (élesben sosem szólt, a kulcs a kiválasztásban csak kockázat).
- A közvetlen ElevenLabs-út is kikerül: ugyanazt a hangot adta volna másodszor, másik számlára. Marad az OpenRouter.
- A már tárolt `gemini/…`, `openai/…`, `elevenlabs/…` hangcímkék olvashatók maradnak (régi filmek).

## Megmaradó szabályok
- A megkezdett gyártás (mentett beszélgetés, mentett forrásgyűjtés) új fizetős hívás nélkül folytatható.
- A döntőbíró gyorsítótár-kulcsa verziót vált, a régi ítéletek nem öröklődnek.
- A költségszámítás a hívás tényleges modelljének ára: Opus 5.6 4/20, gyorsítótár-olvasás 0,20, 1 órás írás 8 USD/M token.
- Éles beállítás, élesítés, kulcs nem változik ebben a szeletben.
