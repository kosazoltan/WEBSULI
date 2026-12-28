/**
 * Előfizetés F9 (docs/specs/2026-12-27-elofizetes-f9-jogi-oldalak.md) — a jogi oldalak szövege. Az összegek és határidők a program állandóiból jönnek.
 * Ha a program adatkezelése változik (új adat, új szolgáltató, új tárolókulcs), ez a fájl is változik.
 */
import { BILLING_TERMS_VERSION, GRACE_DAYS, PRODUCTS, SELLABLE_PRODUCTS, SELLABLE_PURCHASES, WITHDRAWAL_DAYS } from "./billing";
import { FAMILY_CONSENT_VERSIONS, FAMILY_MAX_CHILDREN } from "./family";
import { OWN_MATERIAL_FILE_DAYS, OWN_MATERIAL_MAX_FILES, OWN_MATERIAL_RETURN_DAYS, PURCHASE_MONTHS } from "./own-materials";

/** A levélnapló, a hibanapló és a megnyitások megőrzése (server/log-retention.ts). */
export const LOG_RETENTION_DAYS = 90;
/** Igaz csak akkor, ha a kiszolgálón a törlés (LOG_RETENTION=on) valóban fut: addig a tájékoztató nem ígéri. */
export const LOG_RETENTION_PROMISED: boolean = false;

/** A cég saját impresszuma (excbestchange.hu) és a cégjegyzék szerint. */
export const PROVIDER = {
  name: "EXCLUSIVE BEST Change Pénzügyi Zártkörűen Működő Részvénytársaság", short: "EXCLUSIVE BEST Change Zrt.",
  seat: "7621 Pécs, Citrom utca 2–6. földszint 26.", registration: "02-10-060505", court: "Pécsi Törvényszék Cégbírósága", tax: "32313332-2-02",
  email: "info@excbestchange.hu", phone: "+36 70 380 0203",
} as const;

export type Row = { title: string; items: readonly (readonly [string, string])[] };
export type Block = string | { list: readonly string[] } | { rows: readonly Row[] } | { link: string; text: string };
export type Section = { title: string; blocks: readonly Block[] };
export type LegalDocument = { path: string; title: string; draft: boolean; intro: string; sections: readonly Section[] };
export const LEGAL_UPDATED = "2026. december 27.";

const huf = (amount: number) => `${amount.toLocaleString("hu-HU").replace(/\s/g, "\u00a0")}\u00a0Ft`;
const names = { alap_ho: "Alap, havi", alap_ev: "Alap, éves", vip_ho: "VIP, havi", vip_ev: "VIP, éves" } as const;
const contact = `${PROVIDER.email}, ${PROVIDER.phone}, levélben: ${PROVIDER.seat}`;

/** A böngészőben tárolt adatok céljai; a `keys` a program kulcsainak eleje (a teszt minden kulcsot ide sorol). */
export const STORAGE_GROUPS = [
  { name: "Belépve maradás", keys: ["websuli.learner", "websuli.duelSeat", "websuli.advent.device"], what: "a gyerek eszközének belépőjele, a tanuló beállított beceneve, a párbaj és az adventi naptár helye", until: "kijelentkezésig vagy a böngészőadatok törléséig" },
  { name: "Haladás és eredmény", keys: ["websuli.achievements", "websuli.lifetime-stats", "websuli.daily", "websuli.vocabSeen", "websuli.gameReview", "websuli.gameBest", "websuli.tornado", "websuli.duelBot", "websuli.levels.", "websuli.lesson.", "websuli-html-lesson", "websuli-html-quiz", "websuli:html-", "websuli:fusion:", "websuli:practice:", "websuli:review:", "websuli-tsunami-en", "websuli-wordladder"], what: "a megkezdett lecke és kvíz, a játékok pontjai, a gyakorolt szavak", until: "a böngészőadatok törléséig" },
  { name: "Beállítások", keys: ["websuli.classroomGrade", "websuli.audio", "websuli.game.hand", "websuli.gameSettings", "websuli.brainrot.hand", "websuli.wordladder", "websuli.duelSetup", "websuli.spaceQuiz", "websuli:home", "websuli:learning-quiet", "websuli-lesson-audio-manifest", "websuli.cameraDeviceId", "websuli.playerEntry", "websuli.welcomeDismissed", "websuli.advent.star-gift-seen", "websuli.versionSkewReload"], what: "az évfolyam, a hang, a szűrők, a kéz szerinti gombhelyzet, a már látott üzenetek", until: "a böngészőadatok törléséig, egy részük a lap bezárásáig" },
  { name: "Az admin felület segédadatai", keys: ["websuli.admin", "websuli.studio", "websuli.lessonRepair.", "websuli:web-research"], what: "csak a szerkesztőknél: a futó gyártás azonosítója", until: "a gyártás végéig vagy a lap bezárásáig" },
] as const;

