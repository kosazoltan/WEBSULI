# WEB-GYARTAS-MELLEKLET — csatolt fénykép, dokumentum és link az internetes tananyaggyártáshoz

Tulajdonosi kérés (#382, 2026-12-11): „a webes tananyag gyártáshoz kereséshez is lehessen feltölteni fényképet, dokumentumot,
linkeket, hogy annak segítségével tudj az interneten keresni és tökéletesen elkészíteni a tananyagot."

## Cél

Az internetes gyártás (Stúdió → „Internetes tananyag", `WebResearchAgentPanel`) eddig CSAK a szöveges kérésből keresett. A tanár
most csatolhat:

- **linkeket** (legfeljebb 10, `http(s)`): a program ezeket MINDENKÉPP letölti (a biztonságos `fetchPublicPage`-dzsel, SSRF-védelem
  változatlan) és elsődleges forrásként adja a gyártásnak; a keresés mellettük talál további oldalakat;
- **fényképet / dokumentumot** (legfeljebb 6 fájl, ugyanaz a forma és típuslista, mint a feltöltött anyagos gyártásnál: pdf, kép,
  docx, szöveg, mht): a fájlok a Stúdió-gyártás forrásai lesznek a letöltött oldalak MELLETT (a gyártás OCR-rel / kivonattal
  olvassa őket, mint a feltöltött anyagos útnál), és a keresés kiindulópontjai:
  - a szöveges fájlok rövid részlete és minden csatolmány neve a keresési kérés része;
  - a #907 szerinti Astra és az egyetlen tartalék Opus egyaránt medium szinten keres, mindkettő megkapja a szöveges összefoglalót és közvetlenül legfeljebb négy képet vagy PDF-et;
  - a folytatás azonos nevű, eltérő tartalmú melléklethez nem használhatja a korábbi keresés eredményét. Melléklet nélkül a korábbi kulcs érvényes marad.

## Szabályok

- R1 Séma: `attachments?: { links?: string[] ≤ 10 (http/https, ≤ 2000 kar.), files?: { name, kind, content }[] ≤ 6 }`; azonos
  fájlnév tilos, a fájlok tartalma együtt ≤ 25 millió karakter (a futás bemenete tartósan tárolódik). Csatolmány nélkül a viselkedés VÁLTOZATLAN (a meglévő tesztek ezt védik).
- R2 Keresési kérés: `searchMessageOf(message, attachments)` — a kérés + „CSATOLT ANYAGOK" blokk (linkek, fájlnevek, szöveges
  részlet ≤ 1500 kar./fájl), összesen ≤ 8000 karakter; a kérés maga SOSEM csonkul (a blokk rövidül).
- R3 Linkek: letöltés a keresés UTÁN, a keresés forrásai ELÉ (azonos URL egyszer); a hibás / üres link kimarad, és a futás
  állapotüzenete megnevezi. A tanár által adott oldal nem esik át a „tanítható oldal" szűrőn (szándékos forrás), csak a
  hibaoldal-szűrőn és a minimális szöveghosszon (képes / szkennelt oldal: a vizuálok miatt megmarad, mint eddig).
- R4 Fájlok: a csatolt fájlok a Stúdió-gyártás `files` listájának ELEJÉRE kerülnek (egyedi névvel); a gyártási utasítás jelzi,
  hogy a tanár csatolt anyagai elsődleges források.
- R5 Felület: a panelen „Fénykép / dokumentum csatolása" (fájlválasztó + kamera nélkül, a feltöltő űrlap olvasási módjával) és
  „Linkek (soronként egy)" mező; a csatolmányok listája törölhető. Újratöltéskor a futás követése megmarad; a fájlok tartalma
  NEM kerül a böngésző tárolójába (csak a futás azonosítója és a kérés).

## Elfogadás

- A1 Csatolmány nélküli kérés: a keresési kérés és a gyártási adatok bájtra a régiek.
- A2 Link + fájl: a gyártásnak átadott `files` elején a csatolt fájlok, utána a link letöltött oldala, majd a keresés oldalai.
- A3 A keresési kérés tartalmazza a linkeket, a fájlneveket és a szöveges részletet; 8000 karakter felett a blokk rövidül.
- A4 Hibás link: nem állítja meg a futást; állapotüzenet nevezi meg.
- A5 Sémahatárok: 11 link / 7 fájl / nem http link / azonos név → 400.
