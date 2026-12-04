# FLAKE-FP-HANG — végrehajtás

Terv: docs/specs/2026-12-04-flake-fp-teszt-beragadas.md

## Lépések

1. Docs (ez + terv).
2. RED: `source/tests/fingerprint-load-options.test.ts` — új F3: a kém-környezetben a `load()` szinkron része után nincs új
   `Timeout` / `MessagePort` erőforrás, és a `requestIdleCallback` kétszer parkolt. A régi `window = {}` környezettel piros.
3. Javítás: közös kém-környezet (`withSpyEnvironment`) parkoló `requestIdleCallback`-kel; F2 és F3 ezt használja.
4. Ellenőrzés: a fájl 200× egymás után (60 s külső timeout, futásonként rc + ms), terhelés mellett (24 `node -e 'for(;;){}'`) is;
   teljes unit-suite `nehez.sh` alatt; `npm run check:test`; `git diff --check`; preflight.

## Mérés

Eszköz (nem commitolt): `D:/tmp/fphang/fp-loop.sh <N> <terhelő> <címke>` — a fájl N× egymás után,
`timeout 60 node --import <preload> --import tsx --test --test-reporter=spec tests/fingerprint-load-options.test.ts`, futásonként
rc + ms; a preload számolja a `MessageChannel`-eket, és ha a folyamat 20 s után is él, kiírja a
`process.getActiveResourcesInfo()`-t és 99-cel kilép. Terhelés: 24 db `node -e 'for(;;){}'` (24 magos gép). Mind `nehez.sh` alatt.

| Állapot | Terhelés | Futás | Beragadt | Átlag / max ms |
|---|---|---|---|---|
| javítás előtt | 24 terhelő | 200 | **10 (5%)** | 4733 / 23807 |
| javítás előtt | nincs | 200 | 0 | 1070 / 6443 |
| javítás után | 24 terhelő | 200 | 0 | 2372 / 32104 |
| javítás után | nincs | 200 | 0 | 2170 / 17082 |

- Javítás előtt mind a 10 beragadt futásban F1/F2 zöld volt, a gyerekfolyamatot csak `MessagePort` (1–7 db) + a szülő felé
  menő 2 `PipeWrap` tartotta életben; minden futás, amelyben ≥ 1 `MessageChannel` készült, beragadt (10/10), minden 0-s kilépett
  (390/390). A korrelációt a terhelés hozza: a `mapWithBreaks` csak ≥ 16 ms forrásidőnél nyit csatornát.
- Determinisztikus modell (`Date.now` 20 ms-os lépéssel): javítás előtt 82 csatorna, 8 s-ig sem lép ki (rc=124); javítás után
  `parked=2 channels=0`, azonnal kilép.
- RED (29eda7db): F3 `load() must not leave a pending Timeout` — actual 4, expected 2 (a két `wait(50)`).
- A javítás utáni 32 s-os futás (24 terhelő mellett) rc=0, a preload nem jelzett beragadást: ütemezési késés, nem hurok-életben-tartás.
- Teljes unit-suite (`nehez.sh node --import tsx --test tests/*.test.ts`): 5705 teszt, 5704 pass, 0 fail, 1 skip, 181 s.
- `npm run check:test` (`nehez.sh`): rc=0.