const impresszum: LegalDocument = {
  path: "/impresszum", title: "Impresszum", draft: false, intro: "A WebSuli (websuli.vip) magyar nyelvű online tanulófelület 1–12. évfolyamos diákoknak.",
  sections: [
    { title: "Ki üzemelteti?", blocks: [{ rows: [{ title: PROVIDER.short, items: [
      ["Teljes név", PROVIDER.name], ["Székhely", PROVIDER.seat], ["Cégjegyzékszám", PROVIDER.registration], ["Nyilvántartó bíróság", PROVIDER.court], ["Adószám", PROVIDER.tax], ["E-mail", PROVIDER.email], ["Telefon", PROVIDER.phone],
    ] }] }] },
    { title: "Hol fut az oldal?", blocks: [{ rows: [
      { title: "A weboldal kiszolgálója", items: [["Név", "Vercel Inc."], ["Cím", "440 N Barranca Ave #4133, Covina, CA 91723, Egyesült Államok"], ["Elérhetőség", "vercel.com"]] },
      { title: "Az alkalmazás kiszolgálója", items: [["Név", "Render Services, Inc."], ["Cím", "525 Brannan Street, Suite 300, San Francisco, CA 94107, Egyesült Államok"], ["A kiszolgáló helye", "Frankfurt, Németország"], ["Elérhetőség", "render.com"]] },
    ] }] },
    { title: "Hibát találtál?", blocks: [
      "Ha egy tananyagban tévedést, hibás feladatot vagy nem odaillő tartalmat látsz, írd meg nekünk az oldal címével együtt. Megnézzük, és kijavítjuk.",
      "A tananyagok egy részét mesterséges intelligencia segítségével készítjük. A tartalmat ember felügyeli, de hiba így is előfordulhat. A WebSuli a tanulást segíti, a tankönyvet és a tanárt nem helyettesíti.",
    ] },
    { title: "Szerzői jog", blocks: ["A tananyagok, a játékok, a képek és a program szerzői jogi védelem alatt állnak. Otthoni tanuláshoz szabadon használhatod őket. Másolni, továbbadni vagy más oldalon közzétenni csak írásos engedéllyel lehet. Ha úgy látod, hogy valamelyik anyag a te jogodat sérti, írj nekünk!"] },
  ],
};

