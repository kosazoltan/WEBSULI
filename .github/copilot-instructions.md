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
