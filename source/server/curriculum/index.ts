import tanmenet from "../data/tanmenet-2020.json";
import nyelvi from "../data/nyelvi-tanmenet.json";
import { buildIndex, matchMaterial, subjectOfMaterial, type CurriculumIndex, type CurriculumMatch, type TanmenetData } from "./match";
import { hintsFromHtml, hintsFromLesson } from "./hints";
import { getHtmlFilesCache } from "../cache/HtmlFilesCache";
import { storedSubjectKey } from "./stored-subject";
import { applySubjectOverride } from "./subject-override";

/**
 * A NAT 2020 mintatanmenet-index (docs/specs/2026-10-17-tanmenet-rendezes.md): egyszer épül, a listához anyagonként pozíciót ad.
 * A kliens ebből rendez a mai naphoz képest; a pozíció dátumfüggetlen, ezért a lista-gyorsítótárral együtt tárolható.
 * Kiegészítés (docs/specs/2026-10-18-tanmenet-kiegeszites.md): ha a cím nem elég, a tartalom címsorai / kulcsfogalmai döntenek.
 */
let index: CurriculumIndex | null = null;
/** A NAT 2020 mintatanmenetek + az iskolai nyelvi tanmenetek (angol, francia — nincs hivatalos OH-tanmenet). */
export const curriculumData = (): TanmenetData => ({ about: "NAT 2020 + iskolai nyelvi tanmenetek", plans: [...(tanmenet as TanmenetData).plans, ...(nyelvi as TanmenetData).plans] });
const getIndex = () => (index ??= buildIndex(curriculumData()));

export type CurriculumHint = { pos: number; label: string };
/** `subjectOverride`: the stored admin override (ADMIN-TARGY-FELULIRAS) — key, `egyeb`, or null/absent (automatic). */
type Item = { id: string; title: string; classroom: number; contentType?: string | null; subjectOverride?: string | null };
/** Tartalombetöltő: anyag-azonosító → nyers tartalom (HTML) vagy a publikált lecke JSON-ja. */
export type ContentLoader = (items: readonly Item[]) => Promise<Map<string, { html?: string; lesson?: unknown }>>;
/** Stored subject loader (KARTYA-TARGY-FORRAS): material id → the latest published lesson's stored subject text (or null). */
export type StoredSubjectLoader = (items: readonly Item[]) => Promise<Map<string, string | null>>;

const round = (m: CurriculumMatch) => ({ pos: Math.round(m.pos * 1000) / 1000, label: m.label });

const matchOf = (file: { title: string; classroom: number; hints?: readonly string[]; subject?: string | null }) => matchMaterial(file, getIndex());

export function curriculumOf(file: { title: string; classroom: number; hints?: readonly string[] }): CurriculumHint | null {
  const m = matchOf(file);
  return m ? round(m) : null;
}

/** A tartalomjelzők memóriája (anyag + cím + évfolyam szerint); a lista-gyorsítótár bármely invalidálásakor ürül. */
const hintMemo = new Map<string, readonly string[]>();
const memoKey = (f: Item) => `${f.id}|${f.title}|${f.classroom}`;
export function clearCurriculumHints(): void {
  hintMemo.clear();
}
// Review #284: minden lista-invalidálás (Studio-publikálás, javítás alkalmazása, admin-műveletek) üríti — nem csak a routes.ts segédje.
getHtmlFilesCache().onInvalidate(clearCurriculumHints);

/**
 * A lista minden eleméhez hozzáadja a `curriculum` és a `subject` (tantárgy-kulcs vagy null; docs/specs/2026-11-03-fooldal-nezetek.md) mezőt. A cím alapján nem illeszthető (évfolyammal rendelkező) anyagok tartalmát
 * egyszer olvassa be (`load`), és a címsorokból / kulcsfogalmakból próbál illeszteni. Hiba esetén null — a lista nem állhat meg.
 * KARTYA-TARGY-FORRAS (docs/specs/2026-12-06-kartya-targy-forras.md): if `loadSubjects` gives a stored lesson subject with a key
 * (NAT grade bands, exceptions: `stored-subject.ts`), it decides the subject; the title / content guess is only the fallback. When
 * the stored subject changes the subject, the curriculum is re-matched within it; otherwise the output is exactly the guess.
 */
export async function withCurriculum<T extends Item>(
  files: T[],
  load?: ContentLoader,
  loadSubjects?: StoredSubjectLoader,
): Promise<Array<T & { curriculum: CurriculumHint | null; subject: string | null }>> {
  let storedText = new Map<string, string | null>();
  if (loadSubjects && files.length) {
    try { storedText = await loadSubjects(files); } catch { /* without stored subjects the title guess decides */ }
  }
  const stored = files.map(f => storedSubjectKey(f, storedText.get(f.id)));
  const first = files.map(f => {
    try { return matchOf(f); } catch { return null; }
  });
  if (load) {
    // A stored subject that contradicts the title match needs the content hints for the re-match as well.
    const missing = files.filter((f, i) => (!first[i] || (stored[i] && first[i]?.subject !== stored[i])) && f.classroom > 0 && !hintMemo.has(memoKey(f)));
    if (missing.length) {
      try {
        const contents = await load(missing);
        for (const f of missing) {
          const c = contents.get(f.id);
          hintMemo.set(memoKey(f), c?.lesson ? hintsFromLesson(c.lesson) : c?.html ? hintsFromHtml(c.html) : []);
        }
      } catch { /* a tartalom nélkül is kiszolgálható a lista (cím szerinti illesztés) */ }
    }
  }
  return files.map((f, i) => {
    const hints = first[i] ? undefined : hintMemo.get(memoKey(f));
    let match: CurriculumMatch | null = first[i];
    if (!match && hints?.length) {
      try { match = matchOf({ ...f, hints }); } catch { match = null; }
    }
    let subject: string | null = null;
    try { subject = subjectOfMaterial({ ...f, hints }, getIndex(), match); } catch { /* tantárgy nélkül is kiszolgálható („Egyéb”) */ }
    const known = stored[i];
    if (known && known !== subject) {
      subject = known;
      try { match = matchOf({ ...f, hints: hintMemo.get(memoKey(f)), subject: known }); } catch { match = null; }
    }
    // ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): the stored admin override decides last.
    ({ subject, match } = applySubjectOverride(f.subjectOverride, subject, match));
    return { ...f, curriculum: match ? round(match) : null, subject };
  });
}
