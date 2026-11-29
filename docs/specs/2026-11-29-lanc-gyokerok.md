# Kapulánc-gyökérokok (LANC-GYOKEROK) — mért hibataxonómia és gyökérok-javítások

Tulajdonosi kérés (2026-11-29): „Ha ennyi elakadás van, nem lenne értelmes magát a láncot vizsgálni és megkeresni egy
gyökerokot, hogy a továbbiakban ne bukjon el.” Feladat-DB: `LANC-GYOKEROK`.

## Bizonyítékforrások (mérve 2026-11-29)

- 163 lánckimenet (`D:/tmp/*-chain*.out`, 74 különböző lánc, 2026-11-25 … 11-29), az utolsó döntő sor szabályalapú
  besorolásával (a besoroló a végrehajtási jegyzetben).
- Tapasztalat-SQL: 39 „lánc … rc=” sor (`tapasztalat.esemeny`).
- Bot-review: az utolsó 25 beolvadt PR (#658–#682) 45 gyökér-szála (vercel 17, Codex 16, Sourcery 12; 14 PR-en).
- Kapu-bizonyítéknaplók (`.git/websuli-qa-evidence/logs`), a mai napon a vezérlő által megfigyelt bukások (a)–(j).

## Taxonómia (futásszintű darabszám a 163 kimeneten; „ma” = a vezérlő 2026-11-29-i megfigyelése)

| # | Kategória | Darab | Példa | Gyökérok | Javítás |
|---|---|---|---|---|---|
| 1 | Bot review-szál a PR UTÁN (rc=2) | 49 futás; 45 szál / 25 PR | #668: 7 szál (regex túl tág / szűk) | a helyi ellenőr általános promptja nem kérdez rá a repóban visszatérő hibaosztályokra | determinisztikus bot-hibaosztály emlékeztető a preflightban (21/31 felismerhető szálat jelzett); a modell-alapú lista (3/11) alapból KI — a ≥ 95%-os szabály miatt |
| 2 | Élő végpont `/api/rt/status` (gate:merge, rc=5) | 6 futás; 7 SQL-sor | kliensip, mdhig, klipszoveg: `fetch failed` | a `websuli.vip` (Vercel 76.76.21.21) erről a gépről nem érhető el (ma: curl 000, `UND_ERR_CONNECT_TIMEOUT`); a kapu egyetlen hosztot próbál | tartalék hoszt: ugyanaz a végpont az eredeten (a `source/vercel.json` az `/api/*`-ot a `websuli-api-eu.onrender.com`-ra írja át) — csak hálózati hibánál, a válaszadó hoszt a jegyzetben |
| 3 | gate:pr időkeretes lépés terhelés alatt (learning-db, böngészős út) | 6 futás + ma 2 (a) + 1 (b) | learning-db 502 s a láncban (kerete 480 s), egyedül 310 s / 369 pass | két nehéz lépés fut egyszerre (`NEHEZ_SLOTS=2`): a mért, időkeretes lépés CPU-versenyben túllépi a keretet | EGY naplózott, kizárólagos (minden nehéz helyet lefoglaló) újrafutás, ha CSAK ilyen lépés bukott; kizárólagosan is bukó lépés valódi hiba |
| 4 | Kapu-bizonyítéknapló felülíródik | (a), (b), (c) bizonyítéka elveszett | `pre-pr-gate-learning-db.log` a közös `.git`-ben: a következő lánc felülírja | a naplók a git közös könyvtárában, munkafától független néven | `WEBSULI_GATE_LOG_DIR`: a lánc saját könyvtárába is másolat |
| 5 | Helyi ellenőr: „értelmezhetetlen modellválasz — nincs ítélet” (c) | ma 1+ | üres lr → NINCS-ITELET | az újrapróba determinisztikus (seed 42, temperature 0) → ugyanazt a hibás választ kapja; 4000 karakter alatti darab nem felezhető | 2. próba: javító újrakérdezés (a hibás válasz jelzése) más seed-del; a nyers hibás válasz naplóba |
| 6 | Késői ESLint / no-lookbehind / tsc (g) | 2 futás + ma | admindizajn ESLint, tgp4b2 `no-lookbehind-client.test.ts` | a gyors ellenőrzések csak a nehéz-zár MÖGÖTT (gate:stage / gate:push) futnak; a lookbehind-őr nem célzott teszt | `scripts/qa/gates/preflight.mjs` a zár ELŐTT: lint gyors mód (diff-check, ESLint 0 figyelmeztetés, tsc, repó-szabályok) + három-fázis + PR-leírás + repó-szintű őr-tesztek |
| 7 | Három-fázis sorrend / tervhivatkozás (h) | 5 futás | „A végrehajtási utasítás … az első kódcommit után” | docs-commit a kód után / hiányzó `Terv:` sor | már kezelve (terv-ellenőr + automatikus `docs-elore.sh`, rc=4 a nehéz lépések előtt); az előellenőrzés is futtatja |
| 8 | PR-leírás sablon (i) | 2 futás | hiányzó „Nem futtatott” sor | a sablon kézzel készül | előellenőrzés + hiányzó sablonnál a generátor kitölthető vázat ír |
| 9 | Hiányzó node_modules (j) | 1 futás + ma | tgskill C-38 | friss munkafán nincs junction | a lánc maga hozza létre a junctiont (a fő checkout `source/node_modules`-ára) |
| 10 | Naplózási hiba: rossz / üres bukásüzenet a tapasztalat-SQL-ben | 39 sorból 23 szennyezett, 7 üres | „lánc kliprss rc=2: #33157 … klipszoveg rc=5” | a bukásüzenet a TELJES napló első illeszkedő sora — ez a lánc elején kiírt csapda-visszaolvasás (régi bukás); a `gate:merge BUKOTT:` után a FAIL sor új sorban jön | lépésjelzők (`LANC-LEPES`), az utolsó bukássor a visszaolvasás kizárásával, lépésnévvel |
| 11 | CI bukás (E2E rész 2) | 16 futás (11-26 … 11-28) | „CI BUKOTT: E2E rész (2)” | CI-oldali flake, a #650 / #653 FLAKE-PR-ok kezelték; 11-28 18:30 óta 0 | nem a lánc hibája — figyelés |
| 12 | Kódütközés a main beolvasztásakor | 3 futás | FileCard.tsx | valódi párhuzamos módosítás | tervezett megállás |
| 13 | Teljes egységteszt (gate:push) nem a szelet fájlján | 4 futás | scorer-corpus, source-visuals-flag | valódi függés: a szelet (S7a #663, SK4 #667) a közös szabályt / kaput változtatta, a célzott leképezés ezeket nem futtatja — a teljes futás a helyes fogás (game-quiz-contract-cache: terhelés, #655 javította) | nincs új javítás; a 4. pont naplója |
| 15 | E2E készenlét: interakció a lusta betöltőképernyőn | ma 1 (b) + 1 rejtett | lesson-design fókusz; lesson-fusion B2 | a `fonts.ready` nem készenléti jel; terhelés alatt a megjelenés késik | #683 (konkrét) + `e2e-readiness-guard.test.ts` (általános őr) |
| 14 | „Binary file … matches” az lr-hurokban (d) | ma 1 | grep nem-UTF-8 bájton | `grep` bináris módra vált | már javítva (`grep -a`), mindkét példányban ellenőrizve |
| — | Beolvadt / rendben | 49 futás | | | |
| — | Azonos-bukás-őr, folyamatban / megszakadt | 10 futás | | | |

## Bot-review hibaosztályok (45 szál, kézi besorolás)

Regex / heurisztika túl tág vagy szűk (hétköznapi szöveg is illeszkedik) 9 · hiányos összevetés (elhagyott elem, darabszám,
átnevezés / bináris törlés széleset) 7 · újrapróba / kimerült állapot / leállás két lépés között 5 · régi mentett állapot vagy
lenyomat felülírva (checkpoint-folytatás, régi worker, hash-újrahasznosítás) 5 · dokumentum / fogyasztó nem követi a
változást (archívum, záró jelölő, igazolatlan állítás) 5 · kerekítés a küszöbdöntés előtt, lebegőpont 3 · git-szemantika
(squash, szóköz) 3 · sebességkorlát / időkorlát kötegelt műveletnél 2 · bizalmi lánc (XFF) 2 · UI (mobil túlcsordulás,
kontraszt) 2 · telepítési topológia (kapcsoló a statikus frontenden) 1 · hatástalan teszt 1.

## Döntések

- Minőségi kapu nem lazul: a keretek (480 s, 4,5:1 kontraszt, ESLint 0 figyelmeztetés) változatlanok; az újrafutás egyszeri,
  naplózott, kizárólagos, és csak bizonyítottan időkeretes lépésre.
- A tartalék hoszt ugyanazt a háttérszolgáltatást kérdezi (a Vercel csak átír rá); HTTP-hibánál NINCS tartalék.
- A helyi ellenőr ítéletszabálya változatlan; az ellenőrzőlista csak a figyelmet irányítja.
- Lánc-szkriptek (Hermes-agent `scripts/websuli-lanc/`): lépésjelzők, naplózás, előellenőrzés-bekötés, junction, kizárólagos
  újrafutás — közvetlen commit ott; a kapuk (WEBSULI) ebben a PR-ban.
