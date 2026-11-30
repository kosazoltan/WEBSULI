import type { CodeClip, CodeClipDraft } from "../clip-scene";

/**
 * KISFILM-KODBOL: valódi leckefejezetekből (élő DB, a jóváhagyott demók témái és forgatókönyvei) írt kódos kisfilm-fixture-ök — a
 * séma-, a lejátszó- és a Playwright-füsttesztekhez. Hang nélkül (a lejátszó a felolvasás-tartalékot használja), a hossz megadva.
 */
export const FIXTURE_SOURCE_PLAY = `Írásbeli összeadás. A vonatjegy 3845 Ft, a hajójegy 2850 Ft. Mennyi együtt?
Az összeadandók a számok, amelyeket összeadunk; az eredmény az összeg.
A számokat helyi érték szerint írjuk egymás alá: egyes alá egyes, tízes alá tízes. Jobbról, az egyeseknél kezdünk.
Az egyeseknél 5 + 0 = 5. A tízeseknél 4 + 5 = 9. A százasoknál 8 + 8 = 16: a 6-ot leírjuk, az 1 a maradék, mert 10 százas 1 ezres.
Az ezreseknél 3 + 2 + 1 = 6. Az eredmény 6695 Ft.
Gyakori hiba: elfelejtjük hozzáadni a maradékot.`;

export const FIXTURE_DRAFT_PLAY: CodeClipDraft = {
  title: "Írásbeli összeadás lépésről lépésre",
  steps: [
    { role: "hook", say: "A vonatjegy 3845 forint, a hajójegy 2850 forint. Mennyi a kettő együtt?", visual: { kind: "title", text: "Írásbeli összeadás", kicker: "3845 Ft + 2850 Ft = ?" } },
    { role: "terms", say: "Az összeadandók a számok, amelyeket összeadunk. Az eredmény neve összeg.", visual: { kind: "compare", left: "összeadandók", right: "összeg", verdict: "3845 + 2850 = összeg" } },
    { role: "rule", say: "Helyi érték szerint írjuk egymás alá: egyes alá egyes, tízes alá tízes. Jobbról kezdünk.", visual: { kind: "statement", text: "Egyes alá egyes, tízes alá tízes. Jobbról kezdünk!", highlight: "helyi érték" } },
    { role: "why", say: "Miért? Mert csak egyforma helyi értékeket adhatunk össze: egyest az egyessel.", visual: { kind: "groups", groups: [{ count: 5, label: "egyes" }, { count: 4, label: "tízes" }] } },
    { role: "example", say: "Az egyeseknél 5 meg 0, az 5. A tízeseknél 4 meg 5, az 9.", visual: { kind: "equation", lines: ["5 + 0 = 5", "4 + 5 = 9"] } },
    { role: "example", say: "A százasoknál 8 meg 8, az 16. A 6-ot leírjuk, az 1 a maradék, mert 10 százas 1 ezres.", visual: { kind: "equation", lines: ["8 + 8 = 16", "6 marad lent, 1 megy tovább"] } },
    { role: "mistake", say: "Gyakori hiba, hogy elfelejtjük a maradékot. Az ezreseknél 3 meg 2 meg 1, az 6.", visual: { kind: "mistake", wrong: "3 + 2 = 5", right: "3 + 2 + 1 = 6", why: "A maradékot is hozzáadjuk." } },
    { role: "recap", say: "Az összeg 6695 forint. Egymás alá írunk, jobbról kezdünk, és a maradékot továbbvisszük.", visual: { kind: "recap", bullets: ["Egymás alá, helyi érték szerint", "Jobbról, az egyeseknél kezdünk", "A maradékot továbbvisszük: 6695 Ft"] } },
  ],
};

export const FIXTURE_SOURCE_STUDIO = `Törtek bővítése és egyszerűsítése. 3/4, 9/12, 18/24: ugyanaz a szám?
A nevező megmutatja, hány egyenlő részre osztjuk az egészet, a számláló, hány részt veszünk belőle.
Bővítés: a számlálót és a nevezőt ugyanazzal a számmal szorozzuk. 3/4 bővítve 3-mal: 9/12. Az érték nem változik.
Minden negyedet 3 darabra vágunk: 3-szor annyi darab, de harmad akkorák. A színezett terület és a számegyenes pontja ugyanaz.
Példa: 2/5 = ?/35. 35 : 5 = 7, tehát 7-tel bővítünk: 2/5 = 14/35.
Egyszerűsítés: mindkettőt ugyanazzal a számmal osztjuk. 18/24, 6-tal osztva: 3/4. A 3-nak és a 4-nek nincs 1-nél nagyobb közös osztója: ez a legegyszerűbb alak.
Gyakori hiba: csak a nevezőt szorozzuk. A 3/12 csak harmada a 3/4-nek.`;

