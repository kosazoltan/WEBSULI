# KISFILM-AOEDE-UJRAHANG — végrehajtás

Terv: docs/specs/2026-12-01-kisfilm-aoede-ujrahang.md

## Lépések

1. RED: `source/tests/kisfilm-ujrahang.test.ts` — hamis szolgáltatókkal: azonos szöveg, új hang, 0 szöveghívás, `only: "gemini"`;
   hanghibánál problémalista; a szkript a `--since` szűrőt és a megállást tartalmazza.
2. Kód: `revoiceCodeClip` + `codeClipDraftAnswer` (server/lesson-clips-code.ts), `scripts/kisfilm-ujrahang.mts`.
3. Ellenőrzés: egyfájlos teszt + `lesson-clips-code.test.ts`, `tsc`, `check:test`, eslint; lánc; utána száraz futás élesen,
   majd 1 kisfilm, ellenőrzés, a maradék.

## Eltérés a tervtől

Nincs.
