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

## Eltérés / pontosítás a tervhez (mért okkal)

- Az ikon-gombok keskeny kártyán (1366 px, 3 oszlop) a következő sorba törnek; a kedvelés-gomb a „Megnyitás” sorában marad. Ezért
  az egy-vonal mérés a „Megnyitás” gombhoz képest történik (függőleges középpont eltérés ≤ 1 px), a magasság a szerkesztés-
  gombéval egyezik. A mérést a kódcommit adta a RED teszthez (a vizuális önellenőrzés két egymásnak ellentmondó választ adott).

## Állapot

- [x] docs (91257dd1)
- [x] RED: `-g "V5.4 kedvelés"` az origin/main kódon bukik (`1366 f-lesson liked=false: háttér nélküli` — `rgb(255, 255, 255)`).
- [x] kód: `admin.css` `.ws-admin .ws-file-card button[data-testid^="button-like-"]` (ghost, 36 px, kedvelve kék szív);
  `tests/admin-dizajn.spec.ts` 12/12 zöld (5,1 perc, a sorközép-mérés előtt) + a V5.4 teszt a sorközép-méréssel 1/1;
  érintett e2e (admin-responsive, classroom-badge, gimi-track-admin, material-title) 38/38.
- [x] utána-képek 37 db `D:/tmp/admin-qa-shots/kedveles-utana/`; előtte/utána: `D:/tmp/admin-qa-shots/kedveles-elotte-utana-{1366,390}.png`.
- [x] `tsc` 0, `check:test` 0, eslint 0.
- [ ] kapuk + lánc
