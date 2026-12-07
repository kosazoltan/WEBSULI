# Végrehajtás — PUSH-KERET-30 (terv: `docs/specs/2026-12-07-push-keret-30.md`)

1. RED: `scripts/ops/tulajdonosi-dontesek.test.mjs` (döntés-nyilvántartás) + a G2.8 teszt 30-ra — mért bukás commitolva.
2. `scripts/ops/gh-cost-guard/lib.mjs`: `MAX_PUSHES_PER_DAY = 30`; `push-szamlalo.mjs` komment + üzenet; `README.md`;
   `GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md` G2.8.
3. Kapuk: `node --test scripts/ops/gh-cost-guard.test.mjs scripts/ops/tulajdonosi-dontesek.test.mjs`, eslint a változott
   fájlokra, `npx tsc --noEmit -p .` és `npm run check:test` (nehez.sh alatt), hibainjektálás (konstans 10) → RED.
4. `preflight.mjs --body-file D:/tmp/pushkeret30-body.tpl` → `lanc-general.sh … pushkeret30 … > D:/tmp/pushkeret30-chain.sh`
   (sorba állítás a fő session dolga: `lanc-sorba.sh pushkeret30`).

## Végrehajtási napló
- 2026-12-07 — friss ág (`fix/push-keret-30`) origin/main 2d0404ba-ról; a régi `chore/push-keret-20` ág elavult (lásd terv).
