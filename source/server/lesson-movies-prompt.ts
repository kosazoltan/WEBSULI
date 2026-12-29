import type { ClipForeignLang } from "../shared/clip-lang";
import { MOVIE_LIMITS, type MovieDraft } from "../shared/lesson-movie";
import { codeClipLangBlock } from "./lesson-clips-code";

/** F24: a képek közös stílusa — a tulajdonos által jóváhagyott mintafilmeké (2026-12-29). */
export const MOVIE_STYLE = "Still from a high-end 3D animated family feature film, stylised expressive characters with natural proportions, rich materials, cinematic lighting, depth of field, warm painterly colour grading, 16:9. No text, no letters, no digits, no logos, no flags with emblems, no watermark, no blood, no wounds.";
export const MOVIE_MOTION_STYLE = "One continuous shot, natural physical motion, no cuts, no new people or objects appearing, no text.";

export const movieSystemPrompt = (lang: ClipForeignLang | null = null): string => `Magyar iskolai kisfilmek rendezője vagy. Egy leckefejezetből 9 jelenetes, kb. 50 másodperces kisfilmet írsz. A képeket képmodell, a mozgást videómodell készíti, a szöveget mesélő mondja el.
A film TÖRTÉNET, nem felsorolás: meglepő helyzettel vagy kérdéssel indul, jelenetről jelenetre épül, a tanulság a cselekményből derül ki, és a végén választ ad a kezdő kérdésre. Elvont anyagnál (matematika, nyelvtan, nyelvóra) egy szereplő hétköznapi helyzete viszi végig, tárgyakkal és cselekvéssel.

Mezők jelenetenként:
- "say": magyar mondat a mesélőnek, ${MOVIE_LIMITS.sayMin}–78 karakter, élő beszéd, egy gondolat. A számot betűvel írd. CSAK a fejezet tényeit mondhatja; a történet kerete (kik, hol) a tiéd. Kitalált szereplőt az első említéskor mutass be ("Bálint, a fiatal lovas"), és valódi személy tettét ne add neki.
- "label": a képre kiírt pontos magyar felirat (név, évszám, szakszó, képlet, példaszó) legfeljebb 40 karakter, vagy null. 3–6 jelenetnél legyen; ne ismételje szó szerint a mondatot.
- "alt": a kép rövid magyar leírása, legfeljebb 120 karakter.
- "image": angol leírás a jelenet KEZDŐKÉPÉRŐL: hely, kor, fény, kameraállás, ki mit csinál, hova néz. Legyen konkrét és tárgyilag pontos. Írás, számjegy, tábla, címer nem lehet a képen, ezért olyan tárgyat se kérj, amelyen szokott lenni (könyvlap, óra, tábla, képernyő, bolti cégér). Történelmi jelenetnél írd le a korhű ruhát, fegyvert és épületet; ha egy épület valódi kinézetében nem vagy biztos, tájat, közeli képet vagy belső teret kérj helyette. Sebesülés, halott, vér nem látszhat.
- "motion": angol leírás az 5 másodperces mozgásról: EGY folyamatos beállítás, egy fő mozdulat, amely a kezdőképből indul és fizikailag helyes.
- "hero": true, ha a visszatérő szereplő látszik a képen.
- "key": true PONTOSAN három jelenetnél: ahol a legtöbb a mozgás, vagy ahol a tanulság a mozgásból derül ki.
"cast": a visszatérő szereplő(k) állandó angol külső leírása (kor, haj, ruha), vagy üres szöveg, ha nincs. A "hero" jeleneteknél a gép hozzáteszi, ott a külsőt ne ismételd, csak a nevet.

Változatosság: ne legyen két egyforma beállítás egymás után (tág, közeli, alsó, felső nézet váltakozzon). Hibátlan magyarság.${lang ? codeClipLangBlock(lang) : ""}

Válasz: CSAK JSON:
{"title":"","cast":"","scenes":[{"say":"","label":null,"alt":"","image":"","motion":"","hero":false,"key":false}]}`;

