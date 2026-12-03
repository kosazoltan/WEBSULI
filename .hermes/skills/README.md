# Repó-saját skillek (WEBSULI)

Ide kerülnek a CSAK erre a repóra érvényes Hermes-skillek: `.hermes/skills/<repo>-<téma>/SKILL.md`
(+ opcionális `references/`, köztük témaspecifikus `references/TRAP.md`).
Gyári/globális skillt ide ne másolj, és ne módosíts — KIVÉTEL (tulajdonosi utasítás 2026-12-03): a böngészős (E2E)
teszteléshez használt két katalógus-skill repón belüli másolata, változatlanul, licencfájllal:
- `.hermes/skills/e2e-testing-patterns/` — megbízható Playwright-E2E minták (állapotra várakozás fix idő helyett,
  független tesztek, trace viewer); flaky-teszt diagnózisnál kötelező betölteni.
- `.hermes/skills/playwright/` (OpenAI curated, Apache-2.0: `LICENSE.txt`, `NOTICE.txt`) — böngésző-automatizálás és
  UI-hibakeresés terminálból (`playwright-cli`).
A S7.3 tilalmak (timeout-emelés, retry, skip, assertion-lazítás) ezeknél is érvényesek.

Záró hurok skill-ellenőrzése: minden új `.hermes/projekt/TRAP.md` sor `skill-hivatkozás` cellája
létező skill-útvonal (pl. `.hermes/skills/<név>/SKILL.md`) vagy `nincs-skill: <indok>`.
