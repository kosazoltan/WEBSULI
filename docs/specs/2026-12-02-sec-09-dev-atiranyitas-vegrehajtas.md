# SEC-09 végrehajtás

Terv: docs/specs/2026-12-02-sec-09-dev-atiranyitas.md

1. RED: `tests/vercel-dev-redirect.test.ts`.
2. Kód: `source/vercel.json` (rewrite → redirect).
3. Ellenőrzés: a `vercel.json`-t olvasó tesztek, preflight; élő próba a telepítés után (kézzel, `curl -sI`).
