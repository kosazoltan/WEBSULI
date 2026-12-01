# KAPU-VARAKOZAS S2 — a merge és a deploy szétválasztása (deploy-ütemező)

Forrás: tulajdonos 2026-12-01 (inbox #275, űrlap: „Igen: a Render automatikus deployját kikapcsolom, a merge nem vár élő
gyártásra (a futásőr ott csak figyelmeztet), a deployt pedig egy 5 percenként futó ütemező indítja, amikor nincs aktív
gyártás, és utána élőben ellenőrzi”). Feladat-DB: KAPU-VARAKOZAS.

## Mért gyökérok
1. A Render `autoDeploy=yes, trigger=commit` a main minden commitját azonnal élesíti. Ezért a futásőr (élő lecke-gyártás,
   stúdió-, javító- és egylépéses futás) és a valós idejű meccs-ellenőrzés a **merge-et** tartotta fel: a `merge-one.sh`
   12 × 5 percet aludt PR-onként, a soros merge-sor ezalatt állt (2026-12-01 16:57Z-től a tulajdonos leckéje készült).
2. (S1, Hermes-agent b96b6c08d, beolvadt) Két lánc vitte ugyanazt a PR-t, közös naplóval → üres okú bukás. PR-enkénti zár.

## Döntés
- A merge nem függ élő futástól. A `pre-merge-gate` futásőr- és meccs-lépése `deployMode: "scheduled"` mellett **WARN**
  („a merge mehet, a deployt az ütemező indítja, ha nincs aktív futás”); hálózati / őr-hiba is WARN (a deploy előtt az
  ütemező újra ellenőriz, ott a hiba = nem telepít).
- Deploy kizárólag a `scripts/ops/deploy-utemezo.mjs`-en át (5 percenként, Hermes cron, LLM nélkül):
  1. main HEAD (GitHub) vs. a Render legutóbbi deployja.
  2. Ha a main HEAD már élő → csendes kilépés. Ha deploy fut → csendes (állapotfájlba írja).
  3. Ha lemaradás van: futásőr (`active-runs-guard.sh`) + `/api/rt/status`. Aktív futás / meccs / őr-hiba → NEM telepít,
     „VÁR” állapot (csak állapotváltáskor és 30 percenként egyszer ír ki valamit, okkal).
  4. Szabad → `POST /v1/services/<id>/deploys {commitId: <main HEAD>}`.
  5. A következő körökben: `live` → `/api/health` ellenőrzés → egyszer kiírja „ÉLES <sha>”; `build_failed` /
     `update_failed` / `canceled` → hangos riasztás.
- A Render `autoDeploy` kikapcsolása az ütemező élesítése (cron) UTÁN, külön ellenőrzött lépésben.
- A lánc (`lanc-futtat.sh`) merge utáni `deploy-wait` lépése `deployMode: "scheduled"` mellett nem vár: „deploy: ütemező”.

## Elfogadás
- `decideMerge` aktív futás / meccs / őr-hiba mellett nem ad FAIL-t ütemezett módban; nem ütemezett módban a régi viselkedés.
- `decideDeploy` (tiszta függvény) a fenti 5 esetre a várt döntést adja (egységteszt).
- Élő próba: az ütemező egy száraz körben (`--dry`) helyesen jelenti a main HEAD / élő deploy viszonyát, titok kiírása nélkül.
- Render autoDeploy=no, és az első ütemezett deploy élesben `live` + health OK.
