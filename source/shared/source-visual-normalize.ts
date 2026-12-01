/**
 * TGM S3a-2a (docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md „S3a”, vak J4 + tt J5; terv:
 * docs/specs/2026-12-01-tgm-s3a2a-forrasabra-normalizalas.md): a forrás-ábrák paramétereinek determinisztikus normalizálása a
 * séma ELŐTT — a leltár (`shared/source-visuals.ts`) és a blokk (`dropUndrawableSourceVisuals`) ugyanazt futtatja. Csak alakot
 * javít, tartalmat nem talál ki és nem vág: szám → szöveg, `null` cella → üres, a fejlécnél rövidebb sor üres cellákkal kitöltve,
 * üres opcionális mező és ismeretlen kulcs elhagyva, a hosszú tábla több blokkra bontva. Ami ezután is hibás, az kiesik.
 * Függőség nélküli modul (a `lesson-visual-params.ts` innen veszi a sorkorlátot — körkörös import nincs).
 */

/** Egy táblázat-blokk legfeljebb ennyi sor; a hosszabb forrástábla több, azonos tételre hivatkozó blokkra bomlik. */
export const SOURCE_TABLE_BLOCK_ROWS = 20;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown): unknown => (typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "boolean" ? String(v) : v);
const emptyText = (v: unknown) => typeof v === "string" && v.trim() === "";

/** Ismert kulcsok fajtánként (a blokk-séma `.strict()` mezői); a többi kulcs elhagyandó. */
const KEYS: Record<string, readonly string[]> = {
  table: ["caption", "headers", "rows", "headerTones"],
  ruleBox: ["tone", "heading", "items"],
  compareCards: ["cards"],
};
const CARD_KEYS = ["title", "tone", "lines", "example"] as const;
const OPTIONAL_TEXT: Record<string, readonly string[]> = { table: ["caption"], ruleBox: ["heading"] };

export type NormalizeResult<T> = { params: T; fixes: string[] };

/**
 * Táblázat-adat (leltár `data` és blokk `params` közös része): szám / logikai fejléc és cella → szöveg, `null` / hiányzó cella → üres,
 * a fejlécnél rövidebb sor kitöltve, üres `headerTones` elhagyva. A fejlécnél HOSSZABB sor nem vágható (adatvesztés) — marad, a séma ítél.
 */
export function normalizeTableData<T>(data: T): NormalizeResult<T> {
  if (!isObj(data)) return { params: data, fixes: [] };
  const fixes: string[] = [];
  const out: Obj = { ...data };
  if (Array.isArray(data.headers)) {
    const headers = data.headers.map(asText);
    if (headers.some((h, i) => h !== (data.headers as unknown[])[i])) { out.headers = headers; fixes.push("szám fejléc szövegként"); }
  }
  const width = Array.isArray(out.headers) ? (out.headers as unknown[]).length : 0;
  if (Array.isArray(data.rows)) {
    let cells = 0, padded = 0;
    const rows = data.rows.map((row) => {
      if (!Array.isArray(row)) return row;
      const fixed = row.map((cell) => { const v = cell === null || cell === undefined ? "" : asText(cell); if (v !== cell) cells++; return v; });
      if (width > 0 && fixed.length < width) { padded++; return [...fixed, ...Array.from({ length: width - fixed.length }, () => "")]; }
      return fixed;
    });
    if (cells || padded) {
      out.rows = rows;
      if (cells) fixes.push(`${cells} szám / üres cella szövegként`);
      if (padded) fixes.push(`${padded} rövid sor kitöltve`);
    }
  }
  if (Array.isArray(data.headerTones) && data.headerTones.length === 0) { delete out.headerTones; fixes.push("üres headerTones elhagyva"); }
  return fixes.length ? { params: out as T, fixes } : { params: data, fixes: [] };
}

/** A `table` / `ruleBox` / `compareCards` blokk-paraméterei normalizálva; más fajta és nem objektum paraméter érintetlen. */
export function normalizeSourceVisualParams<T>(kind: string, params: T): NormalizeResult<T> {
  const keys = KEYS[kind];
  if (!keys || !isObj(params)) return { params, fixes: [] };
  const fixes: string[] = [];
  let out: Obj = { ...params };
  const extra = Object.keys(out).filter((k) => !keys.includes(k));
  if (extra.length) { for (const k of extra) delete out[k]; fixes.push(`ismeretlen kulcs elhagyva: ${extra.join(", ").slice(0, 80)}`); }
  for (const k of OPTIONAL_TEXT[kind] ?? []) if (emptyText(out[k])) { delete out[k]; fixes.push(`üres ${k} elhagyva`); }
  if (kind === "table") {
    const t = normalizeTableData(out);
    out = t.params; fixes.push(...t.fixes);
  } else if (kind === "ruleBox" && Array.isArray(out.items)) {
    const items = out.items.map(asText);
    if (items.some((x, i) => x !== (out.items as unknown[])[i])) { out.items = items; fixes.push("szám pont szövegként"); }
  } else if (kind === "compareCards" && Array.isArray(out.cards)) {
    let changed = false;
    const cards = out.cards.map((card) => {
      if (!isObj(card)) return card;
      const c: Obj = { ...card };
      const unknownKeys = Object.keys(c).filter((k) => !(CARD_KEYS as readonly string[]).includes(k));
      for (const k of unknownKeys) delete c[k];
      if (emptyText(c.example)) delete c.example;
      const title = asText(c.title);
      if (title !== c.title) c.title = title;
      if (Array.isArray(c.lines)) { const lines = c.lines.map(asText); if (lines.some((x, i) => x !== (c.lines as unknown[])[i])) c.lines = lines; }
      const same = Object.keys(card).length === Object.keys(c).length && Object.keys(c).every((k) => c[k] === card[k]);
      if (!same) changed = true;
      return same ? card : c;
    });
    if (changed) { out.cards = cards; fixes.push("kártya: üres példa / ismeretlen kulcs elhagyva, szám szövegként"); }
  }
  return fixes.length ? { params: out as T, fixes } : { params, fixes: [] };
}

const blankRow = (row: unknown) => Array.isArray(row) && row.every((cell) => typeof cell === "string" && cell.trim() === "");

/**
 * A `SOURCE_TABLE_BLOCK_ROWS`-nál hosszabb tábla egymást követő, azonos fejlécű darabokra; rövidebbnél egyelemű lista (ugyanaz).
 * Review #740: a csupa üres sorokból álló darab (pl. a 21. üres sor) nem lesz külön, üres folytatás-blokk — tartalmat nem hordoz.
 */
export function splitSourceTable<T>(params: T): T[] {
  if (!isObj(params) || !Array.isArray(params.rows) || params.rows.length <= SOURCE_TABLE_BLOCK_ROWS) return [params];
  const rows = params.rows as unknown[];
  const parts: T[] = [];
  for (let at = 0; at < rows.length; at += SOURCE_TABLE_BLOCK_ROWS) {
    const chunk = rows.slice(at, at + SOURCE_TABLE_BLOCK_ROWS);
    if (parts.length && chunk.every(blankRow)) continue;
    parts.push({ ...params, rows: chunk } as T);
  }
  return parts;
}