const adatvedelem: LegalDocument = {
  path: "/adatvedelem", title: "Adatkezelési tájékoztató", draft: FAMILY_CONSENT_VERSIONS.privacy === "tervezet",
  intro: `Az adatokat az ${PROVIDER.short} kezeli (${contact}). Ez az oldal azt írja le, mit tudunk rólad, miért, meddig, és mit kérhetsz tőlünk.`,
  sections: [
    { title: "Gyerekeknek röviden", blocks: [{ list: [
      "A leckékhez és a játékokhoz nem kell megadnod a nevedet.", "Ha a szüleid profilt készítenek neked, csak egy becenevet és az évfolyamodat tároljuk.",
      "Megjegyezzük, melyik leckét nyitottad meg, és hogyan sikerült. Ezt a szüleid láthatják.", "Ne írj a válaszaidba nevet, címet, telefonszámot vagy jelszót!", "Ha valamit törölni szeretnél, szólj a szüleidnek!",
    ] }] },
    { title: "Mit kezelünk, miért és meddig?", blocks: [{ rows: [
      { title: "Szülői vagy játékosfiók", items: [["Adat", "e-mail-cím, becenév, választott kép, a belépések ideje; Google-belépésnél a Google-fiók azonosítója"], ["Miért", "hogy be tudj lépni, és elérd a fiókodat"], ["Jogalap", "szerződés teljesítése"], ["Meddig", "a fiók törléséig; a belépőkódok egy nap után törlődnek"]] },
      { title: "Gyerekprofil a családi fiókban", items: [["Adat", `a szülő által adott becenév, évfolyam, megnyitott leckék, eredmények, elrontott kérdések témája (családonként legfeljebb ${FAMILY_MAX_CHILDREN} gyerek)`], ["Miért", "hogy a gyerek onnan folytassa, ahol abbahagyta, és a szülő lássa, miben kell segíteni"], ["Jogalap", "a törvényes képviselő hozzájárulása, amelyet bármikor visszavonhat a profil törlésével"], ["Meddig", "a profil vagy a fiók törléséig; a megnyitott leckék és eredmények naplója legfeljebb 1 évig"]] },
      { title: "Tanulói profil, amelyet az oldal szerkesztője vesz fel", items: [["Adat", "név, évfolyam, a szülő vagy tanuló e-mail-címe, megnyitott leckék, eredmények, érdeklődési körök"], ["Miért", "napi emlékeztető és heti összefoglaló küldése"], ["Jogalap", "a szülő hozzájárulása"], ["Meddig", "amíg a szülő nem kéri a leállítást; ehhez elég egy e-mail nekünk. A megnyitott leckék és eredmények naplója legfeljebb 1 évig"]] },
      { title: "A tanuló válaszai", items: [["Adat", "a feladatokra írt válaszok és a pontszám"], ["Miért", "értékelés; a szabadon megfogalmazott választ szükség esetén mesterséges intelligencia is megnézi, név nélkül"], ["Jogalap", "szerződés teljesítése, belépés nélkül jogos érdek (a leckék működtetése)"], ["Meddig", "a félbehagyott eredmény 7 napig; a feladatok nehézségének méréséhez csak név nélküli, kódolt adat marad"]] },
      { title: "Előfizetés és fizetés", items: [["Adat", "számlázási név és cím, csomag, összeg, a fizetés ideje, a nyilatkozataid ideje és változata, elállás esetén a nyilatkozat"], ["Miért", "a szerződés teljesítése és a számla kiállítása; a bankkártya adatait nem mi, hanem a Stripe kezeli, mi nem látjuk"], ["Jogalap", "szerződés teljesítése, a számlánál jogi kötelezettség"], ["Meddig", "a számlát és az alapjául szolgáló adatokat 8 évig meg kell őriznünk (a számvitelről szóló 2000. évi C. törvény 169. §), a többit az igények elévüléséig, 5 évig"]] },
      { title: "Saját tananyag kérése (VIP)", items: [["Adat", "a feltöltött lapok, évfolyam, tantárgy, téma, megjegyzés"], ["Miért", "hogy leckét készítsünk belőle a családnak; ezt mesterséges intelligenciával végezzük, és ember is megnézi"], ["Jogalap", "szerződés teljesítése"], ["Meddig", `a feltöltött lapok a kérés lezárása után ${OWN_MATERIAL_FILE_DAYS} nappal törlődnek, a kész lecke a fiókkal együtt. A képekből a helyadatokat feltöltéskor eltávolítjuk`]] },
      { title: "E-mailes és böngészős értesítés", items: [["Adat", "e-mail-cím és a választott évfolyamok, illetve a böngésző értesítési címe"], ["Miért", "értesítés új tananyagról"], ["Jogalap", "hozzájárulás"], ["Meddig", `a leiratkozásig: minden értesítő levél alján van leiratkozó link, a böngészős értesítést a böngészőben kapcsolhatod ki. A leiratkozott címet csak azért őrizzük meg, hogy ne írjunk rá újra; kérésre töröljük${LOG_RETENTION_PROMISED ? `. A kiküldött levelek naplója ${LOG_RETENTION_DAYS} napig marad meg` : ""}`]] },
      { title: "Hozzászólás", items: [["Adat", "a megadott név, e-mail-cím és a szöveg; az e-mail-cím nem nyilvános"], ["Miért", "a jóváhagyott hozzászólás megjelenítése"], ["Jogalap", "hozzájárulás"], ["Meddig", "a törlés kéréséig"]] },
      { title: "Biztonság és hibakeresés", items: [["Adat", "IP-cím, a böngésző típusa, a kérés ideje, hibaüzenetek; letiltott fióknál az e-mail-cím visszafejthetetlen lenyomata"], ["Miért", "a támadások és visszaélések kivédése, a hibák javítása, a leckék megnyitásának számlálása"], ["Jogalap", "jogos érdek: az oldal biztonságos működése"], ["Meddig", `a kiszolgálók naplói a szolgáltató által beállított rövid ideig; ${LOG_RETENTION_PROMISED ? `a saját hibanaplónk és a megnyitások listája ${LOG_RETENTION_DAYS} napig; ` : ""}a letiltás lenyomata legfeljebb 12 hónapig`]] },
    ] }] },
    { title: "Kik látják az adatokat?", blocks: [
      "Csak azok a munkatársaink, akiknek a munkájához kell, és az alábbi szolgáltatók, a feladatukhoz szükséges mértékben. Az adatokat nem adjuk el, és nem használjuk hirdetéshez.",
      { rows: [
        { title: "Render Services, Inc.", items: [["Feladat", "az alkalmazás futtatása, Frankfurtban"]] },
        { title: "Vercel Inc.", items: [["Feladat", "a weboldal kiszolgálása"]] },
        { title: "Databricks, Inc. (Neon)", items: [["Feladat", "adatbázis"]] },
        { title: "Plus Five Five, Inc. (Resend)", items: [["Feladat", "a levelek kiküldése"]] },
        { title: "Stripe Payments Europe, Ltd.", items: [["Feladat", "bankkártyás fizetés; a fizetési adatokért a Stripe saját szabályai szerint is felel"]] },
        { title: "KBOSS.hu Kft. (Számlázz.hu)", items: [["Feladat", "a számlák kiállítása és elküldése; ehhez a számlázási nevet, címet és az e-mail-címet kapja meg"]] },
        { title: "Anthropic és OpenAI, tartalékként OpenRouter", items: [["Feladat", "a feltöltött lapok feldolgozása és a szabadon írt válaszok értékelése, név és e-mail-cím nélkül"]] },
        { title: "Google", items: [["Feladat", "csak ha Google-fiókkal lépsz be; böngészős értesítésnél pedig az értesítést a böngésződ gyártója (Google, Apple, Mozilla vagy Microsoft) továbbítja"]] },
      ] },
      "Hangos válasznál a beszédet a böngésződ alakítja szöveggé. Ezt a böngésző gyártója (például a Google vagy az Apple) a saját szabályai szerint végzi, a hangfelvételt mi nem kapjuk meg.",
      "A felsorolt cégek egy része az Egyesült Államokban működik. Az adatok oda az Európai Bizottság megfelelőségi határozata (EU–USA adatvédelmi keret) vagy az általa jóváhagyott általános szerződési feltételek alapján kerülhetnek.",
      "A könyvelőnk a számlákat, hatóság vagy bíróság a jogszabályban előírt adatokat kaphatja meg.",
    ] },
    { title: "Mesterséges intelligencia", blocks: ["A tananyagok készítésében és a szabadon írt válaszok értékelésében mesterséges intelligencia is segít. Az értékelés csak a gyakorlást szolgálja, nem iskolai jegy, és semmilyen jogi vagy hasonlóan jelentős következménye nincs. Ha szerinted téves, írj nekünk, és ember nézi meg."] },
    { title: "Milyen jogaid vannak?", blocks: [
      { list: ["Megkérdezheted, milyen adatot kezelünk rólad vagy a gyerekedről, és másolatot kérhetsz róla.", "Kérheted a téves adat javítását, az adat törlését vagy a kezelés korlátozását.", "Az adataidat géppel olvasható fájlban is megkaphatod.", "Tiltakozhatsz a jogos érdeken alapuló kezelés ellen.", "A hozzájárulásodat bármikor visszavonhatod. A visszavonás előtti kezelés ettől még jogszerű marad."] },
      "A legtöbbet egyedül is megteheted: a gyerekprofilt a Családom oldalon törölheted, a Fiókom oldalon letöltheted az adataidat, és a fiókot is törölheted. Minden másban írj nekünk! Egy hónapon belül, ingyen válaszolunk. Ha nem vagyunk biztosak benne, hogy te írsz, kérhetünk ellenőrzést.",
      "16 év alatti gyerek nevében a szülő vagy más törvényes képviselő járhat el.",
    ] },
    { title: "Hová fordulhatsz panasszal?", blocks: [
      `Először kérjük, írj nekünk: ${PROVIDER.email}.`,
      { rows: [{ title: "Nemzeti Adatvédelmi és Információszabadság Hatóság", items: [["Cím", "1055 Budapest, Falk Miksa utca 9–11."], ["Levélcím", "1363 Budapest, Pf. 9."], ["Telefon", "+36 1 391 1400"], ["Honlap", "naih.hu"]] }] },
      "Bírósághoz is fordulhatsz. A pert a lakóhelyed szerinti törvényszéken is megindíthatod.",
    ] },
    { title: "Hogyan védjük az adatokat?", blocks: ["Az oldal minden adatot titkosított kapcsolaton küld. Jelszót nem tárolunk, a belépőkódok csak lenyomatként vannak meg. Ha olyan adatvédelmi incidens történik, amely rád nézve magas kockázattal jár, késedelem nélkül értesítünk."] },
    { title: "Ha változik ez a tájékoztató", blocks: ["A lényeges változásról előre szólunk e-mailben vagy a belépés után. Ha a változáshoz új hozzájárulás kell, azt külön kérjük."] },
  ],
};

