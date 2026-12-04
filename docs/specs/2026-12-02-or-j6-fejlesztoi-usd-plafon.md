# P-054 J6 — fejlesztői USD-plafon (helyi, fizetős modellhívást indító szkriptekre)

Feladat-DB: P-054, terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5. Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd:
a futás előtt száraz próbát csinálsz, és az éles adathoz csak olvasásra nyúlsz, ahol lehet”.

## Probléma (mérve)
- A helyi fizetős szkriptek (`scripts/measure/single-run-measure.mts`, `scripts/measure/answer-key-replay.mts`, egyszeri
  bankjavító szkriptek) költségkorlátja ma szkriptenként kézzel másolt kód vagy semmi.
- P7C bankjavítás (2026-12-02): a kézzel írt főkönyv a gyorsítótár-írást 1,25×-ös áron számolta, de az egyfutásos kliens
  `ttl: "1h"`-val ír, ami 2× (`shared/run-budget.ts` `PRICE_PER_MTOK.cacheWrite = 8`, review #757) — mért eltérés egy leckén
  3,96 → 5,12 USD (+29 %). A plafon így a valós költés fölött engedett volna. A 2026-12-02-i első körben a plafon elérésekor egy
  félkész lecke 3,42 USD-je veszett el, mert a plafon csak a hívások ELŐTT, a lecke indításakor nem nézett előre.

## Termék-belépő
`LessonConversation.prototype.send` (`server/studio/single-run/conversation.ts`) — minden fizetős modellhívás (fő és friss
beszélgetés) ezen megy át. Bekötve: `single-run-measure.mts`, `answer-key-replay.mts`.

## Megoldás — `source/scripts/lib/usd-cap.ts`
- `replyCostUsd(reply)`: Opus (`claude-*`) a `PRICE_PER_MTOK` szerint (be 4, gyorsítótár-olvasás 0,4, gyorsítótár-írás 8,
  ki 20 USD / M token; a gyorsítótár-írás KÜLÖN), GPT: 2 / 0,2 / 2 / 10 (az írás nem drágább). Használat nélküli válasz → 0.
- `usdCapFromEnv(env, fallback)`: `WEBSULI_USD_CAP` (pozitív szám) vagy az alapérték (15 USD). Érvénytelen érték → hiba (nem
  csendes alapérték).
- `installUsdCap({ cap, ledgerPath, label })`: a `send` becsomagolása: hívás ELŐTT `spent ≥ cap` → `UsdCapError`, hívás UTÁN a
  költség a főkönyvbe (JSON, minden hívás után kiírva; a korábbi futások tételei is számítanak — újraindítással nem kerülhető
  meg). Visszaad: `spent()`, `setItem(név)`, `canStart(upper)` (előretekintés: `spent + upper ≤ cap`), `uninstall()`.
- Bekötés: a két mérőszkript a modellhívás előtt `installUsdCap`-et hív (`<outDir>/usd-ledger.json`); a plafon a kimenetbe kerül.

## Szintetikus szerződéses teszt
`source/tests/usd-cap.test.ts`: árképlet (a P7C Talaj mért számlálóival: 5,12 USD), GPT-ár, env-értelmezés, plafon: a plafon
elérése után a következő hívás nem indul (hamis modellkliens, hálózat nélkül), a főkönyv folytatódik új telepítéskor,
`canStart` előretekintés, `uninstall` visszaállít.
