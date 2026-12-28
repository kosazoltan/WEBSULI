/**
 * Előfizetés F16 (docs/specs/2026-12-28-elofizetes-f16-szamlazzhu.md) — a Számlázz.hu bekötése (Számla Agent, docs.szamlazz.hu).
 * A hiba csak a kódot viszi tovább: a szolgáltató szövegében vevőadat lehet, a kérésben ott a kulcs.
 */
import { DOMParser } from "@xmldom/xmldom";
import { isSubscriptionProduct, PRODUCTS, type ProductCode, type VatSetting } from "@shared/billing";
import { PROVIDER } from "@shared/legal";
import { InvoicerError, type DocumentDraft, type Invoicer, type IssuedDocument } from "./documents";

const ENDPOINT = "https://www.szamlazz.hu/szamla/", TIMEOUT_MS = 20_000;
/** Ismétléssel nem javul: hibás XML vagy összeg, már használt rendelésszám. Minden más kód átmeneti. */
const PERMANENT = new Set(["57", "71", "152", "259", "260", "261", "262", "263", "264"]);
const NOT_FOUND = "7";

type Node = readonly [tag: string, value: string | number | boolean | readonly Node[]];

// Az XML 1.0-ban tiltott vezérlőkarakterek kimaradnak.
// eslint-disable-next-line no-control-regex
const escape = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const render = (nodes: readonly Node[]): string => nodes.map(([tag, value]) => `<${tag}>${Array.isArray(value) ? render(value as readonly Node[]) : escape(String(value))}</${tag}>`).join("");
const xml = (root: string, nodes: readonly Node[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.szamlazz.hu/${root}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${render(nodes)}</${root}>`;

const BUDAPEST = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" });
const day = (at: Date) => BUDAPEST.format(at);

/** Bruttó árból, egész forintra (a szolgáltató lakossági kerekítési szabálya szerint). */
export function vatSplit(grossHuf: number, vat: VatSetting): { net: number; tax: number } {
  const tax = vat === "AAM" ? 0 : Math.round((grossHuf * Number(vat)) / (100 + Number(vat)));
  return { net: grossHuf - tax, tax };
}

export function itemName(product: ProductCode | null): string {
  if (!product) return "WebSuli szolgáltatás";
  if (!isSubscriptionProduct(product)) return `WebSuli saját tananyag, ${(PRODUCTS[product] as { materials: number }).materials} darab`;
  return `WebSuli ${PRODUCTS[product].tier === "vip" ? "VIP" : "Alap"} előfizetés, ${PRODUCTS[product].months === 12 ? "éves" : "havi"}`;
}

function invoiceXml(agentKey: string, prefix: string | null, draft: DocumentDraft, now: Date): string {
  const today = day(now), { net, tax } = vatSplit(draft.grossHuf, draft.vat), { buyer } = draft;
  const subscription = draft.product !== null && isSubscriptionProduct(draft.product);
  return xml("xmlszamla", [
    ["beallitasok", [["szamlaagentkulcs", agentKey], ["eszamla", true], ["szamlaLetoltes", false], ["valaszVerzio", 1], ["szamlaKulsoAzon", draft.reference]]],
    ["fejlec", [
      ["keltDatum", today], ["teljesitesDatum", subscription ? today : day(draft.paidAt)], ["fizetesiHataridoDatum", today], ["fizmod", "bankkártya"], ["penznem", "HUF"], ["szamlaNyelve", "hu"],
      ["megjegyzes", "Bankkártyával kifizetve, további teendő nincs."], ["rendelesSzam", draft.reference], ...(prefix ? [["szamlaszamElotag", prefix] as const] : []), ["fizetve", true],
    ]],
    ["elado", [["emailReplyto", PROVIDER.email], ["emailTargy", "WebSuli számla"], ["emailSzoveg", "Köszönjük a befizetést! Csatolva küldjük a számlát."]]],
    ["vevo", [
      ["nev", buyer.name], ["orszag", "Magyarország"], ["irsz", buyer.postalCode], ["telepules", buyer.city], ["cim", buyer.address], ["email", draft.email ?? ""], ["sendEmail", draft.email !== null], ["adoalany", -1],
    ]],
    ["tetelek", [["tetel", [
      ["megnevezes", itemName(draft.product)], ["mennyiseg", 1], ["mennyisegiEgyseg", "db"], ["nettoEgysegar", net], ["afakulcs", draft.vat], ["nettoErtek", net], ["afaErtek", tax], ["bruttoErtek", draft.grossHuf],
      ["megjegyzes", subscription && draft.periodStart && draft.periodEnd ? `Időszak: ${day(draft.periodStart)} – ${day(draft.periodEnd)}` : ""],
    ]]]],
  ]);
}

function stornoXml(agentKey: string, draft: DocumentDraft, now: Date): string {
  if (!draft.original) throw new InvoicerError("NO_ORIGINAL", true);
  return xml("xmlszamlast", [
    ["beallitasok", [["szamlaagentkulcs", agentKey], ["eszamla", true], ["szamlaLetoltes", false], ["valaszVerzio", 1], ["szamlaKulsoAzon", draft.reference]]],
    ["fejlec", [["szamlaszam", draft.original.number], ["keltDatum", day(now)], ["megjegyzes", "A teljes összeget visszatérítettük."]]],
    ["elado", [["emailReplyto", PROVIDER.email], ["emailTargy", "WebSuli sztornó számla"], ["emailSzoveg", "A befizetett összeget visszatérítettük. Csatolva küldjük a sztornó számlát."]]],
    ...(draft.email ? [["vevo", [["email", draft.email]]] as const] : []),
  ]);
}

/** Az első ilyen nevű elem szövege egy szülőn belül; az útvonal lépésenként szűkít. */
function pick(body: string, ...path: string[]): string | null {
  try {
    let at: { getElementsByTagName(tag: string): ArrayLike<{ textContent: string | null }> } = new DOMParser({ onError: () => undefined }).parseFromString(body, "text/xml") as never;
    for (const tag of path) {
      const next = at.getElementsByTagName(tag)[0];
      if (!next) return null;
      at = next as never;
    }
    return (at as unknown as { textContent: string | null }).textContent?.trim() || null;
  } catch { return null; }
}

/** Az összeg ezres tagolás nélkül, tizedesponttal jön; a sztornóé negatív. */
const amount = (text: string | null): number => (text && /^-?\d+(?:\.\d+)?$/.test(text.trim()) ? Math.abs(Number(text)) : NaN);

export function createSzamlazzInvoicer(opts: { agentKey: string; prefix?: string | null; fetch?: typeof fetch; now?: () => Date }): Invoicer {
  const send = opts.fetch ?? fetch, now = opts.now ?? (() => new Date());

  /** Siker: a fejlécek és a törzs; hiba: `InvoicerError` a szolgáltató kódjával. */
  async function call(field: string, document: string): Promise<{ headers: Headers; body: string }> {
    const form = new FormData();
    form.append(field, new Blob([document], { type: "text/xml" }), "keres.xml");
    let status: number, headers: Headers, body: string;
    try {
      const res = await send(ENDPOINT, { method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
      ({ status, headers } = res);
      body = await res.text();
    } catch { throw new InvoicerError("NETWORK", false); }
    const refused = /^\s*<\?xml|^\s*<xmlszamlavalasz/.test(body) && pick(body, "sikeres") === "false";
    const code = headers.get("szlahu_error_code")?.trim() || (refused ? pick(body, "hibakod") : null);
    if (code) throw new InvoicerError(/^\d{1,6}$/.test(code) ? `SZAMLAZZ_${code}` : "SZAMLAZZ", PERMANENT.has(code));
    if (refused || headers.get("szlahu_error") || body.trimStart().startsWith("[ERR]")) throw new InvoicerError("SZAMLAZZ", false);
    if (status < 200 || status >= 300) throw new InvoicerError(`HTTP_${status}`, false);
    return { headers, body };
  }

  return {
    name: "szamlazz.hu",
    async find(reference: string): Promise<IssuedDocument | null> {
      let body: string;
      try {
        ({ body } = await call("action-szamla_agent_xml", xml("xmlszamlaxml", [["szamlaagentkulcs", opts.agentKey], ["pdf", false], ["szamlaKulsoAzon", reference]])));
      } catch (error) {
        if (error instanceof InvoicerError && error.code === `SZAMLAZZ_${NOT_FOUND}`) return null;
        throw error;
      }
      const number = pick(body, "alap", "szamlaszam"), grossHuf = amount(pick(body, "osszegek", "totalossz", "brutto"));
      // Értelmezhetetlen válasznál nem állítunk ki újat: a következő futás újra keres.
      if (!number || Number.isNaN(grossHuf)) throw new InvoicerError("BAD_RESPONSE", false);
      return { number, providerId: number, grossHuf };
    },
    async issue(draft: DocumentDraft): Promise<IssuedDocument> {
      const { headers } = draft.kind === "invoice"
        ? await call("action-xmlagentxmlfile", invoiceXml(opts.agentKey, opts.prefix ?? null, draft, now()))
        : await call("action-szamla_agent_st", stornoXml(opts.agentKey, draft, now()));
      let number: string | null = null;
      try { number = decodeURIComponent((headers.get("szlahu_szamlaszam") ?? "").replace(/\+/g, " ")).trim() || null; } catch { /* értelmezhetetlen szám */ }
      const grossHuf = amount(headers.get("szlahu_bruttovegosszeg"));
      // A bizonylat elkészülhetett: a következő futás a saját azonosítónkkal megtalálja.
      if (!number || Number.isNaN(grossHuf)) throw new InvoicerError("BAD_RESPONSE", false);
      return { number, providerId: number, grossHuf };
    },
  };
}
