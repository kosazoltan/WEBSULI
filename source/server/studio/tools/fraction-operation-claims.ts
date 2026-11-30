/**
 * P-029-TABLA-ARITMETIKA (terv: docs/specs/2026-11-30-p029-tabla-aritmetika.md): törtbővítés / -egyszerűsítés állításainak gépi
 * ellenőrzése. Mérve (S10, törtek-forrás): a „3/4 bővítve 3-mal: 9/16” táblázathiba (helyesen 9/12) szó szerint a lecke
 * tananyagába került — a `falseArithmeticClaims` csak `kifejezés = érték` alakot lát, a „k-val: c/d” szerkezetet, a
 * táblázatsort és a fejléces táblázatot nem. Itt: szöveg (tagmondatonként, kulcsszóval), `a/b | ×k | c/d` sor, fejléces
 * táblázat (szöveges `|`, HTML `<table>`, lecke táblázat-blokk) és a forrás csupa-tört táblázatsora.
 * Szerveroldali modul (a kliens nem tölti be).
 */

type Mode = "expand" | "reduce" | "either";
type Frac = { a: number; b: number; start: number; end: number; text: string };

const FRAC_SRC = String.raw`(\d{1,6})\s*\/\s*(\d{1,6})(?![\d/]|[.,]\d)`;
const FRAC_RE = new RegExp(String.raw`(?<![\d/.,])${FRAC_SRC}`, "gu");
const NUMBER_WORDS: Record<string, number> = { kettővel: 2, hárommal: 3, néggyel: 4, öttel: 5, hattal: 6, héttel: 7, nyolccal: 8, kilenccel: 9, tízzel: 10 };
/** Magyar eszközhatározó rag a szám után: 2-vel, 3-mal, 4-gyel, 5-tel, 8-cal, 10-zel, 20-szal, 100-zal, 1000-rel; vagy számnév. */
const K_SRC = String.raw`(?:(?<![\d/.,])(\d{1,4})\s*-\s*[a-z]{0,2}[ae]l|(${Object.keys(NUMBER_WORDS).join("|")}))(?!\p{L})`;
const K_RE = new RegExp(K_SRC, "iu");
const ITEM_RE = new RegExp(
  String.raw`${K_SRC}\s*(?:(?:bővítve|egyszerűsítve|bővítjük|egyszerűsítjük)\s*)?[:=→,]?\s*(?:(?:kapjuk|kapunk|lesz|azaz|vagyis|így|ez|az)\s*[:=→,]?\s*){0,2}(?<![\d/.,])${FRAC_SRC}`,
  "giu",
);
const TRIGGER = /bővít|egyszerűsít|alakj|egyenlő|egyenértékű/iu;
/**
 * Címkézett negatív példa (review #716): a forrás-helyesbítés KÉRI, hogy a hibás alakot „Gyakori hiba:” jelöléssel mutassa be a
 * lecke — az ilyen tagmondat és közvetlen szomszédja nem állítás.
 */
const SEQUENCE = /(?<!\p{L})(?:majd|aztán|azután|ezután|utána|ismét|újra)(?!\p{L})/iu;
const NEGATIVE_EXAMPLE = /gyakori hiba|(?<!\p{L})(?:hibás|hibásan|téves|tévesen|helytelen|helytelenül|rossz|nem helyes|nem igaz|tévedés)(?!\p{L})/iu;
const OP_CELL = /^([×x·*]|[:÷])\s*(\d{1,4})$/u;

const kOf = (m: RegExpMatchArray | RegExpExecArray, digitIdx: number): number => (m[digitIdx] ? Number(m[digitIdx]) : NUMBER_WORDS[m[digitIdx + 1].toLowerCase()]);

function fractionsIn(text: string): Frac[] {
  return [...text.matchAll(FRAC_RE)].map((m) => ({ a: Number(m[1]), b: Number(m[2]), start: m.index!, end: m.index! + m[0].length, text: `${m[1]}/${m[2]}` }));
}

function cellFraction(cell: string): { a: number; b: number } | null {
  const m = cell.trim().match(/^(\d{1,6})\s*\/\s*(\d{1,6})$/u);
  return m && Number(m[2]) > 0 ? { a: Number(m[1]), b: Number(m[2]) } : null;
}

