# E2E-PARHUZAMOS — 2–3 lánc E2E-je párhuzamosan (LANC-PARHUZAMOS-3)

Tulajdonosi utasítás 2026-12-14 (#399): a gép (24 szál, 191 GB RAM) elég erős; 2–3 fejlesztő (lánc) fusson egymásra várakozás
nélkül. A lánc-eszközök oldalán (Hermes-agent `511b72306`) a sor 3 láncot enged, a nehez.sh 4 nehéz helyet ad.

## Mi soros még a WEBSULI-ban

1. **Repó-zár (E2E-REPO-ZAR, S6):** `e2e-<slug>.lock` — repónként legfeljebb 1 E2E / `repo-lock run`. Egy teljes E2E ~90 perc:
   a többi lánc E2E-je addig vár (12-13: g43naplo 1,9 órát várt zárra).
2. **Kizárólagos nehez.sh-zár (E2E-UNIT-NEM-FED, 12-05):** a `gate:e2e` / `test:e2e` MINDEN nehez-helyet lefoglal — az E2E alatt
   semmilyen unit / tsc / build nem fut a gépen.

Egy E2E-futás erőforrásai már futásonként külön vannak: saját eldobható Postgres-konténer (`websuli-e2e-<random>`, véletlen
host-port), saját szabad webszerver-port (`WEBSULI_E2E_PORT`), saját `.gate/` a munkafában. A worker-keret (S6.7) az aktív
E2E-futások számával osztja a magokat (`0.5 × magok / aktív`, max 6), terhelt gépen 1 worker.

## Változás

- **Repó-zár helyek:** `E2E_REPO_SLOTS` (alapérték 3, 1–8): az 1. hely `e2e-<slug>.lock`, a többi `e2e-<slug>.s<N>.lock` (az
  `e2e-*.lock` minta marad: a worker-keret az aktív futásokat így is számolja). Szerzés: az első szabad / elavult hely; ha mind él,
  várakozás mint eddig. Öröklés (`GATE_E2E_LOCK_HELD`): bármelyik helyet tartó pid örökölhető.
- **nehez.sh:** az E2E alapból EGY normál helyet kér (nem kizárólagosat); `E2E_NEHEZ_KIZAR=1` visszaállítja a 12-05-i
  kizárólagosságot (ha a párhuzamos futás újra flaky-t hozna, ez az egy kapcsoló).

## Kockázat

A 12-05-i mérés (FLAKE-ADVENT-1205): unit-csomag az E2E mellett 1,5–13× lassulás ~45 s-ig → 3 flaky. A worker-keret most a
párhuzamos futások számával csökken, és a gép 4 nehéz helynél többet nem enged. A flaky-k a FLAKY-ADMIN-MERGE szabály szerint
külön FLAKE-feladatot kapnak; tartós romlásnál `E2E_NEHEZ_KIZAR=1` / `E2E_REPO_SLOTS=1`.

## Párhuzamos terhelés alatt előjött flaky-k (ugyanebben a PR-ban — a párhuzamosság feltétele)

- **FLAKE-ASTEROID-WHY-3** (`tests/remaining-learning.spec.ts`, e2eparhuzamos 12-14 06:56, 2/2 próba): a helyes kristály
  címkéjét `innerText`-tel olvasta; amíg a mozgó kristály nincs kirajzolva, ez `''` → elvárt „” (kapott „no problem”).
  Javítás: `textContent` (elrendezéstől független) + várakozás a nem üres címkére.
- **FLAKE-HANDOFF-T0** (`tests/lesson-result-handoff-db.integration.ts`, mobilpdf 12-14 04:47, 1/272 futás): fix 400 ms-os
  alvás után oldotta fel a „provider down” hibát; terhelés alatt A 50 ms-ra késleltetett első küldése csak utána futott →
  sikerült → 2 részleges levél. Javítás: a feloldás előtt megvárja a ténylegesen elbukott küldést.
- **FLAKE-JOY-TORNADO** (`tests/joystick-response.spec.ts`, e2eparhuzamos 12-14 18:01, 2/2; 06:56 flaky): a mérési ablakban
  megnyílt kérdés megválaszolásig a képernyőn marad, így minden további próba látta. Javítás: újrapróba előtt a nyitva maradt
  kérdés megválaszolása / bezárása. (A Szökőár-féle darabolás 3/5 időtúllépést hozott — elvetve.)

## Elfogadás

- `repo-lock.test.mjs`: 3 hely → 3 párhuzamos szerzés, a 4. vár; elavult hely átvehető; öröklés a 2. helyről.
- `gate-e2e.test.mjs` / `e2e-harness-lock.test.mjs`: az E2E alapból nem kizárólagos, `E2E_NEHEZ_KIZAR=1`-gyel az.
