# FLAKE-CLAUDE-STREAM-LIVENESS — determinisztikus óra a claude-stream liveness-tesztekben

**Feladat:** FLAKE-CLAUDE-STREAM-LIVENESS
**Dátum:** 2026-12-06
**Állapot:** terv

## Mért hiba

A `source/tests/claude-stream-thinking-liveness.test.ts` „A3: csak gondolkodás-állapotjelek (blokk-kezdet, aláírás, blokk-vég)
szöveg nélkül, idleMs-en túl → siker” altesztje terhelés alatt bukik, 2026-12-06-án két láncot buktatott el:

- e2erepozar gate:gyors unit-tests 12:29 (`D:/tmp/e2erepozar-gyors/c50d2a70…/unit-tests.log`): `✖ A3 … (126.7415ms)` —
  `AIProviderIdleTimeoutError: [Claude] No stream data for 80ms (idle timeout)` a `collectStream`-ből;
- szorend gate:push teljes egységteszt 12:39 (`D:/tmp/szorend-push.log`): bukó tesztfájl `claude-stream-thinking-liveness.test.ts`.

## Gyökérok

A liveness-döntés (`server/ai/stream-collect.ts` `collectStream`: `deadline = Date.now() + idleMs`, `setTimeout(deadline -
Date.now())`) és a teszt SSE-mockjának szünetei (`sleep(50)` / `sleep(30)`) VALÓDI órán futnak. Az A3 50 ms-os szüneteket
tesz 80 ms-os `idleMs` mellé: a tartalék 30 ms. Terhelés alatt az eseményhurok késése (a `sleep(50)` időzítő késői
lefutása + a keret SDK-feldolgozása) meghaladja a 30 ms-ot, és a tétlenségi időzítő a következő keret előtt lejár — a
termékkód helyesen működik, a teszt a gép terhelését méri. Ugyanez a minta az A1+A3 (30 ms / 80 ms), a két A4 és a
review #212 teszt (lejárati sorrend) esetén, illetve a 500 ms-os `idleMs`-es tesztekben (A2, A6, Haiku/Mythos) is fennáll
(ott a tartalék nagyobb, de nem nulla kockázat).

## Cél

A fájl minden tesztje virtuális órán fusson: node:test `mock.timers` (`setTimeout` + `Date`), a virtuális idő 1 ms-os
lépésekben halad, és minden lépés előtt a függő promise-munka lefut (`setImmediate`, nem mockolt). Így a szünet/idleMs
sorrend pontos és a gép terhelésétől független. Az ellenőrzések (keretek, szünetek, `idleMs`, elvárt eredmény/hiba)
VÁLTOZATLANOK.

## Nem-cél

- Termékkód-változás (`stream-collect.ts`, `ClaudeProvider.ts`) — nincs.
- Timeout-emelés, retry, skip — tilos.
- A `tests/stream-collect.test.ts` és `tests/review-190.test.ts` hasonló valós-órás mintái — külön tétel (mért bukás nélkül).

## EARS-elfogadás

- WHEN a gondolkodás-állapotjelek közti szünet < idleMs, THEN a hívás sikeres — a gép terhelésétől függetlenül.
- WHEN gondolkodás-kezdet után csak ping / üres szövegblokk / semmi jön, THEN `AIProviderIdleTimeoutError`.
- WHEN a termékkód a gondolkodás-állapotjelet nem számítja haladásnak (próbahiba), THEN az A3 determinisztikusan bukik.
- A régi teszt párhuzamos CPU-terhelés alatt 50× futtatva bukik (RED); az új 50× 0 bukással fut ugyanilyen terhelés alatt.
