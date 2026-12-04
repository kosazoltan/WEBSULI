# Végrehajtás: P-054 J8 — web push küldéskori őr + titkosítási e2e

Terv: docs/specs/2026-12-02-or-j8-push-e2e.md

Ág: `feat/or-j8-push-e2e`, munkafa `.claude/worktrees/orj8` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/push-delivery.test.ts` — a még nem létező `server/push-delivery.ts`-re.
3. Kód: `source/server/push-delivery.ts`; `source/server/pushNotifications.ts` a két küldő függvényben `deliverPush`.
4. Ellenőrzés: célzott tesztek (`push-delivery`, `push-endpoint`), tsc, check:test, eslint; élő adat csak olvasva
   (`push_subscriptions` darabszám: 0). Élő push-küldés nincs.
5. Preflight, lánc (`LANC_NO_MERGE=1`).

## DÖNTÉS-KELL (nem blokkoló)
Ha a „push-e2e” böngészős (Playwright) feliratkozás → értesítés próbát jelentett: a kapugyorsítás miatt ez csak a CI-ben, külön
szeletként futhatna (~+1–2 perc spec); a jelen szelet a kézbesítés kriptográfiai útját node-tesztben bizonyítja.
