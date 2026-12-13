# STUDIO-RESUME-BANK-UJRA — a folytatás ne gyártsa újra a mentett gyakorlócsomagokat

Feladat: STUDIO-RESUME-BANK-UJRA (szülő: WEB-TANANYAG-VALODI). Tulajdonosi űrlap 2026-12-11: a kémia-9 próbagyártás (#876) +5 USD-s
folytatása elfogyasztotta a keretet (5,68 USD), és a gyakorlóbank csak 6/12 csomagig jutott.

## Mérés (éles job `98044a11`, csak olvasás)

A job bank-ellenőrzőpontjában 17 csomag van 11 fejezetre: a 0–5. fejezetnek KÉT csomagja van (az eredeti futásé és a folytatásé),
a 6–10.-nek egy. A folytatás tehát a 0. fejezettől kezdve MINDEN mentett csomagot újragyártott, amíg a plafon el nem fogyott.

Gyökérok: a csomag azonosítója (`baseHash`) a tanítási azonosság mellett illékony verziókat is tartalmaz:
- `skillVersion`: a futás workflow-pillanatképe (a tanult szabályok kódjai) — a folytatás ÚJ workflow-t indít, ÚJ pillanatképpel;
- `roleSkill`: a bank szerepkör-skill szövegének hash-e — egy közbeeső deploy megváltoztatja (12-11 05:41Z `2abfad6b9`, a futás
  05:04Z és a folytatás 06:39Z között);
- `memory`: a tantárgyi memóriablokk verziója — közben más gyártások bővíthetik.
Bármelyik változása után a mentett csomag hash-e nem egyezik, a folytatás nem találja, és fizetős újragyártás indul.

## Szabály

- R1 A folytatás (mentett ellenőrzőpont, nincs lektori visszajelzés, nincs ütközés-javítás) a fejezet mentett csomagját akkor is
  felhasználja, ha CSAK az illékony mezők (`skillVersion`, `roleSkill`, `memory`) térnek el. A szigorú mezők (módszertan-,
  kalibráció-, szabályverzió, katalógus, pontozási szabályok, tanári kérés, forrásfeladatok, nyitómese) eltérése továbbra is
  újragyártást jelent (Review #359, #787, P-028 szándéka változatlan).
- R2 A mentett csomag a MOSTANI ellenőrzésen megy át (`validate`, autofix) — mint eddig a hash-egyező mentett csomag.
- R3 Az ellenőrzőpont fejezetenként rögzíti a csomag szigorú azonosságát (`units[hash] = { section, strict }`); a régi (azonosság
  nélküli) ellenőrzőpontnál a fejezet mentett csomagjai a tételek `sectionIndex`-e alapján jelöltek (a lektorált változat elöl).
- R4 Az átvétel naplózott (`bank-resume-reuse` eszköz-javítás: fejezet, melyik illékony mező tért el / régi ellenőrzőpont).
- R5 Friss futásban (üres ellenőrzőpont) és lektori körben a viselkedés bájtra változatlan.

## Elfogadás

- A1 Memória- / skillverzió-eltérés mellett a folytatás modellhívás nélkül kész (a régi teszt: „cache miss” dob).
- A2 Szigorú mező eltérése (pl. tanári kérés) mellett van modellhívás.
- A3 Régi formátumú ellenőrzőpont (nincs `units`) + illékony eltérés: modellhívás nélkül kész.
- A4 A meglévő ellenőrzőpont-, lektorkör- és bankjavítás-tesztek változatlanul zöldek.