/** A jóváhagyott v3 (5–8.) forgatókönyve, 10 sor. */
export const FIXTURE_DRAFT_STUDIO: CodeClipDraft = {
  title: "Törtek bővítése és egyszerűsítése",
  steps: [
    { role: "hook", say: "3/4, 9/12, 18/24. Három különböző tört, vagy ugyanaz a szám?", visual: { kind: "title", text: "Bővítés és egyszerűsítés", kicker: "3/4 · 9/12 · 18/24" } },
    { role: "terms", say: "A nevező: hány egyenlő részre osztjuk az egészet. A számláló: hány részt veszünk belőle.", visual: { kind: "fraction", num: 3, den: 4, label: "számláló / nevező" } },
    { role: "rule", say: "Bővítéskor a számlálót és a nevezőt ugyanazzal a számmal szorozzuk: 3/4 hárommal bővítve 9/12.", visual: { kind: "formula", parts: [{ t: "3/4", note: "kiinduló tört" }, { t: "· 3", note: "számláló és nevező is" }, { t: "9/12", note: "bővített tört" }] } },
    { role: "why", say: "Miért ugyanannyi? Minden negyedet 3 darabra vágunk: 3-szor annyi darab lesz, de harmad akkorák.", visual: { kind: "groups", groups: [{ count: 4, label: "negyed" }, { count: 12, label: "tizenketted" }] } },
    { role: "proof", say: "A színezett terület ugyanaz, és a számegyenesen is ugyanaz a pont.", visual: { kind: "numberLine", from: 0, to: 1, marks: [{ value: 0.75, label: "3/4 = 9/12" }] } },
    { role: "example", say: "2/5 hány harmincötöd? 35 osztva 5-tel 7, tehát 7-tel bővítünk: 14 harmincötöd.", visual: { kind: "equation", lines: ["2/5 = ?/35", "35 : 5 = 7", "2 · 7 = 14"], result: "14/35" } },
    { role: "simplify", say: "Egyszerűsítéskor mindkettőt ugyanazzal a számmal osztjuk: 18/24, 6-tal osztva, 3/4.", visual: { kind: "equation", lines: ["18/24", "18 : 6 = 3", "24 : 6 = 4"], result: "3/4" } },
    { role: "simplify", say: "A 3-nak és a 4-nek nincs 1-nél nagyobb közös osztója: ez a legegyszerűbb alak.", visual: { kind: "statement", text: "3 és 4 közös osztója csak az 1: legegyszerűbb alak.", highlight: "legegyszerűbb alak" } },
    { role: "mistake", say: "Gyakori hiba, ha csak a nevezőt szorozzuk: 3/12 már csak harmada a háromnegyednek.", visual: { kind: "mistake", wrong: "3/4 → 3/12", right: "3/4 → 9/12", why: "A számlálót is szorozzuk." } },
    { role: "recap", say: "Tehát szorzunk vagy osztunk, de mindig a számlálót és a nevezőt is, ugyanazzal a számmal.", visual: { kind: "recap", bullets: ["Bővítés: szorzás", "Egyszerűsítés: osztás", "Számláló és nevező együtt"] } },
  ],
};

export const FIXTURE_SOURCE_CINEMA = `Wegener és a kontinensvándorlás. 1912-ben Wegener szerint a kontinensek egykor egyetlen őskontinenst alkottak: a Pangeát.
A kontinensvándorlás elmélete szerint a kontinensek vízszintesen elmozdulnak. A Pangea az egykori őskontinens.
Bizonyítékai: összeillő partok, folytatódó kőzetek, azonos ősmaradványok.
Mégis elutasították: nem tudta, mi mozgatja a kontinenseket.
A választ az óceánfenék kutatása adta meg: a lemeztektonika. A köpeny áramlásai mozgatják a lemezeket.
Gyakori tévedés: a kontinensek magukban úsznak az óceánon.`;

export const FIXTURE_DRAFT_CINEMA: CodeClipDraft = {
  title: "Wegenertől a lemeztektonikáig",
  steps: [
    { role: "hook", say: "1912-ben Wegener azt állította, hogy a kontinensek egykor egyetlen őskontinenst alkottak. Igaza volt?", visual: { kind: "title", text: "Kontinensvándorlás", kicker: "Wegener, 1912" } },
    { role: "terms", say: "A kontinensvándorlás szerint a kontinensek vízszintesen elmozdulnak. A Pangea az egykori őskontinens.", visual: { kind: "compare", left: "Kontinensvándorlás", right: "Pangea", verdict: "Mozgás és őskontinens" } },
    { role: "rule", say: "Wegener bizonyítékai: összeillő partok, folytatódó kőzetek és azonos ősmaradványok.", visual: { kind: "steps", items: ["Összeillő partok", "Folytatódó kőzetek", "Azonos ősmaradványok"] } },
    { role: "why", say: "Mégis elutasították, mert nem tudta megmondani, mi mozgatja a kontinenseket.", visual: { kind: "timeline", events: [{ when: "1912", label: "Wegener: Pangea" }, { when: "később", label: "Elutasítás: nincs mozgató erő" }] } },
    { role: "example", say: "A választ az óceánfenék kutatása adta meg: a köpeny áramlásai mozgatják a lemezeket. Ez a lemeztektonika.", visual: { kind: "cycle", items: ["Köpenyáramlás", "Lemezmozgás", "Óceánfenék", "Lemeztektonika"] } },
    { role: "mistake", say: "Gyakori tévedés, hogy a kontinensek magukban úsznak az óceánon. Valójában a lemezekkel együtt mozognak.", visual: { kind: "mistake", wrong: "A kontinensek úsznak", right: "A lemezek mozognak", why: "A kontinens a lemez része." } },
    { role: "recap", say: "Wegener felismerte a vándorlást, a lemeztektonika pedig megmagyarázta, mi hajtja.", visual: { kind: "recap", bullets: ["1912: Wegener és a Pangea", "Bizonyíték: partok, kőzetek, ősmaradványok", "Mozgató erő: köpenyáramlás"] } },
  ],
};

/** Teljes (lejátszható) v3 kisfilm egy forgatókönyvből — a lépések hossza a szöveghosszból (hang nélkül). */
export function fixtureCodeClip(draft: CodeClipDraft, opts: Pick<CodeClip, "band" | "family" | "variant">): CodeClip {
  return { v: 3, kind: "code", ...opts, title: draft.title, steps: draft.steps.map((s) => ({ ...s, ms: Math.max(2500, s.say.length * 65) })) };
}