const expands = (base: { a: number; b: number }, k: number, c: number, d: number) => c === base.a * k && d === base.b * k;
const reduces = (base: { a: number; b: number }, k: number, c: number, d: number) => c * k === base.a && d * k === base.b;
function holds(mode: Mode, base: { a: number; b: number }, k: number, c: number, d: number): boolean {
  return (mode !== "reduce" && expands(base, k, c, d)) || (mode !== "expand" && reduces(base, k, c, d));
}
function expectedOf(mode: Mode, base: { a: number; b: number }, k: number, c: number): string {
  const divisible = base.a % k === 0 && base.b % k === 0;
  if (mode === "reduce" || (mode === "either" && divisible && c < base.a)) return divisible ? `${base.a / k}/${base.b / k}` : `${base.a}/${base.b} nem osztható ${k}-val`;
  return `${base.a * k}/${base.b * k}`;
}
function modeOf(text: string, fallback: Mode = "either"): Mode {
  const up = /bővít/iu.test(text), down = /egyszerűsít/iu.test(text);
  return up && !down ? "expand" : down && !up ? "reduce" : fallback;
}

/** Tagmondat: „A 3/4 alakjai: 2-vel: 6/8; 3-mal: 9/16”, „3/4 bővítve 3-mal: 9/16”, „12/16 egyszerűsítve 4-gyel: 3/4”. */
function clauseClaims(clause: string): string[] {
  if (!TRIGGER.test(clause)) return [];
  const mode = modeOf(clause);
  const items = [...clause.matchAll(ITEM_RE)].map((m) => {
    const fracText = m[0].slice(m[0].search(/\d+\s*\/\s*\d+\s*$/u));
    return { k: kOf(m, 1), kText: m[0].match(K_RE)![0], c: Number(m[3]), d: Number(m[4]), start: m.index!, fracStart: m.index! + m[0].length - fracText.length };
  }).filter((it) => it.k > 0 && it.d > 0);
  if (!items.length) return [];
  // Review #716: a lépéssorban („3/4-et bővítjük 3-mal: 9/12, majd egyszerűsítjük 3-mal: 3/4”) az előző lépés eredménye is alaptört —
  // de CSAK lépéssorban (majd / aztán / ezután …): a párhuzamos felsorolásban („1/2 alakjai: 2-vel 2/4, 3-mal 6/12”) a korábbi
  // tétel eredménye nem alap, különben a hibás szorzó átjutna.
  const itemFracStarts = new Set(items.map((x) => x.fracStart));
  const sequential = SEQUENCE.test(clause);
  const fracs = fractionsIn(clause).filter((f) => f.b > 0 && (sequential || !itemFracStarts.has(f.start)));
  const out: string[] = [];
  for (const it of items) {
    const bases = fracs.filter((f) => f.end <= it.start);
    if (!bases.length) continue;
    if (bases.some((base) => holds(mode, base, it.k, it.c, it.d))) continue;
    // Több alaptörtes mondat („a 2/3-ot 4-gyel, majd a 3/4-et 3-mal: 8/12 és 9/12”): az értékegyezés elég — nem riasztunk hamisan.
    if (bases.length > 1 && bases.some((base) => base.a * it.d === base.b * it.c)) continue;
    // Az üzenet alaptörtje a legközelebbi NEM-eredmény tört (a lista alapja: „A 3/4 alakjai: 2-vel: 6/8; 3-mal: 9/16”).
    const base = bases.filter((f) => !itemFracStarts.has(f.start)).at(-1) ?? bases[bases.length - 1];
    const label = mode === "reduce" ? "egyszerűsítve" : mode === "expand" ? "bővítve" : base.a % it.k === 0 && base.b % it.k === 0 && it.c < base.a ? "egyszerűsítve" : "bővítve";
    out.push(`${base.text} ${label} ${it.kText.replace(/\s+/g, "")}: ${it.c}/${it.d} (helyesen: ${expectedOf(mode, base, it.k, it.c)})`);
  }
  return out;
}

/** `a/b | ×k | c/d` (× x · * bővítés, : ÷ egyszerűsítés) egy táblázatsorban. */
function opRowClaims(cells: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 2 < cells.length; i++) {
    const base = cellFraction(cells[i]), op = cells[i + 1].trim().match(OP_CELL), res = cellFraction(cells[i + 2]);
    if (!base || !op || !res) continue;
    const k = Number(op[2]);
    const mode: Mode = /[:÷]/u.test(op[1]) ? "reduce" : "expand";
    if (k > 0 && !holds(mode, base, k, res.a, res.b)) out.push(`${base.a}/${base.b} ${op[1]}${k}: ${res.a}/${res.b} (helyesen: ${expectedOf(mode, base, k, res.a)})`);
  }
  return out;
}

