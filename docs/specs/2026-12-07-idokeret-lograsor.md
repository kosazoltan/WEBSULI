# IDOKERET-LOGRASOR — időkeret ≠ várakozás, lógás-őr (LANC-ELAKADAS-GYOKEROK S3)

Forrás: `D:/tmp/elakadas/terv.md` S3 (K03 e2e-kiegészítő határidő 11 db / 18,6 óra; K05 lógás 4 db, mért 10 órás eset).
Előzmény: #858 (main `3cf43ecb`) — a `gate:e2e --extra` 30 perces kerete a zárak megszerzésétől indul
(`extraDeadline(lockedAt)`); a normál ág részenkénti 30 perce a gyerek indításától számít. Ezt nem duplikáljuk.

## Hiány (mért, kód)

1. `scripts/qa/ci-local.mjs` `runStep`: a lépésnek nincs SEMMILYEN időkorlátja. Egy kimenet nélkül lógó gyerek (pl. megakadt
   Postgres-indulás, beragadt `npm`) a `gate:full`-t órákig tartja (K05: mért 10 órás eset), és utána sem ENV-ként jelenik meg.
2. A `learning-db` lépés a repózárra vár (`repo-lock.mjs run`, alap 240 perc, a láncban 600 perc) — egy job-szintű falióra-korlát
   ezt a várakozást is a futásidőbe számolná (ugyanaz a hiba, mint a K03-ban az `--extra`-nál).
3. `scripts/qa/gate-e2e.mjs` `runChild`: csak a 30 perces kemény korlát van; egy kimenet nélkül lógó Playwright-rész 30 percet
   éget, és FAIL-ként (1) jelenik meg, nem környezeti lógásként.

## Döntés

1. Közös őr: `scripts/qa/hang-guard.mjs` — `createHangGuard({ silenceMs, wallMs, now })`: kimenet-csend (utolsó kimenet óta) és
   falióra (a FUTÁS kezdetétől). A futás kezdete a gyerek indítása, és ÚJRAINDUL, amikor a gyerek a `[run-start]` jelölősort
   írja (a zár megszerzése: a várakozás nem a futás része). Lejáratkor a gyerek teljes fája leölve (`killTree`), a kód
   `ENV_HANG = 70` (nem FAIL).
2. `ci-local`: jobonként egy őr (a nehez-hely megszerzése UTÁN jön létre, így a hely-várakozás sem számít); alap csend
   20 perc (`CI_LOCAL_SILENCE_MIN`), az `e2e` / `e2e-kiegeszito` jobokon 45 perc (`CI_LOCAL_E2E_SILENCE_MIN`; a `gate:e2e`
   részenként egyszer ír, egy rész a 30 perces kemény korlátig futhat), falióra 240 perc (`CI_LOCAL_JOB_WALL_MIN`; mért
   leghosszabb e2e job várakozással 134 perc). Lógó e2e job után a `.gate/e2e-results.json` törlődik (elavult riport ne
   tévessze meg a Hermes ismert-E2E szűrőt).
   A lógó job állapota `ENV-HANG` (a függő jobok kimaradnak); a ci-local kilépése: van FAIL → 1, különben van ENV-HANG → 70,
   különben 0.
3. `repo-lock.mjs run` és `gate:e2e` a zár(ak) megszerzése után `[run-start]` sort ír; a várakozás alatt a meglévő
   5 percenkénti várakozó-sor ír (a csend-őr nem öli meg a várakozót; a várakozás saját kerete a zár `waitMs`-e marad).
4. `gate:e2e` `runChild`: ugyanaz a csend-őr (`GATE_E2E_SILENCE_MIN`, alap 20 perc) → a fa leölve, kilépés 70
   (`ENV-HANG: no output for N min`), a 30 perces kemény korlát változatlanul FAIL (S6.6).

## Átfedés: `fix/ci-local-hang-or` (CI-LOCAL-JOB-HANG-OR, 12-05, PR nélkül)
A párhuzamos, be nem olvadt ág ugyanazt a csend-őrt építette, de a lógást FAIL-ként (1) jelenti, és nincs futás-/várakozás-
kerete. Ez a szelet (S3 terv: „ENV-HANG kód (70), FAIL nem”) azt kiváltja; átvett tanulságai: e2e 45 perc csend-limit, elavult
e2e-riport törlése. A `fix/ci-local-hang-or` ág beolvasztása a kettő ütközése miatt NEM javasolt (döntés: fő session).

## Elfogadás
- 31 perc zárvárakozás + 1 perc futás 30 perces falióra-kerettel → PASS (hamis óra).
- 21 perc kimenet nélkül → ENV-HANG (70), a fa (unokával) leölve, nincs árva (injektált alvó gyerek, kis kerettel).
- A meglévő `ci-local` / `gate-e2e` / `repo-lock` tesztek zöldek.

Kockázat: közepes (egy hosszan, kimenet nélkül dolgozó lépést most 20 perc után leölünk). Jóváhagyás: nem kell (nem CI/workflow).
