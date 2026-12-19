import { LessonRuntime } from "./LessonRuntime";
import type { LessonClipsResponse } from "@shared/lesson-clip";
import { CouponHud, CouponExpiredOverlay } from "@/game-engine/CouponHud";
import type { CouponSession } from "@/game-engine/useCouponSession";
import { ILLUSTRATION_CONTRAST_FIXTURES } from "@shared/fixtures/illustration-contrast";
import { lessonSchema, type AnimKind, type Lesson } from "@shared/lesson-schema";
import { useEffect, useState } from "react";
import { fusionFixture } from "@shared/fixtures/lesson-fusion";
import { EXPERIENCE_THEMES } from "@shared/lesson-experience";
import { sourceVisualsFixture } from "@shared/fixtures/lesson-source-visuals";
import { BAR_LONG_FIXTURES, VENN_LONG_FIXTURES } from "@shared/fixtures/venn-labels";
import { TableAnim } from "./blocks/source-visuals";
import { LESSON_VARIETY_VERSION } from "@shared/lesson-feedback-openers";

/**
 * A fixed lesson used to render the runtime in a browser test (LS-2).
 *
 * The runtime is what a child actually touches, so the properties that matter — does it
 * fit a 360 px phone, is every answer reachable with a thumb, does a wrong answer
 * explain itself — can only be measured by rendering it. A unit test asserting on
 * className strings would prove none of that.
 *
 * Mounted only when the build sets VITE_ENABLE_RUNTIME_PROBE=1 (see App.tsx and the
 * `build:e2e` script), so it never ships in the released bundle.
 */
const PROBE_LESSON: Lesson = {
  title: "Fotoszintézis",
  subject: "biológia",
  classroom: 7,
  mapId: "probe-map",
  sourceOnly: true,
  misconceptions: [{ conceptId: "c1", text: "Sokan a gyökérre gondolnak." }],
  sections: [
    {
      heading: "Hol zajlik?",
      probaEnabled: true,
      blocks: [
        {
          kind: "explain",
          text: "A fotoszintézis a levél sejtjeiben, a kloroplasztiszokban zajlik. A növény a fény energiáját használja fel ahhoz, hogy szén-dioxidból és vízből szerves anyagot állítson elő.",
          depth: "core",
          readAloud: true,
          coversConceptIds: ["c1"],
        },
        {
          kind: "example",
          problem: "Miért nem tud a növény éjszaka fotoszintetizálni?",
          steps: [
            "A fotoszintézishez fényenergia kell.",
            "Éjszaka nincs napfény.",
            "Ezért a folyamat leáll, de a légzés folytatódik.",
          ],
          answer: "Mert nincs fény, ami hajtaná a folyamatot.",
          coversConceptIds: ["c1"],
        },
        {
          kind: "check",
          question: "A növény melyik részében zajlik a fotoszintézis?",
          options: [
            "A levél kloroplasztiszaiban",
            "A gyökér csúcsán",
            "A virág porzójában",
          ],
          correctIndex: 0,
          feedbackPerOption: [
            "Így van! A zöld színtestek, a kloroplasztiszok végzik a munkát.",
            "Nem a gyökér: az vizet és ásványi anyagot vesz fel, de fény nem éri.",
            "A virág a szaporodásé; a fotoszintézis a zöld levélben történik.",
          ],
          hint: "Gondolj arra, melyik rész zöld — mitől zöld egy levél?",
          coversConceptIds: ["c1"],
        },
        {
          kind: "animate",
          animKind: "numberLine",
          params: { from: 0, to: 10, highlightTo: 7 },
          caption: "A fényerősség skálája",
          coversConceptIds: ["c1"],
        },
        {
          kind: "try",
          tryKind: "fillBlank",
          spec: {
            text: "A fotoszintézis a ___ részében zajlik, és ___ energiáját használja.",
            answers: ["levél", "fény"],
          },
          coversConceptIds: ["c1"],
        },
        {
          kind: "try",
          tryKind: "dragSort",
          spec: {
            prompt: "Rendezd a folyamat lépéseit helyes sorrendbe:",
            items: ["Fény éri a levelet", "A kloroplasztisz energiát köt meg", "Szerves anyag keletkezik"],
            correctOrder: ["Fény éri a levelet", "A kloroplasztisz energiát köt meg", "Szerves anyag keletkezik"],
          },
          coversConceptIds: ["c1"],
        },
        {
          kind: "recap",
          bullets: [
            "A fotoszintézis a kloroplasztiszokban zajlik.",
            "Fény, víz és szén-dioxid kell hozzá.",
          ],
        },
      ],
    },
  ],
};