/** Oszlop-szorzó a fejlécből: „bővítve 3-mal”, „3-mal”, „×3”, „:4”. */
function columnOp(header: string): { k: number; mode: Mode; label: string } | null {
  const h = header.trim();
  const op = h.match(OP_CELL);
  if (op) return { k: Number(op[2]), mode: /[:÷]/u.test(op[1]) ? "reduce" : "expand", label: `${op[1]}${op[2]}` };
  const m = h.match(K_RE);
  if (!m) return null;
  const k = kOf(m, 1);
  const mode = modeOf(h);
  return k > 0 ? { k, mode, label: /bővít|egyszerűsít/iu.test(h) ? h.replace(/\s+/g, " ") : `${mode === "reduce" ? "egyszerűsítve" : "bővítve"} ${m[0]}` } : null;
}

/**
 * Fejléces táblázat: az oszlop szorzója a fejlécből, a sor alaptörtje az első szorzó nélküli oszlop törtje. Csak a fejlécben
 * szorzót jelölő oszlop cellája ellenőrzött — más táblázat (név | pont) nem.
 */
export function fractionTableClaims(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string[] {
  const ops = headers.map((h) => columnOp(String(h ?? "")));
  if (!ops.some(Boolean)) return [];
  const out: string[] = [];
  for (const row of rows) {
    const baseIdx = row.findIndex((cell, i) => !ops[i] && cellFraction(String(cell ?? "")));
    if (baseIdx < 0) continue;
    const base = cellFraction(String(row[baseIdx]))!;
    row.forEach((cell, i) => {
      const op = ops[i];
      const res = op ? cellFraction(String(cell ?? "")) : null;
      if (!op || !res || op.k <= 0) return;
      if (!holds(op.mode, base, op.k, res.a, res.b)) out.push(`${base.a}/${base.b} ${op.label}: ${res.a}/${res.b} (helyesen: ${expectedOf(op.mode, base, op.k, res.a)})`);
    });
  }
  return out;
}

const splitCells = (line: string): string[] => {
  const cells = line.split("|").map((c) => c.trim());
  while (cells.length && cells[0] === "") cells.shift();
  while (cells.length && cells[cells.length - 1] === "") cells.pop();
  return cells;
};

/** `|`-os szövegtáblázat (egymást követő sorok): soronkénti `×k` cellák + fejléces oszlop-szorzók. */
function pipeBlockClaims(lines: string[]): string[] {
  const rows = lines.filter((l) => !/^[\s|:-]+$/u.test(l)).map(splitCells).filter((r) => r.length);
  const out = rows.flatMap(opRowClaims);
  const [header, ...body] = rows;
  if (header && !header.some((c) => cellFraction(c)) && body.length) out.push(...fractionTableClaims(header, body));
  return out;
}

/** Minden hibás törtbővítés / -egyszerűsítés a szövegben (tagmondat, `|`-sor, `|`-táblázat), „… (helyesen: x)” alakban. */
export function fractionOperationClaims(text: string): string[] {
  if (!text || !/\d\s*\/\s*\d/u.test(text)) return [];
  const out: string[] = [];
  const lines = text.split(/\r?\n/u);
  let block: string[] = [];
  const flush = () => { if (block.length) out.push(...pipeBlockClaims(block)); block = []; };
  for (const line of lines) {
    if (line.includes("|")) { block.push(line); continue; }
    flush();
    const clauses = line.split(/(?<=[.!?])\s+/u);
    clauses.forEach((clause, i) => {
      if ([clauses[i - 1], clause, clauses[i + 1]].some((c) => c !== undefined && NEGATIVE_EXAMPLE.test(c))) return;
      out.push(...clauseClaims(clause));
    });
  }
  flush();
  return [...new Set(out)];
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };

/** HTML-tartalom (lecke, javított lecke): a `<table>` sorai `|`-sorokká, a blokkelemek sortöréssé alakítva. */
export function htmlFractionOperationClaims(html: string): string[] {
  if (!html) return [];
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/giu, " ")
    // Review #716: a HTML-ben a forrássortörés nem jelent semmit — a külön sorba írt cellák is egy táblázatsorhoz tartoznak.
    .replace(/\s+/gu, " ")
    .replace(/<tr\b[^>]*>/giu, "\n")
    .replace(/<\/t[hd]>/giu, " | ")
    .replace(/<br\s*\/?>|<\/(?:p|div|h[1-6]|li|tr|table|caption|section|ul|ol)>/giu, "\n")
    .replace(/<[^>]+>/gu, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/giu, (whole, ent: string) => {
      if (ent[0] === "#") return String.fromCodePoint(ent[1].toLowerCase() === "x" ? parseInt(ent.slice(2), 16) : Number(ent.slice(1)));
      return ENTITIES[ent.toLowerCase()] ?? whole;
    })
    .replace(/\n[ \t]*(?=\n)/gu, "");
  return fractionOperationClaims(text);
}

