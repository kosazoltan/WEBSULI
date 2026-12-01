# Végrehajtás: ADMIN-DIZAJN-KEDVELES

Terv: docs/specs/2026-12-01-admin-dizajn-kedveles.md

## Lépések

1. Docs: terv + ez a jegyzet.
2. RED: `tests/admin-dizajn.spec.ts` V5–V8 teszt bővítése (kedvelés-gomb ghost, azonos magasság, kedvelve sem tömör kék;
   390-en ≥ 44 px) — az origin/main kódon bukik (keretes, 32 px).
3. Kód: csak `client/src/pages/admin.css` — `.ws-admin .ws-file-card [data-testid^="button-like-"]` szabály (a nyilvános oldal
   érintetlen, a `LikeButton.tsx` nem változik).
4. Utána-képek (`ADMIN_SHOTS_DIR=D:/tmp/admin-qa-shots/kedveles-utana`), célzott e2e, tsc, check:test, preflight → lánc
   (`LANC_NO_MERGE=1`).

## Állapot

- [ ] docs
- [ ] RED
- [ ] kód + utána-képek
- [ ] kapuk + lánc
