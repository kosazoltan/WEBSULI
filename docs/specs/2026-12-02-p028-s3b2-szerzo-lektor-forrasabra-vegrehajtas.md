# P-028 S3b-2 — végrehajtás

Terv: docs/specs/2026-12-02-p028-s3b2-szerzo-lektor-forrasabra.md

1. docs (ez + a terv).
2. RED: `source/tests/source-visuals-author-lektor.test.ts` — a szerzői prompt nem mondja ki az `animate` elhelyezést és a
   szókeret-kivételt, a lektor nem kap tételenkénti összevetési szabályt, a leckenézet nem jelöli a `sourceVisualId`-t.
3. Kód: `server/studio/step-io.ts` (`SOURCE_VISUALS_RULES.author` / `.lektor` — csak leltár mellett aktív),
   `server/studio/lektor-view.ts` (`forrástétel: <id>` jelölés).
4. Szándékos promptváltozás: `tests/source-visuals-flag.test.ts` leltáros kérés-lenyomatai újraszámolva
   (`node --import tsx tests/helpers/production-prompt-fingerprint.ts .`).
5. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

## Eltérés a tervtől

- A 2026-11-18-as terv S3b-je egy PR; a szeletméret-szabály miatt négy részre bontva (P-028-S3B1..S3B4).
- A szókeret-mondat nem a mindig aktív `TERJEDELMI KERET` sorba kerül (az a tervező promptjába és a kapcsoló KI állapotába is
  belenyúlna), hanem a szerző leltár-szabályai közé: csak akkor hangzik el, ha van forrásábra.
- A „katalógus megnevezi az öt fajtát” pont már a főágon van (TGM S3a-1a: `promptAnimKinds` + `SOURCE_VISUAL_PARAMS_CONTRACT`).
- A lektor eddig nem látta, melyik blokk melyik tételt mutatja — a leckenézet `forrástétel: <id>` jelölése ehhez szükséges.
- Sorrend: a szókeret-mondat az S3b-1 (#805) mérését írja le; kódfüggés nincs, az ág origin/main-ről indul, de a #805 után
  olvadjon be.