/**
 * Egyfutás 3. állomás (tananyag): a fejezet tanító szövege (explain, example) és a táblázat-blokkok törtművelet-hibái.
 * A `check` / `try` blokkok szándékosan hibás opcióit nem nézzük (ld. `teachingTextOf`).
 */
export function lessonFractionOperationProblems(lesson: unknown): string[] {
  const sections = (lesson as { sections?: unknown })?.sections;
  if (!Array.isArray(sections)) return [];
  const out: string[] = [];
  sections.forEach((section, i) => {
    const s = section as { heading?: unknown; blocks?: unknown };
    if (!Array.isArray(s?.blocks)) return;
    const where = `${i + 1}. fejezet${typeof s.heading === "string" && s.heading ? ` (${s.heading})` : ""}`;
    for (const b of s.blocks as Array<Record<string, unknown>>) {
      const texts: string[] = [];
      if (b?.kind === "explain" && typeof b.text === "string") texts.push(b.text);
      if (b?.kind === "example") {
        for (const v of [b.problem, b.answer]) if (typeof v === "string") texts.push(v);
        if (Array.isArray(b.steps)) texts.push(...b.steps.filter((x): x is string => typeof x === "string"));
      }
      const claims = texts.flatMap(fractionOperationClaims);
      const p = b?.kind === "animate" ? (b.params as { headers?: unknown; rows?: unknown } | undefined) : undefined;
      if (p && Array.isArray(p.headers) && Array.isArray(p.rows)) {
        claims.push(...fractionTableClaims(p.headers.map(String), p.rows.filter(Array.isArray).map((r) => (r as unknown[]).map(String))));
      }
      for (const c of claims) out.push(`${where}: hibás törtművelet a tananyagban: ${c}`);
    }
  });
  return [...new Set(out)];
}

export type FractionRowClaim = { expression: string; written: string; expected: string };

/**
 * Forrás-helyesbítés: a fogalom idézete csupa-tört táblázatsor („3/4 | 6/8 | 9/16 | 12/16”), és a fogalom neve / meghatározása
 * bővítést, alakokat vagy egyenlő törteket említ → minden cella az első cellával egyenlő értékű kell legyen. A helyes alak a
 * hibás cella számlálójának (vagy nevezőjének) szorzójából: 9/16 → 9/12. A fejléc nélküli sor szorzóját nem ismerjük, így
 * csak értékeltérés hiba.
 */
export function fractionRowSourceClaim(quote: string | null | undefined, context: { term?: string | null; definition?: string | null }): FractionRowClaim | null {
  if (!quote || !quote.includes("|")) return null;
  if (!TRIGGER.test(`${context.term ?? ""} ${context.definition ?? ""}`)) return null;
  const cells = splitCells(quote);
  const fracs = cells.map(cellFraction);
  if (cells.length < 3 || fracs.some((f) => !f)) return null;
  const base = fracs[0]!;
  for (const f of fracs.slice(1) as Array<{ a: number; b: number }>) {
    if (base.a * f.b === base.b * f.a) continue;
    const expected = base.a > 0 && f.a % base.a === 0 ? `${f.a}/${base.b * (f.a / base.a)}` : f.b % base.b === 0 ? `${base.a * (f.b / base.b)}/${f.b}` : `${base.a}/${base.b} értékével egyenlő tört`;
    return { expression: `${base.a}/${base.b} ${f.a >= base.a ? "bővített" : "egyszerűsített"} alakja`, written: `${f.a}/${f.b}`, expected };
  }
  return null;
}
