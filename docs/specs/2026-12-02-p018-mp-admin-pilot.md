# P-018 — MP_MODE admin-pilot: a közös játék csak admin fiókkal érhető el

Tulajdonosi döntés (2026-12-02, űrlap): „Igen, kapcsold be az admin-pilotot” — a funkció csak admin fiókkal érhető el, a diákok
nem látják.

## Háttér (mért, főág b3ae28dd)

- `MP_MODE=off|admin|on` (`server/realtime/config.ts`), szerveroldali env (Render). A kliens a `/api/rt/status`-ból dönt.
- `admin` módban ma (terv D21 / JM-A4): szobát csak admin NYIT, de a kóddal / linkkel VENDÉG és nem admin felhasználó is
  csatlakozik (jegy-végpont `join` → 200, kézfogás átengedi). A `/api/rt/status` mindenkinek `enabled: true`-t ad, így a Játékok
  oldal és a Párbaj képernyő az online részt (csatlakozás kóddal) a diákoknak is mutatja.
- Ez ellentmond a döntésnek („a diákok nem látják”) → az `admin` mód szigorítása kell, mielőtt élesben bekapcsoljuk.

## Követelmények (az `admin` mód új jelentése; a D21 `admin`-módbeli csatlakozási szabálya ezzel felülírva)

- R1 `canUseRealtime(mode, kind)`: `off` → senki; `admin` → csak `admin` jogcím; `on` → bárki (a nyitási jogot továbbra is a
  `canCreateRoom` dönti).
- R2 Jegy-végpont: `admin` módban nem admin kérésre MINDEN szándékra (`create` és `join`) 403 `FEATURE_DISABLED`.
- R3 Kézfogás: `admin` módban nem admin jogcímű jegy (pl. a mód váltása előtt kiadott vendégjegy) `FEATURE_DISABLED`.
- R4 `/api/rt/status`: `admin` módban nem admin kérésre `enabled: false`, `available: "off"` — a kliens így az online részt nem
  mutatja (kódváltozás nélkül: `Games.tsx` / `DuelOnline.tsx` az `enabled`/`available` mezőt nézi). A `mode` és a darabszámok
  (`activeMatches`, …) változatlanok: a deploy-ütemező és a pre-merge kapu belépés nélkül olvassa őket.
- R5 `on` mód viselkedése változatlan (vendég csatlakozhat kóddal).

## Bevezetés

PR merge + deploy után: Render env `MP_MODE=admin` (API-n, kiírás nélkül), deploy a futásőr szerint; élő igazolás belépés
nélkül: `/api/rt/status` → `mode: "admin"`, `enabled: false`; `/api/rt/ticket` vendégként 403; `/api/health` OK.