/**
 * LS-9: `?classroom=N` switches the age band (default 7 → teen) and `?sections=N`
 * repeats the single section N times, so the progress bar's 2+ branch can be rendered.
 * Non-numeric or out-of-range values fall back to the defaults — the probe must never
 * crash on a typo in a test URL.
 */
/**
 * Spec 2026-09-24 (magyarázó ábrák): `?visuals=1` — az új ábrafajták a mért esetekkel (holdciklus,
 * kiskockás téglatest, átlagár, halmazok, kerekítés), valódi böngészős render-ellenőrzéshez.
 */
const visualSection = (heading: string, text: string, animKind: AnimKind, params: Record<string, unknown>, caption: string): Lesson["sections"][number] => ({
  heading, probaEnabled: false,
  blocks: [
    { kind: "explain", text, depth: "core", readAloud: false, coversConceptIds: ["c1"] },
    { kind: "animate", animKind, params, caption, coversConceptIds: ["c1"] },
  ],
});
const VISUALS_LESSON: Lesson = {
  ...PROBE_LESSON,
  title: "Ábrák próbája",
  misconceptions: [],
  sections: [
    visualSection("A Hold fázisai", "A Hold nem világít, a Nap fényét veri vissza. Ahogy a Föld körül kering, a megvilágított oldalából mindig más részt látunk.", "cycle", {
      center: "Föld",
      phases: [
        { label: "Újhold", moon: 0, note: "a Hold a Nap és a Föld között van, nem látszik" },
        { label: "Növő sarló", moon: 0.2, waxing: true },
        { label: "Első negyed", moon: 0.5, waxing: true, note: "jobb oldali fele világos" },
        { label: "Növő hold", moon: 0.8, waxing: true },
        { label: "Telihold", moon: 1, note: "a teljes korong világos" },
        { label: "Fogyó hold", moon: 0.8, waxing: false },
        { label: "Utolsó negyed", moon: 0.5, waxing: false, note: "bal oldali fele világos" },
        { label: "Fogyó sarló", moon: 0.2, waxing: false },
      ],
    }, "A holdfázisok körforgása: kb. 29,5 nap alatt ér körbe."),
    visualSection("Téglatest kiskockákból", "Az alsó réteg 77 = 7 · 11 kiskocka. Az oldallap a réteg fölé épül: 7 · 5 = 35 kocka, így a magasság 6 egység.", "labeledShape",
      { shape: "cuboid", width: 11, depth: 7, height: 6, unit: "egység", layers: 6, note: "7 · 11 · 6 = 462 kiskocka" }, "A téglatest élei: 11, 7 és 6 egység, hat réteggel."),
    visualSection("Átlagár", "Két bolt ára 500 Ft és 480 Ft; az átlag (500 + 480) : 2 = 490 Ft.", "barChart",
      { bars: [{ label: "1. bolt", value: 500 }, { label: "2. bolt", value: 480 }], unit: "Ft/kg", average: true }, "A két ár és az átlaguk."),
    visualSection("Halmazok", "A 30 fős osztályból 22 gyereknek kék a kabátja, 23-nak kék a sapkája; legalább 15 gyereknél mindkettő kék.", "venn",
      { sets: ["kék kabát", "kék sapka"], regions: { A: "≤ 7", AB: "≥ 15", B: "≤ 8" }, universe: "30 fős osztály" }, "Kék kabát és kék sapka: a közös rész legalább 15."),
    visualSection("Kerekítés", "Százasokra kerekítve 1452 → 1500, mert 1450 és 1549 között minden szám 1500-ra kerekül.", "numberLine",
      { from: 1400, to: 1600, step: 50, marks: [{ value: 1452, label: "1452" }], jumps: [{ from: 1452, to: 1500, label: "→ 1500" }] }, "1452 százasokra kerekítve 1500."),
  ],
};

/**
 * ILLUSZTRACIO-KONTRASZT-REJTES (docs/specs/2026-12-07-illusztracio-kontraszt.md): `?illustration-contrast=1` — two affected
 * published lessons' illustrations (brick, water and plant fills under white labels) that the renderer used to hide;
 * tests/illustration-contrast.spec.ts checks that they render with >= 4.5:1 labels.
 */
