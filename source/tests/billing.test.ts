/** Előfizetés F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md) A1–A3: összegek, állapotgép, a hozzáférés határai. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LIVE_STATES, PRODUCTS, SUBSCRIPTION_STATES, addDays, canTransition, entitlementOf, fromProviderAmount, isSubscriptionProduct, stateFromStripe,
  toProviderAmount, type SubscriptionState, type SubscriptionView,
} from "../shared/billing";
import { mulberry32 } from "../shared/seeded";

const END = new Date("2027-03-28T01:30:00Z"); // az óraátállítás hajnala: a napok 24 órásak
const sub = (over: Partial<SubscriptionView> = {}): SubscriptionView => ({ product: "alap_ho", state: "active", periodEnd: END, graceUntil: null, cancelAtPeriodEnd: false, ...over });
const before = (d: Date) => new Date(d.getTime() - 1);

describe("Előfizetés F2 — csomagok és állapotok", () => {
  it("A1: a szolgáltatói összeg oda-vissza azonos, a Stripe százszoros; tört vagy nem pozitív összeg hiba", () => {
    assert.equal(toProviderAmount("stripe", 2_990), 299_000);
    assert.equal(toProviderAmount("paypal", 2_990), 2_990);
    const random = mulberry32(58);
    const amounts = [...Object.values(PRODUCTS).map((p) => p.huf), ...Array.from({ length: 1000 }, () => 1 + Math.floor(random() * 10_000_000))];
    for (const provider of ["stripe", "paypal"] as const) for (const huf of amounts) assert.equal(fromProviderAmount(provider, toProviderAmount(provider, huf)), huf);
    assert.throws(() => fromProviderAmount("stripe", 2_990_50 + 1), RangeError);
    for (const bad of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) assert.throws(() => toProviderAmount("stripe", bad), RangeError, String(bad));
  });

  it("A megállapodott árak és a csomagok fajtája", () => {
    assert.deepEqual(Object.fromEntries(Object.entries(PRODUCTS).map(([code, p]) => [code, p.huf])),
      { alap_ho: 2_990, alap_ev: 24_900, vip_ho: 7_990, vip_ev: 69_900, sajat_1: 4_990, sajat_3: 12_990 });
    assert.deepEqual([...Object.keys(PRODUCTS), "toString", ""].filter(isSubscriptionProduct), ["alap_ho", "alap_ev", "vip_ho", "vip_ev"]);
  });

  it("A2: az állapotváltások teljes mátrixa; végállapotból nincs kilépés", () => {
    const allowed: Record<SubscriptionState, SubscriptionState[]> = {
      pending: ["active", "expired"], active: ["past_due", "suspended", "ended", "revoked"], past_due: ["active", "suspended", "ended", "revoked"], suspended: ["active", "past_due", "ended", "revoked"],
      expired: [], ended: [], revoked: [],
    };
    for (const from of SUBSCRIPTION_STATES) {
      assert.deepEqual(SUBSCRIPTION_STATES.filter((to) => canTransition(from, to)), allowed[from], from);
      assert.equal((LIVE_STATES as readonly string[]).includes(from), allowed[from].length > 0, from);
    }
  });

  it("A Stripe állapotai; az ismeretlen soha nem hozzáférés", () => {
    assert.deepEqual(["incomplete", "incomplete_expired", "active", "past_due", "unpaid", "canceled", "trialing", "paused", ""].map(stateFromStripe),
      ["pending", "expired", "active", "past_due", "ended", "ended", null, null, null]);
  });

  it("A3: a hozzáférés pontosan a határon ér véget", () => {
    const has = (view: SubscriptionView, at: Date) => entitlementOf(view, at).tier;
    const slackEnd = new Date("2027-03-31T01:30:00Z");
    assert.equal(has(sub(), END), "alap", "a megújítás visszaigazolására várunk");
    assert.equal(has(sub(), before(slackEnd)), "alap");
    assert.equal(has(sub(), slackEnd), "none");
    const cancelled = sub({ cancelAtPeriodEnd: true });
    assert.equal(has(cancelled, before(END)), "alap");
    assert.equal(has(cancelled, END), "none", "lemondott előfizetésnél nincs ráhagyás");
    const grace = sub({ product: "vip_ev", state: "past_due", graceUntil: addDays(END, 14) });
    assert.equal(has(grace, before(addDays(END, 14))), "vip");
    assert.equal(has(grace, addDays(END, 14)), "none");
    assert.equal(has(sub({ state: "past_due" }), before(END)), "none", "türelmi idő nélkül nincs hozzáférés");
    for (const state of ["pending", "suspended", "expired", "ended", "revoked"] as const) assert.equal(has(sub({ state }), before(END)), "none", state);
    assert.deepEqual(entitlementOf(null, END), { tier: "none", until: null });
  });
});
