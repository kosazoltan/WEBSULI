# Terv: P-060 Q-10 — a fő checkout frissessége a gate:push-ban (WARN)

Feladat: `P-060` (Háttérfigyelők életciklusa), pótlási terv 7.4 Q-10 (`docs/specs/2026-11-19-websuli-potlasok-terv.md`).
Méret: S.

## Mérés (2026-12-02, origin/main b3ae28dd)

- `scripts/qa/gates/` alatt nincs fő-checkout-frissesség lépés (`rg "ff-only|fő checkout" scripts/qa/gates` → csak egy megjegyzés
  a munkafák helyéről).
- A gyakorlatban a fő checkoutot a deploy-ütemező cron (5 percenként, `git pull --ff-only origin main`) frissen tartja — mérve:
  `D:/repo/WEBSULI` HEAD = origin/main = b3ae28dd, ág `main`. Ha a cron áll (gateway-újraindítás, szünetelő cron), a hookok
  (a fő checkoutból futnak) elavult kóddal döntenek, és ezt semmi nem jelzi.
- Árva figyelők: a `websuli-eletjel.py` cron (15 perc) jelzi a >25 perce néma alügynököt és a >60 perce néma láncot; az alügynök-
  kilépés miatti árva láncot a központi LÁNC-SOR (`D:/tmp/lanc-sor.sh`, verziókezelt tükör: Hermes-agent
  `scripts/websuli-lanc/sor/`) szünteti meg. Ez a szelet ezeket nem érinti.

## EARS (Q-10)

WHEN a `gate:push` fut és a fő checkout HEAD-je ≠ `origin/main` (vagy nem a `main` ágon áll) THEN WARN a pontos paranccsal
(`git -C <fő checkout> pull --ff-only origin main`). Nem bukás: a fő checkout állapota nem a PR hibája.

## Megoldás

- `scripts/qa/gates/pre-push-gate.mjs`: exportált tiszta függvény `mainCheckoutFreshness({ mainRoot, exec })` (SKIP, ha nincs
  azonosítható fő checkout; WARN: nem `main` ág / mögötte van / elágazott; PASS: azonos) + `fő checkout frissessége (Q-10)` lépés az
  `.audit-ok frissessége` után.
- Teszt: `pre-push-gate.test.mjs` hamis `exec`-kel (azonos, mögötte, elágazott, más ág, nincs fő checkout).

## Kockázat

- Csak jelzés; a gate kimenete egy WARN-sorral bővülhet. A `git rev-parse` hívások helyiek (hálózat nélkül).