const ILLUSTRATION_CONTRAST_IDS = ["86f9aecf-s0-b2", "9c839a7c-s0-b3"];
const ILLUSTRATION_CONTRAST_LESSON: Lesson = {
  ...PROBE_LESSON,
  title: "Illusztráció-kontraszt próbája",
  misconceptions: [],
  sections: ILLUSTRATION_CONTRAST_FIXTURES.filter((fx) => ILLUSTRATION_CONTRAST_IDS.includes(fx.id))
    .map((fx) => visualSection(fx.heading, "Ábra.", "illustration", { svg: fx.svg }, fx.caption)),
};

/**
 * TGM S6c-2a (docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md): `?kinds=1` — a négy leíratlan ábrafajta (tört, térkép, szóépítés,
 * mondatrészek) sávszínű megjelenítője; `?kinds=max` — a szélső tartalom (áltört, egy helyre zsúfolt 8 pont, hosszú szórészek, 8 mondatrész).
 */
function kindsLesson(max: boolean): Lesson {
  const spots = max
    ? Array.from({ length: 8 }, (_, i) => ({ label: ["Budapest", "Szentendre", "Vác", "Gödöllő", "Érd", "Budaörs", "Dunakeszi", "Szigetszentmiklós"][i], x: 50, y: 45 }))
    : [{ label: "Budapest", x: 50, y: 40 }, { label: "Debrecen", x: 86, y: 30 }, { label: "Szeged", x: 62, y: 84 }, { label: "Pécs", x: 34, y: 86 }, { label: "Győr", x: 18, y: 28 }];
  return {
    ...VISUALS_LESSON,
    title: "Ábrafajták próbája",
    sections: [
      visualSection("Törtek", max ? "A 17/4 áltört: 4 egész és még 1/4." : "A 3/8 azt jelenti: nyolc egyenlő részből hármat veszünk.", "fraction",
        max ? { numerator: 17, denominator: 4 } : { numerator: 3, denominator: 8 }, max ? "17/4 = 4 egész 1/4" : "Három nyolcad"),
      visualSection("Városok a térképen", "A nagyvárosok elhelyezkedése az ország térképén.", "map", { spots }, "Magyarország nagyvárosai"),
      visualSection("Szóépítés", "A toldalék a szótő végéhez kapcsolódik; a hangzás közben változhat.", "wordBuilder",
        max ? { parts: ["legeslegmegszentségteleníthetetlenebb", "-ség", "-eitek", "-ért", "-ként", "-ig"] } : { parts: ["kéz", "-vel"], result: "kézzel" },
        max ? "Hosszú szórészek" : "kéz + -vel = kézzel (a v hasonul)"),
      visualSection("Mondatrészek", "Az alany és az állítmány a mondat fő része.", "sentenceParts",
        max ? { parts: ["[alany] A kis barna kutya", "[állítmány] ugat", "[határozó] hangosan", "[határozó] a kertben", "[tárgy] a postást", "[jelző] reggelente", "[alany] a szomszéd macskája", "[állítmány] menekül"] }
          : { parts: ["[alany] A kutya", "[állítmány] ugat", "[határozó] a kertben"] },
        "Színkód: azonos mondatrész, azonos szín"),
    ],
  };
}

/**
 * TGM S6c-2c (docs/specs/2026-12-01-tgm-s6c2c-folyamat-idovonal.md): `?flow=1` — folyamat (4 lépés) és idővonal (4 esemény); `?flow=max`
 * — 5 és 8 hosszú lépés, 12 esemény. `&variety=1`-gyel a jelölt lecke új megjelenítője, nélküle a régi.
 */
