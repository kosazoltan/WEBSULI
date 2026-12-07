# AGENT-PR-KORLAT-6 — G3.6: legfeljebb 6 nyitott ügynöki PR a WEBSULI-ban

**Tulajdonosi döntés (2026-12-06, űrlap):** „Emeld 6-ra a WEBSULI-ban (a CI ingyenes, mert a repó nyilvános, és minden PR egyesével olvad be).”

## Miért
- 12-06 délután a G3.6 (≤2 nyitott ügynöki PR) lett a szűk keresztmetszet: #858 és #854 foglalta a két helyet; a kész irodalom-szöveg (IRODALOM-SZOVEG-AUTO-LETOLTES, a tulajdonos gyártását blokkoló hiba javítása) és a claude-stream lánc `PR-NYITAS-VAR`-ral állt, mögöttük 8 terméklánc.
- Mért költség (GH-ACTIONS-KOLTSEG-1206): a WEBSULI Actions-költsége 0 USD (nyilvános repó); a merge továbbra is szigorúan egyesével megy (merge-démon).

## Mit
- `scripts/ops/gh-cost-guard/lib.mjs`: `DEFAULT_MAX_OPEN_AGENT_PRS = 6`, `maxOpenAgentPrs(env)` — `GH_COST_GUARD_MAX_OPEN_PRS` felülírás (csak pozitív egész; más → alapérték).
- `pre-pr.mjs` `slotStep({ max })`: a korlát paraméterezhető, az üzenet a tényleges korlátot írja.
- Tesztek: alapérték 6, env-felülírás, 5 nyitott → nyitható, 6 → vár; a meglévő „teli” tesztek explicit `max: 2`-vel, illetve 6 nyitott PR-ral.

## Elfogadás
- `node --test scripts/ops/gh-cost-guard.test.mjs` és `scripts/qa/gates/*.test.mjs` zöld.
