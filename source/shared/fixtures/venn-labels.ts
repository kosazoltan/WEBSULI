/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): the worst published set (Venn) figures and bar
 * charts of the live audit (2026-12-07), verbatim, plus one synthetic case for wrapped text region values. Shared by the unit test
 * (tests/venn-labels.test.ts) and the probe page `?venn-long=1` (tests/venn-labels.spec.ts).
 */
export type VennFixture = { id: string; heading: string; params: { sets: string[]; regions?: Record<string, number | string>; universe?: string }; caption: string };

export const VENN_LONG_FIXTURES: VennFixture[] = [
  {
    // 7c7305f7, 8. évf. — a két halmaznév egymásba és a keretből kicsúszott; az alaphalmaz a „0”-ra futott.
    id: "uk-sziget-allam",
    heading: "Nagy-Britannia és az Egyesült Királyság",
    params: { sets: ["Nagy-Britannia (sziget)", "Egyesült Királyság (állam)"], regions: { A: 0, B: 1, AB: 3, none: 0 }, universe: "Az Egyesült Királyság 4 országrésze" },
    caption: "Anglia, Skócia és Wales a sziget része és az államé is; Észak-Írország csak az államé.",
  },
  {
    // 1b1dc2a1, 9. évf. — 30 karakteres halmaznév és 52 karakteres alaphalmaz (a régi séma miatt ki sem rajzolódott).
    id: "membran",
    heading: "Membránnal határolt sejtalkotók",
    params: { sets: ["mindig membránnal határolt", "nem mindig membránnal határolt"], regions: { A: 2, B: 3, AB: 0, none: 0 }, universe: "sejtfal, riboszóma, mitokondrium, zárvány, lizoszóma" },
    caption: "A sejtalkotók két csoportja.",
  },
  {
    // 4c411d39, 5. évf. — 38 és 44 karakteres halmaznév (a régi séma miatt ki sem rajzolódott).
    id: "fetis-totem",
    heading: "A mágikus világkép",
    params: { sets: ["fetisizmus: a tárgyak különleges ereje", "totemizmus: állat vagy növény mint védelmező"], universe: "mágikus világkép" },
    caption: "A fetisizmus és a totemizmus a mágikus világkép két formája.",
  },
  {
    // 689d4559, 9. évf. — három halmaz, minden tartományban szám.
    id: "harom-noveny",
    heading: "A növényvilág főbb csoportjai",
    params: { sets: ["háztetőmoha", "édesgyökerű páfrány", "óriás barnamoszat"], regions: { A: 1, B: 2, C: 1, AB: 1, AC: 1, BC: 0, ABC: 4, none: 2 } },
    caption: "Három növény közös és eltérő tulajdonságai.",
  },
  {
    // c7d8bb3a, 8. évf. — három angol halmaznév, alaphalmaz.
    id: "harom-terv",
    heading: "Green war: the five plans",
    params: { sets: ["Direct Action", "Systemic Change", "Political Change"], regions: { A: 3, B: 1, C: 1, AB: 0, AC: 0, BC: 0, ABC: 0, none: 0 }, universe: "az öt terv" },
    caption: "Az öt terv besorolása.",
  },
  {
    // Szintetikus: szöveges tartományértékek (a szerződés 20 karakterig engedi) — a régi rajzoló egy sorba írta őket.
    id: "szoveges-tartomany",
    heading: "Kék kabát, kék sapka",
    params: { sets: ["kék kabát", "kék sapka"], regions: { A: "legfeljebb 7 gyerek", AB: "legalább 15 gyerek", B: "legfeljebb 8 gyerek", none: "senki" }, universe: "30 fős osztály" },
    caption: "Kék kabát és kék sapka: a közös rész legalább 15.",
  },
];

export type BarFixture = { id: string; heading: string; params: { bars: { label: string; value: number }[]; unit?: string; average?: boolean }; caption: string };

export const BAR_LONG_FIXTURES: BarFixture[] = [
  {
    // 5005201d, 9. évf. — nyolc bolygó: a nevek egymásba és a keretből kicsúsztak.
    id: "bolygok",
    heading: "A bolygók családja",
    params: { bars: [{ label: "Merkúr", value: 0.39 }, { label: "Vénusz", value: 0.72 }, { label: "Föld", value: 1 }, { label: "Mars", value: 1.52 }, { label: "Jupiter", value: 5.19 }, { label: "Szaturnusz", value: 9.54 }, { label: "Uránusz", value: 19.23 }, { label: "Neptunusz", value: 30.06 }], unit: "CsE" },
    caption: "A nagybolygók közepes naptávolsága CsE-ben.",
  },
  {
    // 4c411d39, 5. évf. — hosszú tudományos nevek öt oszlopon.
    id: "emberelodok",
    heading: "Az emberré válás összefoglalása",
    params: { bars: [{ label: "Ramapithecus", value: 350 }, { label: "Australopithecus", value: 500 }, { label: "Homo erectus", value: 900 }, { label: "Neander-völgyi", value: 1350 }, { label: "Crô-Magnoni", value: 1500 }], unit: "cm³" },
    caption: "Az agytérfogat növekedése.",
  },
  {
    // 3723b837, 8. évf. — négy oszlop, egy 28 karakteres felirat (kilógott a keretből).
    id: "alpok",
    heading: "Magasság és felosztás",
    params: { bars: [{ label: "Mont Blanc", value: 4807 }, { label: "Matterhorn", value: 4478 }, { label: "Großglockner", value: 3798 }, { label: "Alpok átlaga (1500 m felett)", value: 1500 }], unit: "m" },
    caption: "Az Alpok legmagasabb csúcsai és az átlag.",
  },
  {
    // 7309f705, 3. évf. — tíz oszlop, szorzás-feliratok.
    id: "negyzetszamok",
    heading: "A szorzótábla és a négyzetszámok",
    params: { bars: [{ label: "1 × 1", value: 1 }, { label: "2 × 2", value: 4 }, { label: "3 × 3", value: 9 }, { label: "4 × 4", value: 16 }, { label: "5 × 5", value: 25 }, { label: "6 × 6", value: 36 }, { label: "7 × 7", value: 49 }, { label: "8 × 8", value: 64 }, { label: "9 × 9", value: 81 }, { label: "10 × 10", value: 100 }] },
    caption: "A négyzetszámok növekedése.",
  },
  {
    // 13a52300, 8. évf. — 15 karakteres mértékegység: a régi séma miatt ki sem rajzolódott.
    id: "testtomeg",
    heading: "Tápanyag vagy salakanyag?",
    params: { bars: [{ label: "víz", value: 60 }, { label: "többi anyag", value: 40 }], unit: "% (testtömeg)" },
    caption: "A test tömegének kb. 60%-a víz.",
  },
];
