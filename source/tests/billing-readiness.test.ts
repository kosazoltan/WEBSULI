/** Előfizetés F14 (docs/specs/2026-12-27-elofizetes-f14-elesitesi-ellenorzo.md) R1–R3: az élesítési ellenőrzőlista. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeStripe } from "./support/fake-stripe";
import { buildReadiness, collectReadiness, stripeState, type ReadinessFacts } from "../server/billing/readiness";
import { createStripeClient } from "../server/billing/stripe-client";

const READY: ReadinessFacts = {
  family: true, logRetention: true, mail: true, subscribeConfirm: true, stripe: "kesz", live: true, wrongPrices: [], lastEventAt: new Date("2026-12-27T10:00:00Z"), vat: true, invoicer: true, termsFinal: true, blockers: [],
  materials: { free: 5, paid: 80 }, saleOpen: true, paywallOn: true,
};
const byId = (facts: Partial<ReadinessFacts>) => Object.fromEntries(buildReadiness({ ...READY, ...facts }).items.map((i) => [i.id, i]));
// A kulcs alakú minták futásidőben állnak össze: a titokkereső ne lásson bennük valódit.
const key = (mode: string) => ["sk", mode, "minta"].join("_"), hook = ["whsec", "minta"].join("_");
const pool = (row: Record<string, unknown>) => ({ query: async () => ({ rows: [row] }) }) as unknown as Parameters<typeof collectReadiness>[0]["pool"];
const EMPTY = { lastEventAt: null, free: 85, paid: 0 };

describe("élesítési ellenőrzőlista", () => {
  it("R1: üres környezetben minden teendő, felelőssel és következő lépéssel; a két kapcsoló az utolsó", async () => {
    const view = await collectReadiness({ pool: pool(EMPTY), stripe: null, mailReady: () => false, env: { NODE_ENV: "production" } });
    assert.deepEqual([view.saleOpen, view.paywallOn, view.items.every((i) => i.state === "teendo" && i.next.length > 10)], [false, false, true]);
    assert.deepEqual(view.items.slice(-2).map((i) => i.id), ["sale", "paywall"]);
    const owners = Object.fromEntries(view.items.map((i) => [i.id, i.owner]));
    assert.deepEqual([owners.vat, owners.invoicer, owners.terms, owners["stripe-keys"]], ["konyvelo", "konyvelo", "ugyved", "te"]);
    assert.match(view.items.find((i) => i.id === "materials")!.next, /minden tananyag ingyenes/);
  });

  it("R1: minden feltétel mellett minden kész; egy hiányzó feltétel csak a saját sorát változtatja", () => {
    assert.ok(buildReadiness(READY).items.every((i) => i.state === "kesz"));
    for (const [facts, id] of [[{ family: false }, "family"], [{ mail: false }, "mail"], [{ logRetention: false }, "log-retention"], [{ subscribeConfirm: false }, "subscribe-confirm"], [{ vat: false }, "vat"], [{ invoicer: false }, "invoicer"], [{ termsFinal: false }, "terms"],
      [{ lastEventAt: null }, "stripe-webhook"], [{ blockers: ["x"] }, "blockers"], [{ materials: { free: 0, paid: 3 } }, "materials"], [{ saleOpen: false }, "sale"], [{ paywallOn: false }, "paywall"]] as const) {
      assert.deepEqual(Object.values(byId(facts)).filter((i) => i.state !== "kesz").map((i) => i.id), [id]);
    }
    assert.match(byId({ saleOpen: false }).sale!.next, /^Minden kész\./);
    assert.match(byId({ saleOpen: false, vat: false }).sale!.next, /^Utolsó előtti lépés/);
  });

  it("R2: a kulcs hiánya, rossz módja és a hiányzó webhook külön üzenet; titok nincs a válaszban", async () => {
    const env = (mode: string | null, node: string, webhook = true) => ({ NODE_ENV: node, ...(mode ? { STRIPE_SECRET_KEY: key(mode) } : {}), ...(webhook ? { STRIPE_WEBHOOK_SECRET: hook } : {}) });
    assert.deepEqual([env(null, "production"), env("test", "production"), env("live", "development"), env("live", "production", false), env("live", "production"), env("test", "development")].map(stripeState),
      ["nincs-kulcs", "rossz-mod", "rossz-mod", "nincs-webhook", "kesz", "kesz"]);
    assert.match(byId({ stripe: "rossz-mod" })["stripe-keys"]!.next, /próbakulcs áll/);
    const fake = new FakeStripe(), view = await collectReadiness({ pool: pool(EMPTY), stripe: createStripeClient({ secretKey: key("live"), fetch: fake.fetch }), mailReady: () => true, env: { ...env("live", "production"), RESEND_API_KEY: "titkos-levelkulcs" } });
    assert.equal(view.items.find((i) => i.id === "stripe-prices")!.state, "kesz");
    assert.equal(fake.requests.every((r) => r.method === "GET"), true, "csak olvas");
    for (const secret of [key("live"), hook, "titkos-levelkulcs"]) assert.ok(!JSON.stringify(view).includes(secret));
  });

  it("R3: hiányzó és eltérő ár név szerint; elérhetetlen Stripe nem ellenőrizhető, a többi látszik", async () => {
    const fake = new FakeStripe(), env = { NODE_ENV: "production", STRIPE_SECRET_KEY: key("live"), STRIPE_WEBHOOK_SECRET: hook }, stripe = createStripeClient({ secretKey: key("live"), fetch: fake.fetch });
    const prices = async () => (await collectReadiness({ pool: pool(EMPTY), stripe, mailReady: () => true, env })).items.find((i) => i.id === "stripe-prices")!;
    fake.prices = fake.prices.filter((p) => p.id !== "price_sajat_3");
    fake.prices.find((p) => p.id === "price_vip_ho")!.unit_amount = 1;
    const wrong = await prices();
    assert.equal(wrong.state, "teendo");
    assert.match(wrong.next, /vip_ho \(7\s?990 Ft\), sajat_3 \(12\s?990 Ft\)/);
    fake.down = true;
    assert.deepEqual([(await prices()).state, (await prices()).next], ["ismeretlen", "A Stripe most nem válaszol. Nézd meg újra egy kicsit később!"]);
  });
});
