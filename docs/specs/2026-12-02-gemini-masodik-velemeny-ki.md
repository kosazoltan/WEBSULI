# Gemini „második vélemény” kikapcsolása (FELADAT#273, H-22)

**Tulajdonosi döntés (2026-12-02, űrlap):** a külső (Gemini) ellenőr — „második vélemény” — a merge-kapuból és a láncból
TELJESEN kikapcsolandó. Felülírja a `docs/specs/2026-11-17-kulso-ellenor.md` K4 pontját (a kapu „külső (Gemini) ellenőr” lépése).

## Mért kiinduló állapot (origin/main, 2026-12-02)

- `scripts/qa/gates/pre-merge-gate.mjs` `decideMerge` minden futásnál kiírja a `külső (Gemini) ellenőr — második vélemény`
  lépést (`externalResult`): bizonyíték nélkül WARN „ajánlott: node scripts/qa/gates/external-review.mjs …” — a jelzés újra és
  újra a fizetős futtatásra ösztönöz.
- `scripts/qa/gates/pre-pr-gate.mjs` ugyanezt a lépést futtatja.
- `scripts/qa/gates/external-review.mjs` `main` kulccsal (`GEMINI_API_KEY`) fizetős Gemini-hívást indít.
- A lánc-szkriptek (`D:/repo/Hermes-agent/scripts/websuli-lanc/`) NEM hívják (rg `external-review|Gemini`: 0 találat) — ott
  nincs teendő.

## Döntés / megoldás

1. `gates.config.json`: `"externalReview": false` kapcsoló; a `lib.mjs` `externalReviewEnabled(cfg)` csak `=== true`-ra igaz,
   tehát a hiányzó kulcs is KI (az alapérték KI).
2. `pre-merge-gate`: kikapcsolva a lépés NEM fut és NEM jelenik meg (`decideMerge({ externalReview: false })` — alapérték);
   a `mergeSteps` a konfigból adja át.
3. `pre-pr-gate`: a lépés csak bekapcsolt konfignál fut (`externalSecondOpinion` exportált segéd).
4. `external-review.mjs` `main`: kikapcsolt konfignál semmilyen hálózati hívás nincs — 0 kilépés, egy sor
   „kikapcsolva (tulajdonosi döntés 2026-12-02)”. A kód nem törlődik (visszakapcsolható tulajdonosi döntéssel).
5. Docs (`minosegkapuk.md`, `agent-szabalyok.md`) és skill (`websuli-fejlesztesi-ellenor` forrás + tükör) a kikapcsolást
   rögzíti; a `local-review.mjs` ajánlása Gemini nélkül.

## Elfogadás

- RED teszt előbb: a `decideMerge` / `mergeSteps` (valós konfiggal) eredményében nincs `külső (Gemini)` lépés; a pre-pr segéd
  nem ad lépést; az `external-review.mjs` `main` kikapcsolva hálózat nélkül 0-val tér vissza; a konfig `externalReview === false`.
- A bekapcsolt ág (tesztben injektált `externalReview: true`) változatlanul működik.
