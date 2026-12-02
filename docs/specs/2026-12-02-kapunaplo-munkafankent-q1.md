# Terv: FELADAT#31 Q-1 — munkafánkénti, fejfüggő kapunapló forgatással (C-75)

Feladat: `FELADAT#31` (H6 pótlási terv P1) Q-1 része. Előzmény: `docs/specs/2026-11-19-websuli-potlasok-terv-vegrehajtas.md` „Q-1”
(„a kapunapló útvonala munkafa- és fejfüggő, forgatással (C-75). Bukó teszt ELŐBB: két párhuzamos `writeLog` két munkafából → két
külön fájl”).

## Mért ok

`scripts/qa/gates/lib.mjs` `writeLog(dir, …)` a `<git-common-dir>/websuli-qa-evidence/logs/<kapu>-<lépés>.log` fájlba ír — a
közös `.git` alatt minden munkafa UGYANAZT a fájlt írja felül (10 hívási hely: lint, pre-pr, pre-push, preflight, stage). A
lánc ezért a saját `WEBSULI_GATE_LOG_DIR` másolatára szorul (LANC-GYOKEROK 4. pont); kézi kapufuttatásnál a bukás naplóját a
párhuzamos lánc felülírja.

## Cél

1. `scopedLogRoot(evDir, { worktree, head }, keep = 5)`: `<evDir>/wt/<munkafa>/<fej12>/` (a `writeLog` ez alá ír `logs/`-ba);
   forgatás: munkafánként a legutóbbi `keep` fej-könyvtár marad (a többi törlődik, mtime szerint).
2. `makeContext` kitölti a `ctx.logRoot`-ot (munkafa = a git-gyökér neve, fej = `HEAD`; hiba esetén a régi `evDir`).
3. A 10 hívási hely `writeLog(ctx.logRoot ?? ctx.evDir, …)`; a `WEBSULI_GATE_LOG_DIR` másolat változatlan.

## Elfogadás

- [ ] Két munkafa ugyanarra a kapulépésre két külön fájlba ír (teszt).
- [ ] 7 fej után munkafánként 5 fej-könyvtár marad, az aktuális köztük (teszt).
- [ ] `node --test scripts/qa/gates/lib.test.mjs scripts/qa/gates/pre-pr-gate.test.mjs scripts/qa/gates/pre-merge-gate.test.mjs` → fail 0.