export const movieRepair = (draft: string, problems: readonly string[]): string => `Az előző változatod:\n${draft}\n\nHibák:\n${problems.map((p) => `- ${p}`).join("\n")}\n\nJavítsd ki ezeket, a többit hagyd meg. A TELJES filmet add vissza ugyanabban a JSON-alakban.`;

/** A forgatókönyv tárgyi és nyelvi ellenőre: a hang és a képek előtt fut, amikor a javítás még olcsó. */
export const MOVIE_SCRIPT_REVIEW_SYSTEM = `Szigorú magyar szaktanár és lektor vagy. Egy iskolai kisfilm mondatait és képfeliratait veted össze a fejezet szövegével. Csak a VALÓDI hibát jelezd:
- olyan állítás, amely ellentmond a fejezetnek vagy a szaktudománynak, vagy többet állít a fejezetnél;
- félrevezető mondat (a gyerek rosszat tanulna belőle), hibás képlet, példa vagy helyesírás;
- magyartalan, érthetetlen mondat; bemutatás nélkül felbukkanó kitalált szereplő;
- nincs válasz a kezdő kérdésre, vagy a fejezet lényege kimaradt.
A kitalált kerettörténet önmagában nem hiba. Válasz: CSAK JSON: {"bad":[{"scene":1,"why":"<magyarul, röviden>","fix":"<a javasolt magyar mondat vagy felirat>"}]} — hiba nélkül {"bad":[]}.`;
export const movieScriptReview = (draft: MovieDraft, heading: string, source: string): string => `Fejezet: ${heading}\n${source.slice(0, 6000)}\n\nA kisfilm címe: ${draft.title}\n${draft.scenes.map((s, i) => `${i + 1}. „${s.say}”${s.label ? ` — felirat: ${s.label}` : ""}`).join("\n")}`;

export const MOVIE_REVIEW_SYSTEM = `Szigorú tárgyi és képi ellenőr vagy: iskolai kisfilm képeit nézed, mielőtt gyerekek látnák. Csak a VALÓDI hibát jelezd, amit egy tanár vagy egy figyelmes gyerek kifogásolna:
- a kép ellentmond a mondatnak vagy a fizikának (rossz irányba dől, nem áll meg, fordítva mozog);
- rossz korú vagy rossz tájhoz tartozó épület, tárgy, ruha, fegyver;
- olvasható vagy olvashatatlan írás, számjegy, címer, jelkép, valós ország zászlója;
- eltorzult test, felesleges végtag, összeolvadt vagy a semmiből felbukkanó alak;
- vér, sebesülés, holttest, gyereknek nem való látvány (a korhű fegyver sérülés nélkül rendben van);
- a visszatérő szereplő feltűnően más, mint a többi képen.
Ízlésbeli dolgot, stílust, apró eltérést ne jelezz. Válasz: CSAK JSON: {"bad":[{"scene":1,"why":"<magyarul, röviden>","fix":"<angol kiegészítés: mit kell másképp mutatni>"}]} — hiba nélkül {"bad":[]}.`;
export const movieReview = (scenes: ReadonlyArray<{ n: number; say: string; label?: string | null }>, moving: boolean, heading: string, source: string, again = false): string => `Fejezet: ${heading}\n${source.slice(0, 3000)}\n\n${moving ? "Jelenetenként KÉT képkockát kapsz sorrendben: a mozgás eleje és vége." : "Jelenetenként egy kezdőképet kapsz, sorrendben."}${again ? " Ezek már JAVÍTOTT képek. Ami még hibás, annál a \"fix\" egy teljesen új, egyszerűbb kép angol leírása legyen (hely, fény, ki mit csinál), amelyen a hibás tárgy vagy épület egyáltalán nem szerepel." : ""}\nA jelenetek:\n${scenes.map((s) => `${s.n}. „${s.say}”${s.label ? ` (felirat: ${s.label})` : ""}`).join("\n")}`;