const sutik: LegalDocument = {
  path: "/sutik", title: "Sütik és helyi tárolás", draft: false, intro: "A WebSuli nem használ hirdetési, követő vagy látogatottságmérő sütit. Ezért nem látsz hozzájárulást kérő ablakot sem.",
  sections: [
    { title: "Süti", blocks: [{ rows: [{ title: "connect.sid", items: [["Mire kell", "a belépéshez és az űrlapok védelméhez"], ["Meddig él", "24 óráig"], ["Ki olvassa", "csak a WebSuli kiszolgálója"]] }] }, "Fizetéskor a Stripe oldalára lépsz át. Ott a Stripe a saját sütijeit használja, a saját tájékoztatója szerint."] },
    { title: "A böngésződben tárolt adatok", blocks: ["Ezek a te eszközödön maradnak, és az oldal működéséhez kellenek.", { rows: STORAGE_GROUPS.map((g) => ({ title: g.name, items: [["Mi van benne", g.what], ["Meddig", g.until]] as const })) }] },
    { title: "Hogyan törölheted?", blocks: ["A böngésző beállításaiban a websuli.vip oldal adatainak törlésével. Ilyenkor kijelentkezel, és az eszközön tárolt haladás elvész. A családi fiókban mentett eredmények megmaradnak."] },
  ],
};

