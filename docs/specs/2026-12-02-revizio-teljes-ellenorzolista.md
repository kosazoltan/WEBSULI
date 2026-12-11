# Terv: REVIZIO-TELJES — a teljes működési revízió ellenőrzőlistája (elvárt ↔ valós) + a fejlesztői folyamat tételeinek mérése

Feladat: `REVIZIO-TELJES` (tulajdonosi döntés 2026-12-02: a fejlesztői folyamat tételei és a teljes záró revízió autonóm módon
lezárandó, döntések űrlapon). Kapcsolódó: `K-069` (követelmény-DB 180 nap + revízió skill: `websuli-kovetelmeny-revizio`).
Ez a dokumentum (1) a feladatsor VÉGÉN futtatandó teljes revízió ellenőrzőlistája, (2) a már most mérhető pontok első mérése
(2026-12-02 ~13:20, origin/main b3ae28dd), (3) a fejlesztői folyamat 13 tételének mérése és lezárási módja.

## 1. Ellenőrzőlista (a feladatsor végén, ebben a sorrendben)

Minden sor: **elvárt** → **mérő parancs** (csak olvasó, fizetős hívás nélkül) → **küszöb**. A mérést a revízió-jelentés
(`docs/specs/<dátum>-revizio-teljes-jelentes.md`) táblázatába írd: érték, PASS / ELTÉR, eltérésnél feladat-DB-tétel vagy lelet.

| # | Terület | Elvárt | Mérő parancs | Küszöb |
|---|---|---|---|---|
| R1 | Tulajdonosi elvárások | minden kérés tételként él, a legfrissebb felülírás számít | `python scripts/kovetelmeny/gyujt.py --fetch -q` → `revizio.py allapot` | „nem elérhető” forrás: 0 |
| R2 | Elvárt ↔ valós | az automatikus összevetés leletei kezelve | `revizio.py ellenoriz`, `revizio.py lelet-lista` | `felulirt_de_nem_atvezetve` = 0; `magas` súlyú `elfelejtett` mind feladat-DB-tétel |
| R3 | Utasítás-inbox | minden tulajdonosi utasítás triázsolva, feladathoz kötve | `python D:/repo/Hermes-agent/scripts/folytonossag/inbox.py lista --uj`, `inbox.py orszem` | triázsolatlan 0; feladat nélküli 0 |
| R4 | Feladat-DB integritás | nincs bizonyíték nélküli `kesz`; álló tétel indokolt | `inbox.py orszem` (álló >3 nap), `feladat.py attekintes` | bizonyíték nélküli kész 0; >3 napos álló tétel mind eseménnyel |
| R5 | Nyitott PR-ok | minden nyitott PR-nak van feladat-DB-tétele és lánc-állapota | `gh pr list --state open --limit 500` (az alapértelmezett 30-as korlát részlistát adna); gazda: `task_links` (`kind='pr'`, `ref`=szám / URL) VAGY a feladat ága = a PR feje, és csak ezek hiányában `feladat.py kereses PR-<n>` (szöveges keresés — önmagában hamis „gazdátlant” adhat) | gazdátlan PR 0 |
| R6 | Lánc-sor | a leadott láncok lefutottak | `D:/tmp/lanc-sor.sum` (`rc=` megoszlás), `D:/tmp/kozponti-merge.sum` | rc≠0 mind feladat-DB-eseménnyel |
| R7 | Sor-démonok verziója | az élő D:/tmp-démon = a verziókezelt tükör | `bash D:/repo/Hermes-agent/scripts/websuli-lanc/sor/tukor-elteres.sh` | rc=0 (minden AZONOS) |
| R8 | Cronok élnek | memória-index, deploy-ütemező, életjel futnak | `memoria-index-cron.log` utolsó sora < 3 óra; deploy-ütemező utolsó jelentés; `websuli-eletjel.py` kimenete | mind friss, `vezerlo-regiszter` lépés a naplóban |
| R9 | Fő checkout friss | a hookok friss kódból futnak | `git -C D:/repo/WEBSULI rev-parse HEAD origin/main`, ág `main` (P-060 Q-10 után a gate:push is jelzi) | HEAD = origin/main |
| R10 | Kapu-hookok | Q-2 EARS: érvénytelen bemenet + kapu-köteles művelet → DENY; 100 000 karakter < 1 s | `node D:/tmp/rev-q2-probe.mjs <munkafa>` (verziókezelt változat: az R10 első futásakor `scripts/qa/hooks/` alá) + `node --test scripts/qa/hooks/*.test.mjs` | kapu-hookok: 8/8 DENY, minden < 1 s; tesztek zöldek |
| R11 | Kapuk tesztjei | a kapuk saját tesztjei zöldek | `node --test scripts/qa/gates/*.test.mjs scripts/qa/hooks/*.test.mjs scripts/ops/*.test.mjs` | 0 fail |
| R12 | CI-higiénia | szűk jogosultság, SHA-rögzítés, minden e2e-spec súlyozva, karantén nem elavult | `grep -n permissions .github/workflows/*.yml`; nem SHA-s `uses:` száma; `node --test scripts/qa/e2e-shards.test.mjs` | nem rögzített action 0; súly nélküli spec 0 |
| R13 | Élő működés | a main = élő deploy, health + revision OK | `D:/tmp/elo-proba/<main-SHA>.json` (`elo-proba.sh`) | verdict OK |
| R14 | Adatmegőrzés | minden nő tábla szabállyal vagy döntéssel | J10 leltár (`db-retention-inventory.mts`, csak olvasva) + J10B döntések | „nő-szabály-nélkül” mind döntéssel |
| R15 | Vezérlő-regiszter | a skillek / szkriptek / hookok kereshetők | `python scripts/kovetelmeny/vezerlo.py lista` | ≥ a repó vezérlőinek száma, a cron frissíti |
| R16 | Higiénia | munkafák, ágak, zárak rendben | `git worktree list`, `git branch`, `.git/*.lock`, `higienia-munkafak.sh` | árva munkafa 0 (minden munkafa nyitott PR-hoz / futó lánchoz tartozik); `.lock` 0 |
| R17 | Memória / TRAP | a csapdák és tapasztalatok rögzítve | `zaro-hurok.mjs check --repo D:/repo/WEBSULI` | PASS |
| R18 | Skillek | a repó-skill tükrök bájtazonosak, a skill-szinkron zöld | `node scripts/qa/gates/skills-sync-check.mjs` | PASS |

