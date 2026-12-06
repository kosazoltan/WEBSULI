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
Date.now())`) és a teszt SSE-mockjának szünetei (`sleep(50)` / `sleep(30)`) VALÓDI órán futnak. Az A3 első szünete a
`collectStream` indulásakor (C) induló 80 ms-os határidővel versenyez, a mock 50 ms-os időzítője viszont csak a kérés
szinkron előkészítése után (F: SDK `makeRequest` → mockolt `fetch` → `ReadableStream.start`) indul; a tartalék
80 − 50 − (F − C) ≈ 30 ms. Ha a folyamat a C→F ablakban ≥ 30 ms-ot áll (CPU-elvonás, GC), a tétlenségi időzítő
előbb jár le, mint az első gondolkodás-állapotjel — a termékkód helyesen működik, a teszt a gép terhelését méri.

Mért (2026-12-06, a bukó tesztfájl másolatán, nem commitolt diagnosztikával):
- C→F között nincs makrotaszk-határ (`setImmediate`/`setTimeout(0)` a `fetch` hívásakor még nem futott le).
- Máshol beszúrt 25/40/100 ms-os leállás (a szünet-időzítő lefutása után) NEM buktat: a Node az időzítőket lejárati sorrendben
  futtatja, közben lecsorgatja a mikrotaszkokat, így a késve érkező keret is előbb nullázza a határidőt.
- 40 ms-os CPU-leállás a C→F ablakban (a mockolt `fetch` elején): 50/50 bukás, kizárólag A3, „No stream data for 80ms” —
  azonos a kapunaplóval; 20 ms-nál 0/20.
- Valódi terhelés: egymagos CPU-verseny (a teszt és egy 40 ms-ot dolgozó / 20 ms-ot alvó, magasabb prioritású terhelő
  ugyanazon a magon, affinitás 1) mellett a régi fájl 50 futásból 2× bukott (A3, „No stream data for 80ms”, 198/171 ms).
  Széles, egyenletes terhelés (48–96 busy-loop szál 24 magon, 25 párhuzamos futás, ill. a teljes egységteszt-csomag
  párhuzamosan) 0/50-et adott — a C→F ablak ~1 ms, és az ébredő szál prioritás-emelése a tisztán számoló terhelőket megelőzi.

Ugyanez a valós-órás minta az A1+A3 (30 ms / 80 ms), a két A4 és a review #212 teszt (lejárati sorrend) esetén, illetve a
500 ms-os `idleMs`-es tesztekben (A2, A6, Haiku/Mythos) is fennáll (ott a tartalék nagyobb, de nem nulla).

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
