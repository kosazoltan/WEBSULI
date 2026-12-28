/** Előfizetés F16 (docs/specs/2026-12-28-elofizetes-f16-szamlazzhu.md) Z1–Z6: a Számlázz.hu bekötése utánzott HTTP-vel. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DOMParser } from "@xmldom/xmldom";
import { PRODUCTS, type ProductCode } from "../shared/billing";
import { InvoicerError, type DocumentDraft } from "../server/billing/documents";

process.env.SESSION_SECRET ??= "billing-szamlazz-test-secret";
process.env.DATABASE_URL ??= "postgres://127.0.0.1:1/none";
const { createSzamlazzInvoicer, itemName, vatSplit } = await import("../server/billing/szamlazz");
const { connectedInvoicer, szamlazzConfig } = await import("../server/billing/config");

const KEY = "minta-agent-kulcs-".padEnd(42, "x"), REF = "7d0f1c1e-0000-4000-8000-000000000001";
const DRAFT: DocumentDraft = {
  reference: REF, kind: "invoice", buyer: { name: "Minta & <Szülő> \"Éva\"\u0007", country: "HU", postalCode: "7621", city: "Pécs", address: "Fő utca 1." }, email: "szulo@example.com", product: "alap_ho",
  periodStart: new Date("2027-01-02T10:00:00Z"), periodEnd: new Date("2027-02-02T10:00:00Z"), grossHuf: 2990, vat: "AAM", paidAt: new Date("2027-01-02T10:00:00Z"), original: null,
};
const DONE = { headers: { szlahu_szamlaszam: "WS-2027-1", szlahu_bruttovegosszeg: "2990" }, body: "xmlagentresponse=DONE;WS-2027-1" };
type Reply = { status?: number; headers?: Record<string, string>; body?: string } | Error;

function setup(reply: Reply, opts: { prefix?: string; now?: string } = {}) {
  const sent: { url: string; field: string; xml: string }[] = [];
  const invoicer = createSzamlazzInvoicer({
    agentKey: KEY, prefix: opts.prefix ?? null, now: () => new Date(opts.now ?? "2027-01-02T10:01:00Z"),
    fetch: (async (url: string, init: RequestInit) => {
      const [[field, file]] = [...(init.body as FormData).entries()] as [[string, File]];
      sent.push({ url, field, xml: await file.text() });
      if (reply instanceof Error) throw reply;
      return new Response(reply.body ?? "", { status: reply.status ?? 200, headers: reply.headers ?? {} });
    }) as unknown as typeof fetch,
  });
  return { invoicer, sent };
}
const parse = (xml: string) => new DOMParser({ onError: (level, message) => { throw new Error(`${level}: ${message}`); } }).parseFromString(xml, "text/xml").documentElement!;
type El = ReturnType<typeof parse>;
const children = (el: El) => [...Array.from(el.childNodes)].filter((n) => n.nodeType === 1) as unknown as El[];
const block = (root: El, name: string) => children(root).find((c) => c.localName === name)!;
const values = (el: El) => Object.fromEntries(children(el).map((c) => [c.localName!, c.textContent]));
const names = (el: El) => children(el).map((c) => c.localName);
const failure = async (work: Promise<unknown>) => { try { await work; } catch (e) { assert.ok(e instanceof InvoicerError); return e; } return assert.fail("nem dobott hibát"); };

describe("Előfizetés F16 — Számlázz.hu", () => {
  it("Z1: a számla kérése a szolgáltató elemsorrendjében, különleges karakterekkel is ép XML", async () => {
    const { invoicer, sent } = setup(DONE, { prefix: "WEBS" });
    assert.deepEqual(await invoicer.issue(DRAFT), { number: "WS-2027-1", providerId: "WS-2027-1", grossHuf: 2990 });
    assert.deepEqual([sent.length, sent[0]!.url, sent[0]!.field], [1, "https://www.szamlazz.hu/szamla/", "action-xmlagentxmlfile"]);
    const root = parse(sent[0]!.xml);
    assert.deepEqual([root.localName, root.namespaceURI, names(root)], ["xmlszamla", "http://www.szamlazz.hu/xmlszamla", ["beallitasok", "fejlec", "elado", "vevo", "tetelek"]]);
    assert.deepEqual(values(block(root, "beallitasok")), { szamlaagentkulcs: KEY, eszamla: "true", szamlaLetoltes: "false", valaszVerzio: "1", szamlaKulsoAzon: REF });
    const head = block(root, "fejlec");
    assert.deepEqual(names(head), ["keltDatum", "teljesitesDatum", "fizetesiHataridoDatum", "fizmod", "penznem", "szamlaNyelve", "megjegyzes", "rendelesSzam", "szamlaszamElotag", "fizetve"]);
    assert.deepEqual([values(head).rendelesSzam, values(head).szamlaszamElotag, values(head).fizetve, values(head).penznem], [REF, "WEBS", "true", "HUF"]);
    const buyer = block(root, "vevo");
    assert.deepEqual(names(buyer), ["nev", "orszag", "irsz", "telepules", "cim", "email", "sendEmail", "adoalany"]);
    assert.deepEqual(values(buyer), { nev: "Minta & <Szülő> \"Éva\"", orszag: "Magyarország", irsz: "7621", telepules: "Pécs", cim: "Fő utca 1.", email: "szulo@example.com", sendEmail: "true", adoalany: "-1" });
    const item = block(block(root, "tetelek"), "tetel");
    assert.deepEqual(names(item), ["megnevezes", "mennyiseg", "mennyisegiEgyseg", "nettoEgysegar", "afakulcs", "nettoErtek", "afaErtek", "bruttoErtek", "megjegyzes"]);
    assert.deepEqual([values(item).megnevezes, values(item).megjegyzes], ["WebSuli Alap előfizetés, havi", "Időszak: 2027-01-02 – 2027-02-02"]);
  });

  it("Z1: e-mail-cím nélkül nincs levélküldés, előtag nélkül nincs előtag", async () => {
    const { invoicer, sent } = setup(DONE);
    await invoicer.issue({ ...DRAFT, email: null });
    const root = parse(sent[0]!.xml);
    assert.equal(values(block(root, "vevo")).sendEmail, "false");
    assert.ok(!names(block(root, "fejlec")).includes("szamlaszamElotag"));
  });

  it("Z1: előfizetésnél a teljesítés a kiállítás napja, vásárlásnál a fizetésé, budapesti idő szerint", async () => {
    // 23:30 UTC télen már a következő nap Budapesten.
    const dates = async (draft: Partial<DocumentDraft>) => { const { invoicer, sent } = setup(DONE, { now: "2027-01-05T23:30:00Z" }); await invoicer.issue({ ...DRAFT, ...draft }); const v = values(block(parse(sent[0]!.xml), "fejlec")); return [v.keltDatum, v.teljesitesDatum]; };
    assert.deepEqual(await dates({}), ["2027-01-06", "2027-01-06"]);
    assert.deepEqual(await dates({ product: "sajat_1", periodStart: null, periodEnd: null }), ["2027-01-06", "2027-01-02"]);
  });

  it("Z2: minden árnál nettó + áfa = bruttó, egész forintban", async () => {
    assert.deepEqual([vatSplit(2990, "27"), vatSplit(2990, "AAM"), vatSplit(1500, "27")], [{ net: 2354, tax: 636 }, { net: 2990, tax: 0 }, { net: 1181, tax: 319 }]);
    for (const code of Object.keys(PRODUCTS) as ProductCode[]) for (const vat of ["27", "AAM"] as const) {
      const { invoicer, sent } = setup(DONE);
      await invoicer.issue({ ...DRAFT, product: code, grossHuf: PRODUCTS[code].huf, vat });
      const v = values(block(block(parse(sent[0]!.xml), "tetelek"), "tetel")), [unit, net, tax, gross] = [v.nettoEgysegar, v.nettoErtek, v.afaErtek, v.bruttoErtek].map(Number) as [number, number, number, number];
      assert.deepEqual([v.afakulcs, unit, net + tax, gross, Number.isInteger(net)], [vat, net, gross, PRODUCTS[code].huf, true], `${code} ${vat}`);
    }
    assert.deepEqual((Object.keys(PRODUCTS) as ProductCode[]).map(itemName), ["WebSuli Alap előfizetés, havi", "WebSuli Alap előfizetés, éves", "WebSuli VIP előfizetés, havi", "WebSuli VIP előfizetés, éves", "WebSuli saját tananyag, 1 darab", "WebSuli saját tananyag, 3 darab"]);
  });

  it("Z3: a sztornó az eredeti számlaszámra szól, a negatív végösszeg pozitívként jön vissza", async () => {
    const { invoicer, sent } = setup({ headers: { szlahu_szamlaszam: "WS%2F2027-2", szlahu_bruttovegosszeg: "-2990" } });
    const storno: DocumentDraft = { ...DRAFT, kind: "storno", original: { number: "WS-2027-1", providerId: "WS-2027-1" } };
    assert.deepEqual(await invoicer.issue(storno), { number: "WS/2027-2", providerId: "WS/2027-2", grossHuf: 2990 });
    assert.equal(sent[0]!.field, "action-szamla_agent_st");
    const root = parse(sent[0]!.xml);
    assert.deepEqual([root.localName, names(root), names(block(root, "fejlec"))], ["xmlszamlast", ["beallitasok", "fejlec", "elado", "vevo"], ["szamlaszam", "keltDatum", "megjegyzes"]]);
    assert.deepEqual([values(block(root, "fejlec")).szamlaszam, values(block(root, "beallitasok")).szamlaKulsoAzon], ["WS-2027-1", REF]);
    const missing = await failure(invoicer.issue({ ...storno, original: null }));
    assert.deepEqual([missing.code, missing.permanent, sent.length], ["NO_ORIGINAL", true, 1]);
  });

  it("Z4: keresés a saját azonosítónkkal: találat, nincs ilyen, értelmezhetetlen válasz", async () => {
    const found = (gross: string) => `<?xml version="1.0" encoding="UTF-8"?><szamla xmlns="http://www.szamlazz.hu/szamla"><szallito><nev>X</nev></szallito><alap><id>9</id><szamlaszam>WS-2027-1</szamlaszam><tipus>SZ</tipus></alap><tetelek><tetel><brutto>1</brutto></tetel></tetelek><osszegek><afakulcsossz><brutto>2</brutto></afakulcsossz><totalossz><netto>${gross}</netto><afa>0</afa><brutto>${gross}</brutto></totalossz></osszegek></szamla>`;
    const { invoicer, sent } = setup({ body: found("2990.0") });
    assert.deepEqual(await invoicer.find(REF), { number: "WS-2027-1", providerId: "WS-2027-1", grossHuf: 2990 });
    assert.deepEqual([sent[0]!.field, values(parse(sent[0]!.xml))], ["action-szamla_agent_xml", { szamlaagentkulcs: KEY, pdf: "false", szamlaKulsoAzon: REF }]);
    assert.equal((await setup({ body: found("-2990") }).invoicer.find(REF))!.grossHuf, 2990, "sztornó");
    const none = `<?xml version="1.0" encoding="UTF-8"?><xmlszamlavalasz xmlns="http://www.szamlazz.hu/xmlszamlavalasz"><sikeres>false</sikeres><hibakod>7</hibakod><hibauzenet><![CDATA[Hiányzó számla xml]]></hibauzenet></xmlszamlavalasz>`;
    assert.equal(await setup({ body: none }).invoicer.find(REF), null);
    assert.equal(await setup({ headers: { szlahu_error_code: "7" } }).invoicer.find(REF), null);
    // Ha nem tudjuk, létezik-e, nem szabad „nincs”-et mondani: abból dupla számla lenne.
    for (const reply of [{ body: "" }, { body: "<html>karbantartás</html>" }, { body: none.replace(">7<", ">1<") }, { status: 503, body: "" }, new TypeError("fetch failed")]) {
      const error = await failure(setup(reply).invoicer.find(REF));
      assert.equal(error.permanent, false);
    }
  });

  it("Z5: a biztos adathiba végleges, minden más átmeneti; a hibában nincs vevőadat és kulcs", async () => {
    const issue = (reply: Reply) => failure(setup(reply).invoicer.issue(DRAFT));
    const text = encodeURIComponent(`Hiba: ${DRAFT.buyer.name} ${DRAFT.email}`);
    for (const [code, permanent] of [["57", true], ["71", true], ["152", true], ["259", true], ["264", true], ["1", false], ["3", false], ["54", false], ["136", false], ["202", false], ["9999", false]] as const) {
      const error = await issue({ headers: { szlahu_error_code: code, szlahu_error: text }, body: `[ERR] ${DRAFT.email}` });
      assert.deepEqual([error.code, error.permanent], [`SZAMLAZZ_${code}`, permanent]);
    }
    const others = await Promise.all(([new TypeError(`fetch failed ${KEY}`), { status: 502 }, { body: `[ERR] ${DRAFT.email}` }, { body: "xmlagentresponse=DONE;" }, { headers: { szlahu_szamlaszam: "WS-1" } }, { headers: { szlahu_error_code: DRAFT.email! } }] as Reply[]).map(issue));
    assert.deepEqual(others.map((e) => e.code), ["NETWORK", "HTTP_502", "SZAMLAZZ", "BAD_RESPONSE", "BAD_RESPONSE", "SZAMLAZZ"]);
    for (const e of others) {
      assert.equal(e.permanent, false);
      for (const secret of [KEY, DRAFT.email!, "Minta"]) assert.ok(!`${e.message} ${e.stack} ${JSON.stringify(e)}`.includes(secret));
    }
  });

  it("Z6: éles szerveren csak az éles, máshol csak a próbafiók kulcsa köt be számlázót", () => {
    const live = { SZAMLAZZ_AGENT_KEY: KEY }, test = { SZAMLAZZ_TEST_AGENT_KEY: KEY };
    assert.deepEqual([{ ...live, NODE_ENV: "production" }, { ...test, NODE_ENV: "production" }, { ...live, NODE_ENV: "development" }, { ...test, NODE_ENV: "development" }, { ...live, NODE_ENV: "test" }, {}].map((env) => connectedInvoicer(env)?.name ?? null),
      ["szamlazz.hu", null, null, "szamlazz.hu", null, null]);
    for (const bad of ["", "   ", "rövid", `${KEY} ${KEY}`]) assert.equal(szamlazzConfig({ NODE_ENV: "production", SZAMLAZZ_AGENT_KEY: bad }), null, bad);
    assert.deepEqual(szamlazzConfig({ NODE_ENV: "production", SZAMLAZZ_AGENT_KEY: ` ${KEY} `, SZAMLAZZ_PREFIX: " WEBS " }), { agentKey: KEY, prefix: "WEBS" });
  });
});
