/** Előfizetés F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md) Z5, Z7: a jegy és a kapcsoló. Adatbázis nélkül. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.SESSION_SECRET ??= "content-paywall-test-secret";
process.env.DATABASE_URL ??= "postgres://127.0.0.1:1/none";
const { issueTicket, verifyTicket, TICKET_TTL_SECONDS } = await import("../server/billing/ticket");
const { contentPaywallEnabled } = await import("../server/billing/gate");
const { insertHtmlFileSchema } = await import("../shared/schema");
const { BILLING_LAUNCH_BLOCKERS } = await import("../shared/billing");
const { withTicket } = await import("../client/src/lib/material-ticket");

const NOW = new Date("2027-01-10T10:00:00Z");
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

describe("Előfizetés F1 — jegy és kapcsoló", () => {
  it("Z5: a jegy pontosan 5 percig, csak a saját anyagára, módosítatlanul érvényes", () => {
    const ticket = issueTicket("m-1", NOW);
    assert.equal(TICKET_TTL_SECONDS, 300);
    assert.equal(verifyTicket("m-1", ticket, NOW), true);
    assert.equal(verifyTicket("m-1", ticket, at(299)), true);
    assert.equal(verifyTicket("m-1", ticket, at(300)), false);
    assert.equal(verifyTicket("m-2", ticket, NOW), false);
    const [expires, mac] = ticket.split(".") as [string, string];
    const flipped = (mac[0] === "A" ? "B" : "A") + mac.slice(1);
    for (const bad of [`${Number(expires) + 600}.${mac}`, `${expires}.${flipped}`, `${expires}.`, expires, `${ticket}x`, "", undefined, null, 5, [ticket], { ticket }]) {
      assert.equal(verifyTicket("m-1", bad, NOW), false, String(bad));
    }
  });

  it("Z7: alapból KI; élesben nyitott indulási akadály mellett hatástalan", () => {
    for (const value of [undefined, "", "off", "0", "igen"]) assert.equal(contentPaywallEnabled({ CONTENT_PAYWALL: value }, []), false, String(value));
    for (const value of ["on", "1", "true", " ON "]) assert.equal(contentPaywallEnabled({ CONTENT_PAYWALL: value }), true, value);
    const live = { CONTENT_PAYWALL: "on", NODE_ENV: "production" };
    assert.ok(BILLING_LAUNCH_BLOCKERS.length > 0);
    assert.equal(contentPaywallEnabled(live), false);
    assert.equal(contentPaywallEnabled(live, []), true);
  });

  it("A feltöltő kérés nem adhatja meg a jelölést; a jegy az URL-hez helyesen fűződik", () => {
    assert.equal("accessLevel" in insertHtmlFileSchema.parse({ title: "T", content: "C", accessLevel: "free" }), false);
    assert.equal(withTicket("/dev/a", null), "/dev/a");
    assert.equal(withTicket("/dev/a", "1.x"), "/dev/a?jegy=1.x");
    assert.equal(withTicket("/dev/a?lt=q", "1.x"), "/dev/a?lt=q&jegy=1.x");
  });
});