Lezárás: a jelentés összesítője (PASS / ELTÉR darabszám) a feladat-DB `REVIZIO-TELJES` eseményébe; minden ELTÉR → tétel vagy lelet.

## 2. Első mérés most (2026-12-02 ~13:20)

| # | Mért érték | Állapot |
|---|---|---|
| R1 | gyűjtés rc=0, „nem elérhető”: — ; összesen kesz 426, ismeretlen 173, elvart 76, reszben 76, felkesz 72, felulirt 10, elvetve 7, kapcsolo_ki 1 | PASS (forrás) |
| R2 | 10. revízió: nyitott leletek elfelejtett 84, félkész 151, felülírt-de-nem-átvezetett 7, kapcsoló-ki 1, nem mért 0 | ELTÉR — 7 felülírt-de-nem-átvezetett; a `magas` elfelejtettek (pl. K-083, P-013, P-014) a feladatsor végéig tételhez kötendők |
| R3 | triázsolatlan 0; 1 utasítás feladat nélkül | ELTÉR (1) |
| R4 | 17 feladat >3 napja nem mozdult (folyamatban/review) | ELTÉR (17) — a fejlesztői tételek ebben a körben mérve, lásd 3. |
| R5 | 49 nyitott PR | mérendő a végén (gazdátlanság) |
| R6 | lanc-sor.sum: 29 rc=0, 1 rc=1; kozponti-merge: zöld-merge sorok MERGED | ELTÉR (1) — az rc=1-hez még nincs feladat-DB esemény; a küszöb (minden rc≠0 eseménnyel) csak a hivatkozás után teljesül (review #825) |
| R7 | `tukor-elteres.sh` → 10/10 AZONOS (Hermes-agent de30f046a) | PASS |
| R8 | memória-index cron kézi futás rc=0, `vezerlo-regiszter … 175 változatlan` sor a naplóban | mérendő — a kézi futás nem igazolja az ütemezett működést; mindhárom folyamat (memória-index, deploy-ütemező, életjel) automatikus futásának időbélyege + eredménye kell (review #825) |
| R9 | HEAD = origin/main = b3ae28dd, ág main | PASS |
| R10 | mainen: kapu-hook 6/8 DENY (#158 szöveg `tool_input`, #160 tömb `command` ENGED) → javítás PR-ban (FELADAT#31 Q-2); javítás után 8/8, ≤ 318 ms | ELTÉR → PR |
| R11 | gates 206/206, hooks 68/68 (a javító ágakon) | PASS |
| R12 | permissions 3/3, nem rögzített action 0; súly nélküli spec 35/114 → PR (P-050) | ELTÉR → PR |
| R13 | `elo-proba/b3ae28dd….json` OK | PASS |
| R14 | J10 leltár: 18 nő szabály nélkül, 12 növekedése nem mérhető → J10B javaslat + DÖNTÉS-KELL | ELTÉR → döntés |
| R15 | 175 vezérlő (szkript 113, leírás 28, skill 24, hook 10) | PASS |
| R16 | 72 munkafa, 108 helyi ág, `.lock` 0 | mérendő a végén (49 nyitott PR + futó láncok mellett nem takarítható) |
| R17–R18 | a záró hurokban | — |

## 3. A fejlesztői folyamat tételei — mérés és lezárás (2026-12-02)

| Tétel | Mi van kész (bizonyíték) | Valódi hiány (mért) | Lezárás |
|---|---|---|---|
| P-045 Audit-hook szigorítás | #499, #506, #520 (MERGED 2026-11-20); Q-1, Q-3 kész; hook-tesztek 68 | Q-2 maradék: #158/#160 (lásd R10); Q-4 (hamis tiltások), Q-5 (runbook, ConfigChange, MCP — a `.claude/settings*.json` tulajdonosi) | Q-2 → PR; Q-4, Q-5 → al-tételek (`P-045-Q4`, `P-045-Q5`) |
| P-050 CI E2E hangolás | #514, #518, #673 (SHA + permissions), #743 (karantén) | 35/114 spec súly nélkül, nincs „minden spec súlyozva” őr | PR (súlyok a mért artefaktumból + őr) |
| P-051 Ügynökvezérlés 2. lépcső | #488 (1. lépcső); a központi sor-démonok + cron-szkriptek verziókezelve (Hermes-agent `scripts/websuli-lanc/sor/`, `cron/`, de30f046a) | AGENTS.md / `.cursor` diéta 2. lépcső (védett fájl), `.cursorrules` sorsa, függőség / márkanév / VPS-doksik | al-tételek `P-051-B` (AGENTS-diéta), `P-051-C` (`.cursorrules` — DÖNTÉS-KELL), `P-051-D` (holt kód / márkanév / VPS) |
| P-053 Havi perf-audit | #478 kérdésbank; a sitemap már nem olvas `content`-et (`storage.ts` 408–415); a design-asset útvonalak `immutable` | `database/info` teljes `users`-tábla + leckelista a két számhoz; nincs mérő és havi ütemezés | `P-053-A` → PR; `P-053-B/C/D` al-tételek |
| P-060 Háttérfigyelők életciklusa | életjel-őr cron (15 perc), LÁNC-SOR (alügynök-kilépés nem öl láncot), deploy-ütemező ff-pull (5 perc), sor-démonok verziókezelve | Q-10: a kapu nem jelzi az elavult fő checkoutot; a párosító linkek újrakiadása ellenőrizetlen | Q-10 → PR; `P-060-B` (párosító link rotáció, szintetikus teszt) al-tétel |
| P-062 Oldalszál-átadó | pótlási terv 127. sor: „lezárva — a teendők a TGM-szeletekben (P-028…P-033)”; a szeletek élő tételek (#805, #807, #808, #810 nyitott) | nincs saját teendő | kész (átvezetve P-028…P-033-ba) |
| FELADAT#278 KB-kártyák | — | a kártyák lezárása kanban-művelet (ebben a körben kanban tilos); a feladat-DB-ben kártyánkénti bizonyíték nincs (`task_links` kanban-hivatkozás 3, ezek közül egyik sem) | BLOKKOLT (kanban-kör kell) |
| FELADAT#270-B doc-drift 2. szelet | 1. szelet: #766 (nyitott, link-ellenőrző) | a 2. szelet a #766-ra épül (ugyanaz a checker) | al-tétel felvéve, #766 beolvadása után |
| VEZERLO-REGISZTER-DB 2. | 1. szelet #764 (MERGED); cron-bekötés: a memória-index cron halott `scripts/regiszter/index.py` lépése → `vezerlo.py index` (mérve: 175 vezérlő, 0,3 s) | Hermes-cronok és Hermes-agent szkriptek indexelése, szelektív betöltés | cron-bekötés kész (Hermes-agent de30f046a); `VEZERLO-REGISZTER-DB-B` al-tétel a maradékra |
| FELADAT#31 Q-2 | Q-1, Q-3 kész | #158/#160 | PR |
| P-054-J7B | J7 írásőr: #786 nyitott (`assertProdWriteAllowed` nincs a mainen) | a bekötés a #786-ra épül | BLOKKOLT (#786 beolvadására vár) |
| P-054-J10B | J10 1. lépés leltár: #792 (nyitott) | megőrzési szabály-javaslat + döntés | PR (csak javaslat) + DÖNTÉS-KELL |
| K-069 Követelmény-DB 180 nap | `scripts/kovetelmeny/gyujt.py` (`--napok 180` alap), `revizio.py`, skill `websuli-kovetelmeny-revizio` (3 tükör); mérve: gyűjtés rc=0, revízió #10 | — | kész (bizonyíték: mainen lévő fájlok + mai futás) |

## 4. DÖNTÉS-KELL (űrlapra)

1. P-054-J10B: a megőrzési javaslat csoportonként (A–G) — `docs/specs/2026-12-02-or-j10b-megorzesi-javaslat.md` 5. szakasz.
2. P-051-C: `.cursorrules` (396 sor): a WEBSULI-specifikus rész a `.cursor/rules/websuli-core.mdc`-be, a többi archívumba?
3. P-045-Q5: a `.claude/settings.json` matcher-bővítés (MCP PR-eszközök a kapu-hook alá) — a beállítást a tulajdonos alkalmazza.
4. FELADAT#278: engedélyezett-e egy kanban-kör a KB-kártyák lezárására (kártyánként bizonyíték szükséges)?