const aszf: LegalDocument = {
  path: "/aszf", title: "Általános szerződési feltételek", draft: BILLING_TERMS_VERSION === "tervezet",
  intro: `Ezek a feltételek a WebSuli használatára és az előfizetésre vonatkoznak. A szolgáltató az ${PROVIDER.short} (${PROVIDER.seat}, cégjegyzékszám: ${PROVIDER.registration}, adószám: ${PROVIDER.tax}, ${contact}).`,
  sections: [
    { title: "1. Mit adunk?", blocks: [
      "A WebSuli online tananyagokat, gyakorlófeladatokat és tanulójátékokat kínál 1–12. évfolyamosoknak. Egy részük ingyenes, a többi előfizetéssel nyílik meg. A szolgáltatás nem iskolai oktatás, bizonyítványt nem ad, és meghatározott tanulmányi eredményt nem ígér.",
      "A tananyagokat folyamatosan bővítjük és javítjuk. Egy-egy anyag megújulhat vagy kikerülhet, de a csomag lényege az előfizetés alatt nem csökken.",
    ] },
    { title: "2. Csomagok és árak", blocks: [
      { rows: [...SELLABLE_PRODUCTS.map((code) => ({ title: names[code], items: [["Ár", `${huf(PRODUCTS[code].huf)} ${PRODUCTS[code].months === 12 ? "évente" : "havonta"}`], ["Mit kapsz", PRODUCTS[code].tier === "vip" ? "minden kész tananyag, és havonta egy saját tananyag" : "minden kész tananyag"]] as const })),
        ...SELLABLE_PURCHASES.map((code) => ({ title: `${PRODUCTS[code].materials} további saját tananyag`, items: [["Ár", `${huf(PRODUCTS[code].huf)}, egyszeri fizetés`], ["Mit kapsz", "a VIP csomag havi egy saját tananyagán felül"]] as const }))] },
      `Az ár forintban értendő, és a teljes fizetendő összeg. Más költség nincs, az internetkapcsolatodat a saját szolgáltatód számlázza. Egy előfizetés egy családnak szól, legfeljebb ${FAMILY_MAX_CHILDREN} gyerekprofillal.`,
    ] },
    { title: "3. Ki fizethet elő?", blocks: ["Nagykorú, cselekvőképes ember, aki a gyerek szülője vagy más törvényes képviselője. A gyerek a szülő által készített profillal használja az oldalt."] },
    { title: "4. Hogyan jön létre a szerződés?", blocks: [
      { list: ["Belépsz e-mail-címmel vagy Google-fiókkal, és megnyitod a családi fiókot.", "Kiválasztod a csomagot, és megadod a számlázási adatokat. Ezeket a megrendelés gombig bármikor kijavíthatod.", "Bejelölöd a nyilatkozatokat, és megnyomod a „Fizetési kötelezettséggel járó megrendelés” gombot.", "A Stripe biztonságos oldalán fizetsz. Amíg nem fizettél, a böngésző vissza gombjával kiléphetsz.", "A sikeres fizetéssel a szerződés létrejön, és e-mailben visszaigazoljuk. Ha a visszaigazolás 48 órán belül nem érkezik meg, a megrendelés nem köt."] },
      "A szerződés magyar nyelvű, elektronikus úton jön létre. Nem minősül írásba foglaltnak, de a megrendelés adatait és az elfogadott feltételek változatát megőrizzük, kérésre elküldjük. Magatartási kódexhez nem csatlakoztunk.",
    ] },
    { title: "5. Fizetés, megújulás, számla", blocks: [
      "Bankkártyával, Apple Pay-jel vagy Google Pay-jel fizethetsz a Stripe rendszerében. Az előfizetés a kiválasztott időszak (egy hónap vagy egy év) végén automatikusan megújul, és a csomag árát a megadott kártyára terheljük, amíg le nem mondod. Az éves megújulás előtt e-mailben szólunk.",
      `Ha a terhelés nem sikerül, értesítünk. A tananyagok még ${GRACE_DAYS} napig elérhetők maradnak, addig rendezheted a fizetést. Utána az előfizetés megszűnik.`,
      "A számlát e-mailben, elektronikusan küldjük. Az árváltozás a már futó előfizetésedre nem vonatkozik, csak akkor, ha előre szóltunk, és te elfogadtad.",
    ] },
    { title: "6. Lemondás", blocks: ["A Családom oldalon bármikor, indoklás nélkül lemondhatod az előfizetést. Több terhelés nem lesz, a tananyagok a kifizetett időszak végéig elérhetők. Addig a lemondást vissza is vonhatod. Legrövidebb kötelező időtartam nincs."] },
    { title: "7. Elállás", blocks: [`A szerződéskötéstől számított ${WITHDRAWAL_DAYS} napon belül indoklás nélkül elállhatsz, és a teljes befizetett összeget visszakapod. Ez akkor is így van, ha közben már használtad az oldalt.`, "A külön megvásárolt saját tananyagtól addig állhatsz el, amíg egyet sem kértél belőle. A még sorra váró kérésedet előbb visszavonhatod.", { link: "/elallas", text: "Elállási tájékoztató és nyilatkozatminta" }] },
    { title: "8. Saját tananyag a VIP csomagban", blocks: [{ list: [
      `Minden kifizetett hónapban egy saját tananyagot kérhetsz. Az éves csomagnál is havonta egy jár. Ha nem használod fel, a következő hónap végéig él.`,
      `VIP csomag mellett továbbiakat vásárolhatsz egyszeri fizetéssel. Ezek nem újulnak meg, és a fizetéstől ${PURCHASE_MONTHS} hónapig használhatók fel, akkor is, ha a VIP csomag közben megszűnik.`,
      `Egy kéréshez 1–${OWN_MATERIAL_MAX_FILES} lapot tölthetsz fel képként vagy PDF-ben. Csak olyan anyagot tölts fel, amelyet a gyereked a tanulásához jogszerűen használ, és amelyen nincs más ember személyes adata.`,
      "A kész leckét csak a te családod látja. Nem tesszük közzé, és másnak nem adjuk oda. Nem adhatod tovább, és nem teheted közzé.",
      `Ha a lapokból nem tudunk leckét készíteni (például olvashatatlanok), megírjuk az okát. Ilyenkor a kérésed visszajár, és még legalább ${OWN_MATERIAL_RETURN_DAYS} napig felhasználhatod.`,
      "A kérés a készítés megkezdéséig visszavonható. A kész lecke az előfizetés megszűnése után is a tiétek marad, amíg a fiókod él.",
    ] }] },
    { title: "9. Mire figyelj a használat során?", blocks: [{ list: ["A tananyagokat a család saját tanulására használhatod. Másolni, letölteni és továbbadni, más oldalon megjeleníteni vagy üzletszerűen felhasználni tilos.", "A belépésedet és a gyerek belépőkódját ne add oda családon kívülinek!", "Tilos az oldal működését zavarni, a védelmét megkerülni vagy más adatait megszerezni."] }, "Súlyos vagy ismételt szabályszegésnél a hozzáférést felfüggeszthetjük. Erről az ok megjelölésével értesítünk, és panaszt tehetsz."] },
    { title: "10. Technikai feltételek", blocks: ["Internetkapcsolat és egy naprakész böngésző kell hozzá (Chrome, Safari, Edge vagy Firefox), telefonon, táblagépen vagy számítógépen. A hangos feladatokhoz mikrofon és a böngésző beszédfelismerése szükséges. A program magától frissül, ez az előfizetés alatt ingyenes."] },
    { title: "11. Ha valami nem működik jól", blocks: [
      "Hibás teljesítésnél a digitális szolgáltatásokra vonatkozó szabályok szerint (373/2021. (VI. 30.) Korm. rendelet) kérheted a hiba ingyenes kijavítását. Ha ezt nem végezzük el ésszerű időn belül, arányos árleszállítást kérhetsz, vagy megszüntetheted a szerződést, és a megfelelő összeget visszakapod. Az előfizetés teljes ideje alatt felelünk azért, hogy a szolgáltatás megfeleljen a szerződésnek. Külön jótállást nem vállalunk.",
      "Nem felelünk azért a kárért, amelyet rajtunk kívül álló ok, például a te internetkapcsolatod hibája okozott. A szándékosan okozott, valamint az életben, testi épségben és egészségben okozott kárért fennálló felelősségünket semmi nem korlátozza.",
    ] },
    { title: "12. Panasz és jogvita", blocks: [
      `A panaszodat az ${PROVIDER.email} címen, telefonon (${PROVIDER.phone}) vagy levélben fogadjuk. Az írásbeli panaszra 30 napon belül írásban válaszolunk.`,
      "Ha nem sikerül megegyeznünk, ingyenesen a lakóhelyed szerinti békéltető testülethez fordulhatsz. A székhelyünk szerinti testület:",
      { rows: [
        { title: "Baranya Vármegyei Békéltető Testület", items: [["Cím", "7625 Pécs, Majorossy Imre utca 36."], ["Telefon", "+36 72 507 154"], ["Honlap", "baranyabekeltetes.hu"]] },
        { title: "Fogyasztóvédelmi hatóság", items: [["Hol", "a lakóhelyed szerinti vármegyei kormányhivatal; a székhelyünk szerint a Baranya Vármegyei Kormányhivatal, 7630 Pécs, Hengermalom utca 2."], ["Honlap", "kormanyhivatalok.hu"]] },
      ] },
      "A békéltető testületi eljárásban együttműködünk. Általános alávetési nyilatkozatot nem tettünk. Bírósághoz is fordulhatsz.",
    ] },
    { title: "13. Akadálymentesség", blocks: ["Arra törekszünk, hogy az oldal billentyűzettel és képernyőolvasóval is használható legyen, a szöveg nagyítható, a gombok pedig telefonon is könnyen megnyomhatók legyenek. Ismert korlát: az ügyességi játékokhoz gyors mozgás kell. Ha valamit nem tudsz használni, írj nekünk, és segítünk."] },
    { title: "14. A feltételek módosítása", blocks: ["A feltételeket csak alapos okból módosítjuk, például ha a jogszabály vagy a szolgáltatás változik. A módosításról legalább 15 nappal előtte e-mailben szólunk. Ha nem fogadod el, a hatálybalépésig lemondhatod az előfizetést."] },
    { title: "15. Irányadó jog", blocks: ["A szerződésre a magyar jog vonatkozik, különösen a Polgári Törvénykönyv, a 45/2014. (II. 26.) és a 373/2021. (VI. 30.) Korm. rendelet, valamint az elektronikus kereskedelemről szóló 2001. évi CVIII. törvény."] },
  ],
};

