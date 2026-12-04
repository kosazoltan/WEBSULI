# Copilot — review-utasítás (WEBSULI)

Magyarul válaszolj. A részletes szabály az `AGENTS.md` „Review guidelines” szakasza (a kezelt blokkon kívül) (`docs/specs/2026-10-18-atfogo-review.md`).

- **Kör:** a review a TELJES PR-re és a diff által érintett programrészekre szól, nem csak a legutóbbi push diffjére.
- **Szeletes funkció** (a PR leírásában „S1–Sn”): a funkció tervét (`docs/specs/…`) és a már összevont szeleteket is nézd,
  végponttól végpontig.
- **Kötelező szempontok:**
  - adatszerződés a lépések között;
  - biztonság és adatvédelem: token, titok, személyes adat; CSRF / origin;
  - regresszió a meglévő folyamatokban;
  - időzóna (Europe/Budapest);
  - migráció ↔ séma;
  - indítás / cron / leállítás;
  - félkész munka: a PR-hoz tartozó spec és `-vegrehajtas.md` minden pontja teljesült-e (befejezési mandátum);
  - Windows x64: architektúra-függő útvonal, bináris vagy csak egy CPU-n települő függőség.
- **Evidencia:** csak fájl:sor hivatkozással és konkrét hibaforgatókönyvvel jelezz hibát.

## Költségvédelem — GH-COST-GUARD v2 R2.4 / R7 (kötelező, `GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md`)

A Copilot coding agent és a Copilot review Actions-percet és prémium kérést fogyaszt. Ezért a Copilot (agent, review, workspace):
- **NEM futtat E2E-t** (Playwright / böngésző / vizuális / terheléses teszt) — az E2E kizárólag a fejlesztő gépén, helyben fut (R2.2–R2.4);
- **NEM futtat tesztcsomagot, buildet, lintet** és nem indít workflow-t ellenőrzés céljából — a helyi kapuk (`gate:push`, `gate:pr`)
  futtatják, a CI csak megerősít;
- **NEM végez CI-debug-kört** (push → CI-várás → javítás → push); CI-bukásra csak a naplóból fájl:sor hivatkozással jelez;
- **NEM végez tömeges refaktort**; egyszerre legfeljebb 1 Copilot-agent munkamenet a repóban, és csak helyben nem elvégezhető feladatra.

## Copilot code review kérése TILOS — GH-COST-GUARD v2.1.0 R7.1 (kötelező)

Mért (2026-12-01..02): a Copilot-költség 100%-a „Code Review model”, 659,71 USD / 29 review (~22 USD / review). Ezért:
- Ügynök (és bármely automatizmus) SEMMILYEN módon nem kér Copilot code review-t: `gh pr create --reviewer copilot`,
  `gh pr edit --add-reviewer copilot` / `@copilot`, `copilot-pull-request-reviewer`, REST/GraphQL `requested_reviewers` /
  `requestReviews` a Copilot-bottal, „@copilot review” PR-leírásban vagy kommentben, újrakérés böngésző-automatizálással — mind tilos.
- `copilot_code_review` típusú ruleset létrehozása / módosítása és a repó Copilot code review beállításainak módosítása tilos (R7.1.2–3).
- Helyette: helyi review az ügynök modelljével a `git diff`-en (0 GitHub-költség) + emberi review (R7.1.4). Copilot review csak akkor,
  ha a tulajdonos a chatben egy megnevezett PR-ra kifejezetten kéri — költségtételként jelentve (R7.1.5).
