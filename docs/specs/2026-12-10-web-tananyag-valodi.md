# Internetes gyártás: valódi tananyag a forrásokról szóló beszéd helyett (WEB-TANANYAG-VALODI)

Tulajdonos (#359, 2026-12-10): „az internetes keresésből származó tananyaggyártás elkezd az internetes forrásokról beszélni —
hol keres, miként, milyen linkek —, ahelyett, hogy magát a valós tananyagot állítaná elő. Javítsd valós tananyagot gyártani
képes folyamattá.”

## Mért állapot (élő DB, csak olvasás, 12-10)

- `ai_generation_requests` web_research_*: az utolsó futások (11-05 … 11-24) közül kettőből lett tudástár tanítható tartalom
  nélkül:
  - „Kémia 9–10. évfolyam a Nat 2020 szerint: kerettanterv és tankönyv” (kérés: „Keresd meg a NAT 2020 szerinti kilencedik
    osztályos kémia tananyagot … keresd meg az országos tanrendet … Alaposan keress.”). A két letöltött „forrás”: az
    oktatas.hu kerettanterv-**linklistája** (1586 karakter, tantárgynevek letöltési linkkel) és a tankonyvkatalogus.hu
    **katalóguslapja** (1249 karakter: kiadói kód, szerzők, tankönyvjegyzék). A tudástár címe is ezt mondja: a tananyag a
    tantervről és a tankönyvről szólna, nem a kémiáról. Lecke nem jelent meg.
  - „A Föld mint kőzetbolygó”: egyetlen forrás, az ELTE „Korlátozva” hibaoldala (242 karakter) — azóta W1a szűri.
- A gyűjtő modell a felhasználónak látható tartalom-mezőbe a keresésről narrál („Letöltöttem még 2 új oldalt … a források közül
  csak az új 2. köthető kifejezetten a NAT 2020-hoz …”), a futás pedig ilyenkor nem ad tananyagot.
- A sikeres futások (Dinamika, Csillagászat, Oszthatóság) forrásai valódi tananyagszövegek (jegyzet-PDF, tétel, tankönyv-PDF).

Gyökérok: (1) a gyűjtő azt kapja feladatul, hogy „tantervi, tankönyvi vagy NAT/OFI-hoz illő” oldalakat keressen — ez a
tantervre és a katalógusra viszi, nem a téma magyarázatára; (2) a program bármely letöltött, nem hibaoldalt forrásnak számol,
a „legalább 3 forrás” feltételt tanterv-, katalógus- és linklista-lap is teljesíti; (3) a kérés keresési utasításai („keresd
meg a tanrendet”) változatlanul a gyártás utasításaként mennek tovább; (4) a gyűjtő narrációja a felhasználó tartalom-mezőjébe
folyik.

## Követelmények

- R1 Forrásosztályozás (`classifyTeachingSource`): minden letöltött oldal `content` (tanítható szöveg) vagy `meta` (nem
  tananyag) — okkal. `meta`, ha:
  - kevés a folyó szöveg: a legalább 60 karakteres, mondatszerű (≥ 8 szavas) sorok együtt < 600 karakter (navigáció,
    linklista, menü) — kivéve a csak képből / szkennelt PDF-ből álló forrást (W1b: azt a látó út olvassa);
  - tankönyv-/áruház-katalógus: legalább 2 katalógusjel (kiadói kód, tankönyvjegyzék, ISBN, kosárba, műfaj: tankönyv,
    tananyagfejlesztők, „letölthető Word-dokumentumként”) és < 3000 karakter folyó szöveg;
  - tanterv: a kerettanterv / óraszám jelei mellett a tantervi kifejezések („tanulási eredmény”, „fejlesztési cél / feladat”,
    „javasolt óraszám”, „a tanuló …”) sűrűsége ≥ 8 / 1000 szó — ez azt írja le, MIT kell tanítani, nem tanítja.
- R2 Csak `content` forrás számít a gyűjtés feltételébe (MIN_FETCHED_SOURCES) és megy a gyártásba (a Claude- és a GPT-gyűjtő is szűr; a
  Studio-átadás a gyűjtők kimenetét kapja). Ha csak `meta` oldal jött le: célzott újrakérés („a letöltött oldalak tanterv / katalógus / linklista —
  keresd a témakör tényleges tananyagát: magyarázat, definíció, kidolgozott példa, feladat”), a javítási keret után érthető hiba
  („nem találtam tanítható szöveget”), sosem tananyag a tantervről.
- R3 A gyűjtő feladatleírása: a cél a téma TANANYAGA (magyarázat, definíció, kidolgozott példa, feladat — pl. nkp.hu digitális
  tankönyv fejezete, tankönyv- / jegyzet-PDF, oktatási oldal, Wikipédia); a tanterv / NAT csak a témakör azonosítására szolgál,
  forrásként nem; a keresésről nem ír beszámolót.
- R4 A Studio-gyártás utasítása: a felhasználó keresési utasításait (keresd meg, NAT, tanrend, alaposan keress) a program már
  elvégezte — a lecke a TÉMÁT tanítja, a keresésről, a tantervről, a forrásokról és a linkekről nem szól (a forrásjegyzék
  marad a végén).
- R5 A felhasználó tartalom-mezőjébe nem folyik a gyűjtő narrációja: a gyűjtés alatt program-állapot látszik (hány tanítható
  oldal jött le).

## Nem cél

- A tudástár-kinyerés és a szerző promptjának átírása (a tanítható forrásból ma is jó lecke lesz — mért: Dinamika, Csillagászat).
- Fizetős élő próba: a lánc után egy élő internetes gyártás a tulajdonos jóváhagyásával (≈ 1–3 USD) — külön lépés.

## Elfogadás

- RED → GREEN tesztek: a mért két lap (oktatas.hu linklista, tankönyvkatalógus) `meta`; egy valódi tankönyvi fejezet, egy
  jegyzet és egy feladatsor `content`; kerettanterv-szöveg `meta`; csak-kép forrás nem esik ki; csak meta-forrásnál újrakérés,
  majd hiba; a GPT-gyűjtő a meta lapot nem adja át; a gyűjtő prompt nem kér „tantervi / NAT-hoz illő” forrást, és tiltja a
  narrációt; a gyártás utasítása tartalmazza a „ne a keresésről / tantervről” szabályt; a narráció nem kerül `content_delta`-ként
  a felhasználóhoz.
