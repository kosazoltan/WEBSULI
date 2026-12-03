# P-028 S3b-4 — a forrás-fedettségi kapu automatikus tiltóra kapcsolása ≥ 80%-nál

Feladat-DB: P-028-S3B4. Előzmény: S3b-4 kapcsoló (#818, `STUDIO_SOURCE_COVERAGE_GATE`, alapérték `report`, mérve 1/15).
Tulajdonosi döntés (2026-12-02, űrlap): a forrás-fedettségi kapu AUTOMATIKUSAN tiltóra (`enforce`) kerüljön, ha az újramérés
≥ 80% — a függő szeletek (S3b-2 #815, S3b-3 #817, SK1c #810, és maga a kapcsoló #818) beolvadása után. Fizetős újramérés NEM
indulhat magától; a 0 USD-s mérés (meglévő, már kiadott leckéken, LLM nélkül) mehet automatikusan.

## Követelmények (EARS)
- **E1** — THE mérő (`source/scripts/measure/source-coverage-auto.mts`) SHALL csak olvasva (READ ONLY tranzakció) a `--since`
  időpont UTÁN kiadott leckéken a főági `sourceCoverageGate`-et futtatni (forrás-ábraleltáros leckék), és JSON-t adni:
  `{ since, n, pass, passPct }`. LLM-hívás, írás nincs.
- **E2** — THE döntés (`decideCoverageSwitch`) SHALL `enforce`-t adni, HA a jelenlegi mód nem `enforce`, `n ≥ 3` és
  `passPct ≥ 80`; különben `wait` (okkal: kevés lecke / alacsony arány) vagy `already`.
- **E3** — THE vezérlő (`scripts/ops/fedettseg-auto-elesites.sh`, napi, LLM nélküli cron) SHALL előbb ellenőrizni: a #810,
  #815, #817, #818 PR mind beolvadt ÉS az élő Render-deploy commitja mindet tartalmazza; a `--since` = az első ilyen élő deploy
  ideje (előtte gyártott lecke a régi kóddal készült). Ha valamelyik nincs meg → `VÁR-FÜGGŐSÉG`, mérés nélkül.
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
