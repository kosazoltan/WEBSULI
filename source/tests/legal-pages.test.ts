/** Előfizetés F9 (docs/specs/2026-12-27-elofizetes-f9-jogi-oldalak.md) J2, J3, J6: a jogi szöveg a program tényleges állandóival és tárolókulcsaival egyezik. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BILLING_TERMS_VERSION, GRACE_DAYS, PRODUCTS, SELLABLE_PRODUCTS, SELLABLE_PURCHASES, WITHDRAWAL_DAYS } from "../shared/billing";
import { FAMILY_CONSENT_VERSIONS } from "../shared/family";
import { LEGAL_DOCUMENTS, LOG_RETENTION_DAYS, LOG_RETENTION_PROMISED, STORAGE_GROUPS } from "../shared/legal";
import { OWN_MATERIAL_FILE_DAYS, OWN_MATERIAL_RETURN_DAYS } from "../shared/own-materials";

const textOf = (path: string) => JSON.stringify(LEGAL_DOCUMENTS.find((d) => d.path === path)).replace(/\u00a0/g, " ");
const CLIENT = new URL("../client/src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const sources = (readdirSync(CLIENT, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(CLIENT, f), "utf8"));

describe("Előfizetés F9 — jogi oldalak", () => {
  it("J1: öt egyedi, nem üres oldal; mindegyikhez van útvonal", () => {
    assert.deepEqual(LEGAL_DOCUMENTS.map((d) => d.path), ["/impresszum", "/adatvedelem", "/sutik", "/aszf", "/elallas"]);
    const app = readFileSync(join(CLIENT, "App.tsx"), "utf8");
    for (const d of LEGAL_DOCUMENTS) {
      assert.ok(app.includes(`<Route path="${d.path}" component={Legal} />`), d.path);
      assert.ok(d.sections.length >= 3 && d.sections.every((s) => s.blocks.length > 0));
    }
  });

  it("J2: az impresszumban a szolgáltató kötelező adatai és a tárhelyszolgáltatók", () => {
    const text = textOf("/impresszum");
    for (const part of ["GOMBHÁZ 2003 Kereskedelmi Betéti Társaság", "7621 Pécs, Citrom utca", "02-06-075058", "21832127-1-02", "info@excbestchange.hu", "+36 70 380 0203", "Vercel Inc.", "Render Services, Inc."]) assert.ok(text.includes(part), part);
  });

  it("J3: minden megvehető csomag ára és a határidők egyeznek a programéval", () => {
    const terms = textOf("/aszf"), privacy = textOf("/adatvedelem"), withdrawal = textOf("/elallas");
    for (const code of SELLABLE_PURCHASES) assert.ok(terms.includes(`${PRODUCTS[code].huf.toLocaleString("hu-HU").replace(/\s/g, " ")} Ft, egyszeri fizetés`), code);
    for (const code of SELLABLE_PRODUCTS) assert.ok(terms.includes(`${PRODUCTS[code].huf.toLocaleString("hu-HU").replace(/\s/g, " ")} Ft ${PRODUCTS[code].months === 12 ? "évente" : "havonta"}`), code);
    assert.ok(terms.includes(`még ${GRACE_DAYS} napig elérhetők`));
    assert.ok(terms.includes(`legalább ${OWN_MATERIAL_RETURN_DAYS} napig`));
    assert.ok(privacy.includes(`${OWN_MATERIAL_FILE_DAYS} nappal törlődnek`));
    // A naplók 90 napja csak a törlés bekapcsolásával együtt szerepelhet.
    for (const promise of [`naplója ${LOG_RETENTION_DAYS} napig`, `megnyitások listája ${LOG_RETENTION_DAYS} napig`]) assert.equal(privacy.includes(promise), LOG_RETENTION_PROMISED, promise);
    assert.ok(withdrawal.includes(`követő ${WITHDRAWAL_DAYS}. nap végéig`));
    assert.match(withdrawal, /gyakorlom elállási jogomat/);
  });

  it("F17 (E2, E3): a korábbi szolgáltató sehol nem marad, és a névelő az új névhez illik", () => {
    const all = JSON.stringify(LEGAL_DOCUMENTS);
    assert.doesNotMatch(all, /EXCLUSIVE BEST|02-10-060505|32313332/);
    assert.doesNotMatch(all, /\baz Gombház/i);
    assert.ok(all.includes("a Gombház 2003 Bt."));
  });

  it("F16 (Z7): az adatkezelési tájékoztató megnevezi a számlázó üzemeltetőjét", () => {
    assert.match(textOf("/adatvedelem"), /KBOSS\.hu Kft\. \(Számlázz\.hu\)/);
  });

  it("J4: a tervezet jelzés a szövegek változatából következik", () => {
    const draft = Object.fromEntries(LEGAL_DOCUMENTS.map((d) => [d.path, d.draft]));
    assert.deepEqual(draft, { "/impresszum": false, "/adatvedelem": FAMILY_CONSENT_VERSIONS.privacy === "tervezet", "/sutik": false, "/aszf": BILLING_TERMS_VERSION === "tervezet", "/elallas": BILLING_TERMS_VERSION === "tervezet" });
  });

  it("J6: minden böngészős tárolókulcs a süti-oldal egyik csoportjába tartozik; új kulcs besorolás nélkül hiba", () => {
    // A kulcsok mellett azonos előtaggal eseménynevek és üzenetfajták is vannak: ezek nem tárolnak semmit.
    const notStored = [/-changed$/, /^websuli-sr:/, /^websuli:audio-$/, /^websuli:game-halt$/, /^websuli-lesson-data$/, /^websuli-fiokom\.json$/, /^websuli\.(vip|org)/, /^websuli-tab:/, /^websuli-home-mascot$/];
    const keys = new Set(sources.flatMap((s) => [...s.matchAll(/["'`](websuli[-:.][A-Za-z0-9.:_-]+)/g)].map((m) => m[1]!)).filter((k) => !notStored.some((n) => n.test(k))));
    const known = STORAGE_GROUPS.flatMap((g) => [...g.keys]);
    assert.ok(keys.size > 30, `talált kulcsok: ${keys.size}`);
    assert.deepEqual([...keys].filter((k) => !known.some((p) => k.startsWith(p))).sort(), []);
    assert.deepEqual(known.filter((p) => ![...keys].some((k) => k.startsWith(p) || p.startsWith(k))), [], "elavult besorolás");
  });
});