const elallas: LegalDocument = {
  path: "/elallas", title: "Elállási tájékoztató", draft: BILLING_TERMS_VERSION === "tervezet", intro: `${WITHDRAWAL_DAYS} napon belül indoklás nélkül elállhatsz az előfizetéstől, és a teljes befizetett összeget visszakapod.`,
  sections: [
    { title: "Meddig állhatsz el?", blocks: [`A szerződéskötés napját követő ${WITHDRAWAL_DAYS}. nap végéig. Ha az nem munkanap, a következő munkanap végéig. Elég, ha a nyilatkozatodat eddig elküldöd. A pontos határnapot a Családom oldalon látod.`] },
    { title: "Hogyan állhatsz el?", blocks: [{ list: ["Online: a Családom oldalon nyomd meg az „Elállás a szerződéstől” gombot, majd az „Elállás megerősítése” gombot. Azonnal e-mailt küldünk arról, hogy megkaptuk.", `E-mailben: ${PROVIDER.email}.`, `Levélben: ${PROVIDER.short}, ${PROVIDER.seat}`] }, "E-mailben és levélben a lenti mintát is használhatod, de más egyértelmű nyilatkozat is jó.", { link: "/csalad", text: "Megnyitom a Családom oldalt" }] },
    { title: "Mi történik utána?", blocks: [{ list: [`A teljes befizetett összeget legkésőbb a nyilatkozatod beérkezésétől számított ${WITHDRAWAL_DAYS} napon belül visszautaljuk ugyanoda, ahonnan fizettél. Ezért semmilyen díjat nem számolunk fel.`, "Az előfizetés megszűnik, a fizetős tananyagok bezárulnak. A még fel nem használt saját tananyag kérésed is megszűnik.", "Akkor sem vonunk le semmit, ha az előfizetés a kérésedre azonnal elindult, és már használtad."] }] },
    { title: "Ha saját tananyagot vettél", blocks: [`A külön megvásárolt saját tananyagtól is ${WITHDRAWAL_DAYS} napon belül állhatsz el, és a teljes árát visszakapod, amíg egyetlen tananyagot sem kértél belőle. Ezt a Családom oldalon, a „Saját tananyagok” résznél teheted meg. Az előfizetésedet nem érinti. Ha a vásárlás egy részét már felhasználtad, írj nekünk: ${PROVIDER.email}.`] },
    { title: "Elállás vagy lemondás?", blocks: ["Az elállás megszünteti a szerződést, és a pénz visszajár. A lemondás a megújulást állítja le: a kifizetett időszak végéig mindent használhatsz, pénz nem jár vissza. Lemondani bármikor lehet."] },
    { title: "Nyilatkozatminta", blocks: [
      "Csak akkor töltsd ki és küldd vissza, ha el szeretnél állni a szerződéstől.",
      { list: [`Címzett: ${PROVIDER.short}, ${PROVIDER.seat}, ${PROVIDER.email}`, "Alulírott kijelentem, hogy gyakorlom elállási jogomat az alábbi szolgáltatás nyújtására irányuló szerződés tekintetében: WebSuli előfizetés", "Szerződéskötés időpontja:", "A fogyasztó neve:", "A fogyasztó címe:", "A fogyasztó aláírása (csak papíron tett nyilatkozat esetén):", "Kelt:"] },
    ] },
  ],
};

export const LEGAL_DOCUMENTS: readonly LegalDocument[] = [impresszum, adatvedelem, sutik, aszf, elallas];
