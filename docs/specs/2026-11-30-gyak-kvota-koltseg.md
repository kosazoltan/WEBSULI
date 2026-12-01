# GYAK-KVOTA-KOLTSEG — a gyakorlati csomagkvóta miatti bank-újragyártás költsége

Feladat: `GYAK-KVOTA-KOLTSEG` (forrás: S10-MERES-5USD, `D:/tmp/s10/JELENTES.md` §2.5, §3).

## Probléma (élő adatból mérve, 2026-11-30)

A Stúdió egyfutásos leckegyártásának költsége 2026-11-27 óta kb. duplájára nőtt. Forrás: `studio_jobs.output.telemetry`
(állomásonkénti token), Render-napló `[EGYFUTÁS] bankcsomag N. fejezet, K. kísérlet: <ok>` sorai. Becsült ár: Opus $5 / $0,40
(gyorsítótár) / $20 per M token.

| Állomás (medián / lecke) | 11-10…11-26 (34 lecke) | 11-27…11-29 (10 lecke) | Δ |
|---|---|---|---|
| **teljes** | **7,02 USD** | **13,00 USD** | +5,98 |
| gyakorlóbank | 2,56 USD, 11 hívás, 1 javító | 6,73 USD, 26 hívás, **15 javító** | **+4,17** |
| ellenőrzés (válaszkulcs-teszt, vak kvízszűrő) | 1,27 USD, 23 hívás | 1,94 USD, 38,5 hívás | +0,67 |
| forrás és tudásbank | 0,69 | 0,90 | +0,21 |
| többi (tananyag, lektor, ábrák, terv, szókeret) | ~2,6 | ~3,0 | ~+0,4 |

A bank-javító fordulók oka (Render-napló, 11-27…11-29, 187 bukott csomagkísérlet; 11-16…11-26: 56, kvóta-ok **0**):

| Ok | Kísérlet | Arány |
|---|---|---|
| CSAK gyakorlati kvóta (`practiceQuotaProblems`) | 174 | 93% |
| — ebből a felső határ túllépése („legfeljebb N lehet”) részt vesz | 144 (az összes bukásból) | 77% |
| — csak alsó határ („legalább N kell”) | 32 | 17% |
| kvóta + más hiba | 3 | 2% |
| kvóta nélküli hiba | 10 | 5% |

97 csomag bukott legalább egyszer (a ~115 csomagból, ≈ 84%); 32 csomag háromszor egymás után ugyanazzal a kvóta-hibával
(pl. „tasks: 8 tételből 7 igazolt alkalmazás; legfeljebb 6 lehet” ×3), és csak az utolsó kísérlet engedménye engedte át.

## Gyökérok

1. **A kvóta-hiba csomagszintű → teljes újragyártás.** A `practiceQuotaProblems` üzenete („quiz: 17 tételből 16 …”) nem nevez
   meg tételt, ezért a `repairPermissions` csomagszintűnek veszi, és a javító kör a TELJES csomagot írja újra (≈ 9,2 k kimeneti
   token / kör, ≈ 0,26 USD), a válaszkulcs-tesztek pedig minden körben az összes feladatra újra lefutnak (ellenőrzés +0,67 USD).
2. **A felső határ túllépése nem javul újragyártással.** A modell a „legalább / legfeljebb / cél” sávot túllövi (a felidéző
   `intent=recall` kérdésbe is konkrét számot / idézetet tesz, amit a program alkalmazásnak számít); a teljes újraírás oszcillál
   (felső → alsó → felső), azonos hibával háromszor fut.
3. Időben: TG-P4b (#631, `STUDIO_PRACTICE_QUOTA=on`, 11-26 22:53) — az első kvóta-bukás a naplóban 11-27 01:xx.

## Megoldás (a gyakorlati cél — 60–75%, cél kétharmad — változatlan)

1. **Célzott kvóta-javítás** (`practiceQuotaRepairIssues` + `targetedQuotaIssues`, `shared/practice-policy.ts`): a csomagszintű
   kvóta-hiba helyett a program determinisztikusan kijelöli a cserélendő tételeket (`<id>: …`): sáv FELETT a célig felesleges
   alkalmazó tételt (előbb a felidéző címkéjű, de konkrét adatos kvízkérdést; a fogalmankénti `intent=apply` / alkalmazó tétel
   marad) fogalmi felidézéssé, sáv ALATT a P7C szabálya szerint fogalmi tételt alkalmazóvá. Így a javító kör a meglévő
   JAVÍTÁSI MÓD-ban fut (csak a kijelölt tételek jönnek vissza), nem teljes újragyártás. Ha egy bankban nem jelölhető ki tétel,
   annak csomagszintű hibája marad (régi viselkedés).
2. **Felső határ: legfeljebb 1 célzott kör.** Ha a csomag hibája CSAK a felső határ túllépése, és már volt rá célzott javító kör,
   a csomag nyitott leletként átmegy (`practice-quota` jelzés; a végleges bank mérése — P4c `practiceAudit` „magas” — jelzi).
   Az alsó határ (túl kevés alkalmazás) javítása a régi körszámmal, de célzottan fut — a gyakorlati arány nem csökken.
3. **Válaszkulcs-teszt tartalom szerinti gyorsítótárral** a csomag körein át — a változatlanul visszaadott (vagy csak gépileg
   kalibrált) feladat nem kér új ellenőrző hívást; a célzott körben csak a cserélt feladat fut újra.
4. **Szerződéssor pontosítása** (`practiceQuotaLine`, csak `STUDIO_PRACTICE_QUOTA=on`): kimondja, hány tétel legyen tiszta
   fogalmi felidézés, és hogy a kérdésben lévő szám / idézet / leírt helyzet alkalmazásnak számít — az első kísérlet találja el
   a sávot (a felső határ ne utólagos vágással / újragyártással teljesüljön).

## Becslés a javítás után (élő telemetria visszajátszása, `scripts/measure/gyak-kvota-koltseg.mts`)

A 187 bukott kísérletből a determinisztikus rész (1–3.) után: 58 kör elmarad (felső határ, 2+. kör), 116 célzott (≈ 30–50%
kimenet), 13 változatlan. Lecke-medián: **13,0 → ≈ 11,2–11,5 USD** (csak 1–2., az ellenőrzés-megtakarítás nélkül, óvatos); a 4. pont (első kísérlet a sávban) a maradék
kvóta-kört is megszünteti — várhatóan **≈ 7,5–8,5 USD**, ezt csak a következő élő gyártások igazolhatják (fizetős gyártás most
nem engedélyezett).

## Elfogadás

- [ ] RED: kvóta feletti csomagra a 2. hívás JAVÍTÁSI MÓD, csak a kijelölt azonosítókkal; tartósan sáv feletti válasznál legfeljebb
  2 hívás (a régi: 4 teljes); sáv alatti csomagnál is célzott a javítás.
- [ ] `practiceQuotaRepairIssues`: a fogalmankénti alkalmazó / felidéző kötelem marad; a sávon belüli bank üres.
- [ ] Költség-visszajátszás a rögzített élő telemetrián (determinisztikus teszt).
- [ ] Élő: a következő valódi gyártások mediánja ≤ 8 USD közelében (GYAK-KVOTA-KOLTSEG, következő lépés).