function flowLesson(max: boolean): Lesson {
  const long = (s: string) => `${s} — a lépést gondosan, a mértékegységre figyelve végezd el, és írd le az eredményt is`;
  const steps = (n: number, words: readonly string[]) => Array.from({ length: n }, (_, i) => (max ? long(words[i % words.length]) : words[i % words.length]));
  const WORDS = ["Mérd meg az oldalakat", "Szorozd össze őket", "Írd mellé a mértékegységet", "Ellenőrizd becsléssel", "Válaszolj egész mondattal"] as const;
  const events = max
    ? Array.from({ length: 12 }, (_, i) => `${1825 + i * 4}: ${["reformkori országgyűlés", "a Lánchíd építése", "forradalom és szabadságharc Pesten és vidéken", "a kiegyezés előkészítése"][i % 4]}`)
    : ["1825: reformkori országgyűlés", "1848: forradalom", "1849: szabadságharc", "1867: kiegyezés"];
  return {
    ...VISUALS_LESSON,
    title: "Folyamat és idővonal próbája",
    sections: [
      visualSection("A terület kiszámítása", "A téglalap területét lépésről lépésre számoljuk ki.", "process", { steps: steps(max ? 5 : 4, WORDS) }, "A számolás lépései"),
      ...(max ? [visualSection("Hosszú eljárás", "A hosszabb eljárás lépései egymás alatt.", "process", { steps: steps(8, WORDS) }, "Nyolc lépés")] : []),
      visualSection("A reformkortól a kiegyezésig", "A fontos események időrendben.", "timeline", { events }, "Események időrendben"),
    ],
  };
}

/** Spec 2026-09-30 (ábratervező + 3D): `?scene3d=1` — a forgatható 3D-jelenet külön mérőleckéje (a `?visuals=1` öt ábrája változatlan). */
const SCENE3D_LESSON: Lesson = {
  ...VISUALS_LESSON,
  title: "3D-jelenet próbája",
  sections: [
    visualSection("A zikkurat", "A zikkurat lépcsős toronytemplom: kisebbedő teraszok, a tetején a szentély. A Tigris és az Eufrátesz között épült, agyagtéglából.", "scene3d", {
      objects: [
        { shape: "stairs", at: [0, 0, 0], size: [6, 4, 6], steps: 4, color: "#d98c4a", label: "zikkurat" },
        { shape: "box", at: [0, 4, 0], size: [1.4, 1, 1.4], color: "#f1e3c6", label: "szentély" },
        { shape: "river", at: [0, 0, 0], points: [[-7, -7], [-5, -1], [-7, 7]], width: 1.4, color: "#3b82c4", label: "Tigris" },
        { shape: "river", at: [0, 0, 0], points: [[7, -7], [6, 0], [8, 7]], width: 1.4, color: "#3b82c4", label: "Eufrátesz" },
      ],
      labels: [{ text: "agyagtégla", at: [3.2, 0.8, 3.2] }],
      ground: "#e6c98f",
      view: "iso",
    }, "A zikkurat kisebbedő teraszai, tetején a szentéllyel, a Tigris és az Eufrátesz között."),
  ],
};

/**
 * Spec 2026-09-30 (körforgás-felirat ütközés): `?cycle-long=1` — hosszú, kétsoros fázisfeliratok. Mért hiba
 * (Mezopotámia-lecke, 1280 px): a felirat a számozott körre csúszott. Külön paraméter, mert a `?visuals=1`
 * öt ábráját a `tests/explanatory-visuals.spec.ts` pontosan rögzíti.
 */
const CYCLE_LONG_LESSON: Lesson = {
  ...PROBE_LESSON,
  title: "Hosszú körforgás-feliratok próbája",
  misconceptions: [],
  sections: [
    visualSection("Mezopotámia öntözése", "A folyók áradását előre kellett jelezni, hogy a vizet tavakba és csatornákba vezessék a száraz időszakra.", "cycle", {
      center: "Mezopotámia",
      phases: [{ label: "Áradás előrejelzése" }, { label: "Tavaszi áradás" }, { label: "Száraz időszak" }, { label: "Tavak és csatornák" }],
    }, "Az öntözéses földművelés éves körforgása."),
    visualSection("A víz körforgása", "A tenger vize elpárolog, felhővé sűrűsödik, csapadékként hull le, majd a talajon és a folyókon át visszajut a tengerbe.", "cycle", {
      center: "Víz",
      phases: [
        { label: "Párolgás a tengerből" }, { label: "Felhőképződés" }, { label: "Csapadékhullás" },
        { label: "Beszivárgás a talajba" }, { label: "Felszíni lefolyás" }, { label: "Visszatérés a tengerbe" },
      ],
    }, "A víz körforgásának hat lépése."),
  ],
};

/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): `?venn-long=1` — the worst published set figures and
 * bar charts of the live audit (tests/venn-labels.spec.ts measures them at 360 and 1366 px).
 */
