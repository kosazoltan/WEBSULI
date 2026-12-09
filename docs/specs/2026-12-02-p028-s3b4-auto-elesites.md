# P-028 S3b-4 — a forrás-fedettségi kapu automatikus tiltóra kapcsolása ≥ 80%-nál

Feladat-DB: P-028-S3B4. Előzmény: S3b-4 kapcsoló (#818, `STUDIO_SOURCE_COVERAGE_GATE`, alapérték `report`, mérve 1/15).
Tulajdonosi döntés (2026-12-02, űrlap): a forrás-fedettségi kapu AUTOMATIKUSAN tiltóra (`enforce`) kerüljön, ha az újramérés
≥ 80% — a függő szeletek (S3b-2 #815, S3b-3 #817, SK1c #810, és maga a kapcsoló #818) beolvadása után. Fizetős újramérés NEM
indulhat magától; a 0 USD-s mérés (meglévő, már kiadott leckéken, LLM nélkül) mehet automatikusan.

## Követelmények (EARS)
- **E1** — THE mérő (`source/scripts/measure/source-coverage-auto.mts`) SHALL csak olvasva (READ ONLY tranzakció) a `--since`
  időpont UTÁN kiadott leckéken a főági `sourceCoverageGate`-et futtatni (forrás-ábraleltáros leckék), és egy JSON-sort adni:
  `{ since, n, pass, passPct, decision: { action, reason } }`. LLM-hívás, írás nincs. A kapu kivételét (`ok: false`-ként
  számolva) a stderr-en darabszámmal jelzi, hogy az adat-/futási hiba megkülönböztethető legyen a valódi bukástól.
- **E2** — THE döntés (`decideCoverageSwitch`) SHALL `enforce`-t adni, HA a jelenlegi mód nem `enforce`, `n ≥ 3` és
  a KEREKÍTETLEN arány ≥ 80% (`pass·100 ≥ 80·n`); különben `wait` (okkal: kevés lecke / alacsony arány) vagy `already`.
  A kerekítés csak a megjelenített `passPct`-re és az indoklásra vonatkozik (review 12-09: 323/404 = 79,95% egy tizedesre
  kerekítve 80,0 lett, és idő előtt élesített volna); az indoklás lefelé kerekít, így 80% alatt soha nem ír ki 80%-ot.
- **E3** — THE vezérlő (`scripts/ops/fedettseg-auto-elesites.sh`, napi, LLM nélküli cron) SHALL előbb ellenőrizni: a #810,
  #815, #817, #818 PR mind beolvadt ÉS a JELENLEG AKTÍV (`live`) Render-deploy commitja mindet tartalmazza — egy korábbi,
  deaktivált deploy nem számít (rollback után az élő kódból hiányozhat a változás; review 12-09). A `--since` = az aktív
  deployig visszafelé megszakítás nélkül, mindet tartalmazó deployok sorozatának legkorábbi tagja (előtte, ill. egy közbeeső
  rollback alatt gyártott lecke a régi kóddal készült). Beolvadatlan PR → `VÁR-FÜGGŐSÉG`; az aktív deploy nem tartalmazza
  mindet → `VÁR-DEPLOY`; mindkét esetben mérés nélkül.
- **E7** — IF a Render deploy-lista nem olvasható (API-hiba, üres vagy nem-JSON / nem lista válasz), nincs aktív deploy, vagy
  az aktív deploynak nincs commitja / érvényes ISO időbélyege (`finishedAt`, különben `createdAt`), THEN a vezérlő SHALL
  `HIBA-DEPLOY` állapottal kilépni (nem `VÁR-DEPLOY`, és soha nem ad érvénytelen `--since`-t a mérőnek). Ugyanez a deploy-őr
  két lekérdezésére (E4): ha a PUT előtti nem olvasható → `HIBA-DEPLOY`, PUT nélkül; ha a PUT utáni nem olvasható →
  `HIBA-DEPLOY` (az env már `enforce`, a deploy-őr nem igazolt). A várakozás tesztben `FEDETTSEG_GUARD_WAIT_S`-sel rövidíthető.
- **E4** — WHEN a döntés `enforce`, THE vezérlő SHALL a Render API-n `STUDIO_SOURCE_COVERAGE_GATE=enforce`-t állítani
  (egyetlen kulcs PUT), visszaolvasni, és ellenőrizni, hogy a PUT NEM indított deployt (a legutóbbi deploy azonosítója 60 s
  után változatlan; autoDeploy=no); a változás a következő ütemezett deployjal él. Jelzés: feladat-DB esemény + kimeneti sor
  `FEDETTSEG-KAPU ENFORCE BEÁLLÍTVA`.
- **E5** — THE vezérlő SHALL állapotfájlban (`%LOCALAPPDATA%/hermes/cache/websuli-fedettseg-auto.json`) tartani az utolsó
  eredményt, és feladat-DB eseményt csak állapotváltozáskor írni (napi ismétlés nem szemetel).
- **E6** — Titok (Render-kulcs, DB-cím) soha nem kerül kimenetbe, naplóba.

## Hatókörön kívül
Fizetős újragyártás / újramérés; a kapu mércéjének változtatása; a kapcsoló kódja (#818).

## Mérés (2026-12-02)
Render env: `STUDIO_SOURCE_COVERAGE_GATE` nincs beállítva (alapérték `report`), `autoDeploy=no`. A #818 mérése: 1/15 (a mért
leckék az S3b-2 / S3b-3 előtt készültek) — ezért a `--since` szűrés nélkül a régi leckék sosem engednék a 80%-ot.
