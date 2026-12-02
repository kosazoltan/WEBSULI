# CI-áteresztés (B): saját Docker-alapú Linux-futtató ezen a gépen, csak a saját ágakra

Feladat: `CI-SAJAT-FUTTATO` (B) rész (2026-12-02). Függés: #826 (CI-KONKURENCIA) és az (A) rész
(`fix/ci-docs-only`, docs/specs/2026-12-02-ci-docs-only.md) — erre az ágra épül.

## Mért helyzet
- Ingyenes csomag: ~20 párhuzamos GitHub-hosztolt job, egy PR-kör ~12 job, ~50 perc → ~5 PR/óra; 62 nyitott PR, 21 `queued`.

## Tulajdonosi döntés (2026-12-02)
- Űrlap: „saját futtató ezen a gépen (csak a saját ágakra, idegen PR-re soha) + docs-only kihagyás”.
- Új tulajdonosi specifikáció (12-02, később): a fő út a helyi `npm run qa:ci-local` lánc (külön PR); ez a Docker-futtató
  TARTALÉK, dokumentálva, de **kikapcsolva** — a `CI_RUNNER` változó nincs `websuli-local`-ra állítva, így a workflow
  változatlanul a GitHub-hosztolt futtatót választja.

## Megoldás
- Futtató: ezen a Windows-gépen Docker Desktopban Linux-konténerek (hivatalos `ghcr.io/actions/actions-runner` image +
  saját réteg: belső `dockerd` (Docker-in-Docker, `--privileged`), Playwright 1.57 chromium rendszerfüggőségei), címke
  `websuli-local`, **ephemeral**: minden job után a konténer kilép és törlődik, a kezelő friss konténert indít friss
  regisztrációs tokennel. Konténerenként CPU-/memória-korlát (alap 4 példány × 5 CPU × 16 GB; a gép 24 mag, a helyi kapuk és
  Ollama is fut). A DinD azért kell, mert a `learning-db` harness `docker run -p 127.0.0.1::5432`-vel, az E2E-szeletek
  `services: postgres` + `5432:5432`-vel a futtató SAJÁT loopbackjére publikálnak — közös host-dockerrel a párhuzamos
  példányok portja ütközne, és a loopback nem a futtatóé lenne.
- Szkriptek és leírás: Hermes-agent `scripts/websuli-lanc/ci-runner/` (`start.sh`, `stop.sh`, `status.sh`, `manager.sh`,
  `Dockerfile`, `README.md`). A GitHub-token csak környezeti változóból (`GH_TOKEN` / `gh auth token`), sosem repófájlból,
  és sosem kerül naplóba.
- Workflow-választás (`ci.yml`): a `changes` job `runner` / `runner_e2e` kimenete:
  `websuli-local`, ha **(a)** `push` (csak `main`/`develop` — a saját repó) vagy a PR feje ugyanebből a repóból jön
  (`github.event.pull_request.head.repo.full_name == github.repository`), **és (b)** `vars.CI_RUNNER == 'websuli-local'`;
  különben `ubuntu-latest` (E2E: `ubuntu-24.04`). Fork-PR soha nem kap saját futtatót. A `changes` és a `Háromfázisú rend`
  ugyanezt a kifejezést közvetlenül használja. A `Natív futás (Windows x64)` marad `windows-latest`.
- Vészkapcsoló: `gh variable set CI_RUNNER --body ubuntu-latest -R kosazoltan/WEBSULI` (vagy a változó törlése) → a
  következő kör a GitHub-hosztolt futtatón megy. Visszakapcsolás: `--body websuli-local`. A már sorban álló, saját futtatóra
  váró jobokat ez nem viszi át: azokat `gh run cancel` + `gh run rerun` indítja újra.
- Fork-PR védelem (repó Actions-beállítás): `fork-pr-contributor-approval` = `all_external_contributors` (minden külső
  közreműködő fork-PR-jának workflow-ja jóváhagyást kér; API-val beállítva 2026-12-02, előtte `first_time_contributors`).
- Indítás Windows-belépéskor: a kezelő-konténer `--restart unless-stopped`; a Docker Desktop „Start Docker Desktop when you
  sign in” beállítással a belépéskor elindul, a kezelő magától újra regisztrál.

## Kockázat
- A gép kikapcsolt / Docker leállt: a saját futtatóra címzett jobok `queued` maradnak → vészkapcsoló (fent).
- `--privileged` DinD: a saját futtató csak saját ágon fut (fork soha), ezért csak a saját kódunk kap gépközeli jogot.
- Kapacitás: 4 helyi slot < 20 hosztolt; a kör ideje és az áteresztés mért összevetése a végrehajtási jegyzetben.