const VENN_LONG_LESSON: Lesson = {
  ...PROBE_LESSON,
  title: "Hosszú halmazfeliratok próbája",
  misconceptions: [],
  sections: [
    ...VENN_LONG_FIXTURES.map((fx) => visualSection(fx.heading, "Halmazábra.", "venn", fx.params, fx.caption)),
    ...BAR_LONG_FIXTURES.map((fx) => visualSection(fx.heading, "Oszlopdiagram.", "barChart", fx.params, fx.caption)),
  ],
};

/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): `?visual-audit=1` — the label-geometry audit
 * (tests/visual-label-audit.audit.ts) serves real published visuals at `/tmp/visual-audit.json` and renders them through the
 * real lesson runtime, one section per visual, so the measured geometry is exactly what a learner sees.
 */
type VisualAuditItem = { heading?: string; animKind: AnimKind; params: Record<string, unknown>; caption?: string };
function visualAuditLesson(value: { classroom?: number; items: VisualAuditItem[] }): Lesson {
  return {
    ...PROBE_LESSON,
    title: "Ábra-felmérés",
    classroom: Number.isInteger(value.classroom) ? value.classroom! : PROBE_LESSON.classroom,
    misconceptions: [],
    sections: value.items.map((item, i) => visualSection(item.heading || `Ábra ${i + 1}`, "Ábra.", item.animKind, item.params, item.caption ?? "")),
  };
}

function probeLesson(search: string): Lesson {
  const q = new URLSearchParams(search);
  // Spec 2026-11-18 (S2a): `?source-visuals=1|max&classroom=N` — a forrás-ábrák megjelenítői (táblázat, szabálydoboz, összehasonlító kártyák).
  if (q.has("source-visuals")) {
    const grade = Number(q.get("classroom"));
    const variant = q.get("source-visuals");
    return sourceVisualsFixture(variant === "max" || variant === "broken" || variant === "tree" ? variant : "typical", q.has("classroom") && Number.isInteger(grade) && grade >= 0 && grade <= 12 ? grade : 6);
  }
  if (q.has("scene3d")) return SCENE3D_LESSON;
  if (q.has("visuals")) return VISUALS_LESSON;
  if (q.has("illustration-contrast")) return ILLUSTRATION_CONTRAST_LESSON;
  if (q.has("kinds")) return kindsLesson(q.get("kinds") === "max");
  if (q.has("flow")) return flowLesson(q.get("flow") === "max");
  if (q.has("cycle-long")) return CYCLE_LONG_LESSON;
  if (q.has("venn-long")) return VENN_LONG_LESSON;
  if (q.has("fusion")) {
    const lesson = fusionFixture();
    const theme = EXPERIENCE_THEMES.find(t => t === q.get("theme"));
    if (theme) lesson.experience!.theme = theme;
    // V4: a kvíztípusok kipróbálása (`&quizFormats=1`): körbe choice / fillGap / oddOneOut / number.
    if (q.has("quizFormats")) lesson.experience!.quiz = lesson.experience!.quiz.map((item, i) => {
      if (i % 4 === 1) return { ...item, format: "fillGap" as const, question: `${item.question.replace(/\?$/, "")}: a terület ___.` };
      if (i % 4 === 2) return { ...item, format: "oddOneOut" as const, question: "Melyik nem illik a sorba?", options: [...item.options, "kör"], feedbackPerOption: [...item.feedbackPerOption, "A kör nem sokszög."] };
      if (i % 4 === 3) return { ...item, format: "number" as const };
      return item;
    });
    // Websuli Design: a fúziós lecke is kipróbálható mind az öt évfolyamsávban (`?fusion=1&classroom=N`).
    const grade = Number(q.get("classroom"));
    if (q.has("classroom") && Number.isInteger(grade) && grade >= 0 && grade <= 12) lesson.classroom = grade;
    // Ikonkészlet: a mentéskor rendelt adatbázis-ikon kipróbálása (`&icon=<azonosító>`).
    const icon = q.get("icon");
    if (icon && /^[a-z0-9-]{3,64}$/.test(icon)) lesson.art = { subjectIcon: icon };
    // Review #367: a párosító gyakorlat a témás leckén (`&match=1`) — a kijelölés fókuszban is látszik.
    if (q.has("match")) lesson.sections[0].blocks.unshift({ kind: "try", tryKind: "match", spec: { pairs: [{ left: "kutya", right: "dog" }, { left: "macska", right: "cat" }, ...(q.get("match") === "4" ? [{ left: "ló", right: "horse" }, { left: "madár", right: "bird" }] : [])] }, coversConceptIds: lesson.sections[0].blocks.flatMap((b) => ("coversConceptIds" in b ? b.coversConceptIds : [])).slice(0, 1) } as Lesson["sections"][number]["blocks"][number]);
    // Spec 2026-11-10-fejezet-kisfilmek-v2: a kisfilm-próbához két fejezet kell (lejátszási lista).
    if (q.has("clips2")) lesson.sections.push({ ...lesson.sections[0], heading: "Második fejezet a kisfilm-próbához" });
    return lesson;
  }
  const classroom = Number(q.get("classroom"));
  const sections = Number(q.get("sections"));
  const lesson: Lesson = {
    ...PROBE_LESSON,
    classroom: Number.isInteger(classroom) && classroom >= 0 && classroom <= 12 ? classroom : PROBE_LESSON.classroom,
  };
  if (Number.isInteger(sections) && sections >= 2 && sections <= 8) {
    lesson.sections = Array.from({ length: sections }, (_, i) => ({
      ...PROBE_LESSON.sections[0],
      heading: `${PROBE_LESSON.sections[0].heading} (${i + 1})`,
    }));
  }
  return lesson;
}

