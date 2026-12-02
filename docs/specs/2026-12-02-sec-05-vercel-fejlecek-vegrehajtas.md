# SEC-05 végrehajtás

Terv: docs/specs/2026-12-02-sec-05-vercel-fejlecek.md

1. RED: `tests/vercel-security-headers.test.ts` (a globális szabály és a kivételek).
2. Kód: `source/vercel.json` `headers`.
3. Ellenőrzés: célzott teszt + `tests/vercel-lesson-csp.test.ts`, preflight. Élő próba a telepítés után kézzel: `curl -D - https://websuli.vip/`.
