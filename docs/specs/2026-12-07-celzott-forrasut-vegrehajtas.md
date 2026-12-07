# CELZOTT-FORRASUT — végrehajtás

Terv: docs/specs/2026-12-07-celzott-forrasut.md

## Lépések
1. RED: `scripts/qa/gates/stage-gate.test.mjs` — a pgtakaritas-eset (join-szegmens), `index.ts` szülőmappával, `.mts`
   hivatkozás, és a mobil-szuro regresszió-őr. Mért bukás a javítás előtt.
2. Kód: `scripts/qa/gates/stage-gate.mjs` `mapTests` — idézőjeles alapnév-szegmens, index + szülőmappa, `.mts`/`.cts`.
3. Ellenőrzés: `node --test scripts/qa/gates/stage-gate.test.mjs scripts/qa/gates/pre-push-gate.test.mjs`, a 23 K20-HEAD
   visszajátszása (többletkiválasztás), eslint a változott fájlokra, `git diff --check`, preflight.

## Mérés / ellenőrzés (2026-12-07)
- RED (bc0c381e): `node --test scripts/qa/gates/stage-gate.test.mjs` → pass 7, fail 3 (join-szegmens, index.ts + szülőmappa,
  `.mts`); a mobil-szuro regresszió-őr már a javítás előtt zöld (a `read("client/src/components/UserFileList.tsx")` hivatkozást
  a régi import-minta is látta — ez az eset NEM kiválasztási hiba volt, hanem a kapu a sorba állítás előtt nem futott).
- GREEN: `node --test scripts/qa/gates/stage-gate.test.mjs scripts/qa/gates/pre-push-gate.test.mjs` → pass 22, fail 0;
  `node --test scripts/qa/gates/*.test.mjs` → 225 pass, 0 fail.
- A 23 visszajátszott K20-HEAD (tapasztalat-SQL sha, a HEAD saját tesztfájljaival, git cat-file):
  - pgtakaritas (f0b7a8ca): a bukó `e2e-mode.test.ts` eddig NEM, most célzott (1 → 2 teszt);
  - többletkiválasztás a többi HEAD-en: 0 (14 HEAD), +5…+7 (5 HEAD: játék-őrök, amelyek a közös játékfájlt
    `"<név>.ts"` alakban olvassák), +14/+15 (3 HEAD: `server/index.ts`-t olvasó útvonal-őrök);
  - 2 HEAD-en (szorend, irodalomszoveg) egy változott `.mts` forrás eddig kimaradt a leképezésből, most „leképezetlen” →
    a push-kapu teljes egységtesztet futtat (a `.ts`-re eddig is ez volt a szabály).
- `git diff --check` tiszta. NOT RUN: eslint — a `scripts/qa` nincs a source/eslint.config.js hatókörében (a lint-gate
  ESLint-lépése csak `source/` fájlt lintel); kockázat: nincs (a gates-tesztek lefedik).