/**
 * S5a / S5b (docs/specs/2026-11-20-tgm-valtozatossag-abrak.md): jelölt lecke; `&opening=<forma>` mellett az 1. fejezet elé Célkártya és
 * nyitóblokk kerül, a jelölő a kiosztott formát hordozza (a nyitóblokk fejléce a formából).
 */
function withProbeVariety(lesson: Lesson, opening: string | null): Lesson {
  if (!opening || !/^[a-z]{2,24}$/.test(opening)) return { ...lesson, variety: { version: LESSON_VARIETY_VERSION } };
  const [first, ...rest] = lesson.sections;
  const concept = first.blocks.flatMap((b) => ("coversConceptIds" in b ? b.coversConceptIds : [])).slice(0, 1);
  const goal = "**Mit tanulunk ma?** Megtudjuk, hol készít táplálékot a növény.\n\n**Mi lehet nehéz?** Sokan a gyökérre gondolnak.\n\n**Miért?** Mert a gyökér veszi fel a vizet.\n\n**Így sikerül!** Megnézzük, melyik rész zöld.";
  const opener = "Ábel reggel észrevette, hogy a sötét szekrénybe tett palánta levelei elsárgultak. Az ablakban hagyott testvére viszont zöld maradt. Vajon mi hiányzott a szekrényben?";
  return {
    ...lesson,
    variety: { version: LESSON_VARIETY_VERSION, openingForm: opening },
    sections: [{ ...first, blocks: [
      { kind: "explain", text: goal, depth: "core", readAloud: true, coversConceptIds: concept },
      { kind: "explain", text: opener, depth: "core", readAloud: true, coversConceptIds: concept },
      ...first.blocks,
    ] }, ...rest],
  };
}

/**
 * S2b-2 review #535 (Copilot; V37): `?source-visuals=headswap` — UGYANAZON táblapéldány fejléceit cseréli változatlan tárolóméret mellett
 * (a gomb rövidről hosszúra és vissza vált), hogy a böngészős próba a fejléc-illesztés újramérését mérje.
 */
function HeadSwapProbe() {
  const [long, setLong] = useState(false);
  const headers = long ? ["Megkülönböztethetetlenség", "Összeférhetetlenségi"] : ["A", "B"];
  return (
    <div data-band="kid" data-experience="websuli" data-ws-theme="explorer" style={{ width: 300, padding: 8 }}>
      <button type="button" data-testid="swap-headers" onClick={() => setLong((v) => !v)}>Fejléccsere</button>
      <TableAnim params={{ headers, rows: [["1", "2"]] }} caption="" />
    </div>
  );
}

export default function LessonRuntimeProbe() {
  return new URLSearchParams(window.location.search).get("source-visuals") === "headswap" ? <HeadSwapProbe /> : <LessonProbe />;
}

