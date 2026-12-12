# CELZOTT-FORRASUT — a célzott egységteszt-kiválasztás a forrásfájlra útvonal-szegmenssel hivatkozó teszteket is választja

**Eredet:** LANC-ELAKADAS-GYOKEROK K20 („Egységteszt bukott a láncban”, 22 eset 11/29–12/07), a #347 („a hibák ismétlődése nem
megengedett”) szerinti gyökérok-elemzés.

## Mért gyökérok (2026-12-07)
A 22 K20-eset mindegyikét visszajátszottuk: a bukás HEAD-jén a `mapTests` (scripts/qa/gates/stage-gate.mjs) kiválasztását
a HEAD tesztfájljain (git cat-file), a bukó tesztfájlt (a lánc-ok szövegéből), és az ág SAJÁT következő commitjait.
- 10 eset: a bukó teszt BENNE VOLT a célzott kiválasztásban (pl. mobil-szuro: `home-cards-modern.test.ts` a 8 célzottból;
  j5b3: score-tesztek; sec02: admin-access őr) — az ügynök a kaput nem futtatta a sorba állítás előtt (a 12-07-i S2 beengedés
  ezt már fogja: lanc-sorba.sh gate:push + gate:gyors teljes unit-tests).
- 7 eset: időzítés-függő teszt terhelés alatt (rt-gateway ×2, game-quiz-contract-cache ×3 — #856 óta determinisztikus,
  claude-stream-thinking-liveness ×2).
- 1 eset: **a kiválasztás nem találta meg a bukó tesztet** — pgtakaritas (12-06 18:45): a `source/scripts/run-e2e-tests.ts`
  változott, a bukó `e2e-mode.test.ts` a forrást így olvassa: `readFileSync(join(root, "scripts", "run-e2e-tests.ts"))`.
  A `mapTests` import-mintája (`/<törzs>"` vagy `/<törzs>.ts`) perjelet vár a név előtt, ezért ezt nem választotta; a lánc
  csak azért bukott el már a gate:push-ban, mert egy MÁSIK, leképezetlen fájl teljes futást kényszerített. Enélkül a célzott
  kapu zöld, és a hiba csak a gate:full-ban (órákkal később) jön elő.
- 4 eset: nem mérhető (a bukó fájl neve nincs meg, a napló felülíródott).

Ugyanez a rés: `.mts` / `.cts` forrás változása egyáltalán nem kerül a leképezésbe (sem célzott teszt, sem „leképezetlen”),
és a `/<törzs>.mts` hivatkozást sem ismeri fel; `index.ts` változásakor a `"server", "index.ts"` alakú hivatkozást sem.
Mért előfordulás a repóban: 27 tesztfájl hivatkozik forrásra `join(…, "<név>.ts")` alakban, 13 `.mts`-re.

## Mit
`mapTests` egy teszthez akkor is hozzárendeli a változott forrást, ha a teszt szövege
1. a fájl alapnevét (kiterjesztéssel) idézőjeles útvonal-szegmensként tartalmazza: `"run-e2e-tests.ts"` (join / path.join);
2. `index.<ext>` esetén a szülőmappát és az indexet együtt: `"server", "index.ts"` vagy `server/index.ts`;
3. a kiterjesztés-halmaz `.mts` / `.cts`-sel bővül (a változott-fájl szűrőben és a hivatkozás-mintában is).

## Nem cél
- Az időzítés-függő tesztek (rt-gateway, claude-stream-thinking-liveness) stabilizálása — külön tétel.
- A célzott/teljes mód döntési szabályának (közös fájlok, leképezetlen fájl → teljes) módosítása.

## Elfogadás (EARS)
- HA a változott fájl `source/scripts/run-e2e-tests.ts` ÉS egy teszt `join(root, "scripts", "run-e2e-tests.ts")`-t olvas,
  AKKOR a teszt a célzott kiválasztásban van (valódi 12-06-i pgtakaritas-eset, RED előtte).
- HA `source/server/index.ts` változik ÉS a teszt `join(…, "server", "index.ts")`-t olvas, AKKOR kiválasztja; más mappa
  `index.ts`-e (`"client", "index.ts"`) NEM.
- HA egy `.mts` forrás változik ÉS a teszt `/<név>.mts`-re hivatkozik, AKKOR kiválasztja; hivatkozás nélkül `unmapped`.
- A mobil-szuro eset (`UserFileList.tsx` → `home-cards-modern.test.ts`) változatlanul kiválasztott (regresszió-őr).
- A 23 visszajátszott K20-HEAD-en a többletkiválasztás mérve, a jelentésben.