function LessonProbe() {
  const [candidate, setCandidate] = useState<Lesson | null>(null);
  const [error, setError] = useState("");
  // Spec 2026-11-10-fejezet-kisfilmek-v2 (P0): `&clips2=1` — a helyi jelölt mellé a kisfilmek is helyi fájlból jönnek (`/tmp/lesson-clips2.json`).
  const [clips2, setClips2] = useState<LessonClipsResponse | null>(null);
  const wantClips2 = new URLSearchParams(window.location.search).has("clips2");
  useEffect(() => {
    if (!wantClips2) return;
    const abort = new AbortController();
    void fetch("/tmp/lesson-clips2.json", { signal: abort.signal }).then(r => r.json()).then(value => setClips2(value as LessonClipsResponse)).catch(() => undefined);
    return () => abort.abort();
  }, [wantClips2]);
  const audit = new URLSearchParams(window.location.search).has("visual-audit");
  useEffect(() => {
    if (!audit) return;
    const abort = new AbortController();
    void fetch("/tmp/visual-audit.json", { signal: abort.signal }).then(r => r.json()).then(value => setCandidate(visualAuditLesson(value as { classroom?: number; items: VisualAuditItem[] }))).catch(e => { if (!abort.signal.aborted) setError(String(e)); });
    return () => abort.abort();
  }, [audit]);
  const live = new URLSearchParams(window.location.search).get("candidate") === "1";
  useEffect(() => {
    if (!live) return;
    const abort = new AbortController();
    void fetch("/tmp/lesson-fusion.json", { signal: abort.signal }).then(r => { if (!r.ok) throw new Error("Hiányzó helyi jelölt."); return r.json(); }).then(value => setCandidate(lessonSchema.parse(value))).catch(e => { if (!abort.signal.aborted) setError(String(e)); });
    return () => abort.abort();
  }, [live]);
  if (audit && !candidate) return <p>{error || "Ábra-felmérés betöltése…"}</p>;
  if (live && !candidate) return <p>{error || "Helyi jelölt betöltése…"}</p>;
  // Stable persistId so B7 localStorage round-trips work; no lessonId → no Próba API.
  const practice = new URLSearchParams(window.location.search).get("practice") === "1";
  const probed = candidate ?? probeLesson(window.location.search);
  // Spec 2026-11-20-tgm-valtozatossag-abrak (S5a): `&variety=1` — a változatossági jelölővel mentett lecke (kódszótári visszajelzés-nyitás).
  const lesson = new URLSearchParams(window.location.search).get("variety") === "1" ? withProbeVariety(probed, new URLSearchParams(window.location.search).get("opening")) : probed;
  // `&rerender=1`: gomb, amely a szülőt ÚJ lecke-objektumfával rendereli újra — a valódi leckenézet (LessonView) minden rendereléskor
  // újraértelmezi a leckét, ezt utánozza (S8d vak review B1: az újrarenderelés nem szakíthatja meg a szóló hangot).
  const rerender = new URLSearchParams(window.location.search).has("rerender");
  return <>
    {rerender && candidate && <button type="button" data-testid="probe-rerender" onClick={() => setCandidate(current => current ? lessonSchema.parse(JSON.parse(JSON.stringify(current))) : current)}>Szülő újrarenderelése új lecke-objektummal</button>}
    <LessonRuntime lesson={lesson} lessonId={practice ? "practice-probe" : undefined} persistId={live ? "local-candidate" : "probe-lesson"} clipsPreset={wantClips2 ? clips2 ?? undefined : undefined} />
  </>;
}


/**
 * The coupon HUD, rendered with a fixed session (LS-3b).
 *
 * The HUD is a fixed-position overlay on top of a game, so the questions worth asking
 * are geometric: does it stay inside a 360 px phone, is it readable, and does the
 * expiry dialog offer a real way back. None of that is visible to a unit test.
 *
 * The session is a literal rather than the real hook: this measures the rendering, and
 * `tests/game-engine.test.ts` already measures the clock.
 */
export function CouponHudProbe() {
  const session: CouponSession = {
    active: true,
    remaining: 45,
    expired: false,
    lessonId: "probe-lesson",
    sectionIdx: 0,
    minutes: 2,
    claimBonus: async () => {},
  };

  return (
    <div className="min-h-screen bg-slate-900 p-4">
      <CouponHud session={session} />
      <CouponExpiredOverlay session={{ ...session, active: false, expired: true }} />
    </div>
  );
}
