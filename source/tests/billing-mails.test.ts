/** Előfizetés F5 (docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md) L1, L4: melyik levél esedékes, és mi áll benne. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays } from "../shared/billing";
import { buildBillingMail, dueMails, type MailKind, type MailSubject } from "../server/billing/mails";

const END = new Date("2027-06-30T10:00:00Z"), CREATED = new Date("2026-06-30T10:00:00Z");
const sub = (over: Partial<MailSubject> = {}): MailSubject => ({ product: "alap_ev", state: "active", periodEnd: END, graceUntil: null, cancelAtPeriodEnd: false, createdAt: CREATED, ...over });
const kinds = (s: MailSubject, at: Date) => dueMails(s, at).map((m) => m.kind);
const ms = (d: Date, n: number) => new Date(d.getTime() + n);

describe("Előfizetés F5 — levelek", () => {
  it("L4: az éves emlékeztető pontosan a megújulás előtti 14 napban; havinál és lemondottnál nem", () => {
    assert.deepEqual(kinds(sub(), ms(addDays(END, -14), -1)), []);
    assert.deepEqual(kinds(sub(), addDays(END, -14)), ["renewal"]);
    assert.deepEqual(kinds(sub(), END), []);
    assert.deepEqual(kinds(sub({ product: "alap_ho" }), addDays(END, -5)), []);
    assert.deepEqual(kinds(sub({ cancelAtPeriodEnd: true }), addDays(END, -5)), ["cancelled"]);
  });
  it("L1: a sikertelen fizetés szakaszai a türelmi idő határain; a végén már nincs levél", () => {
    const grace = addDays(END, 14), late = sub({ state: "past_due", graceUntil: grace });
    const at = (days: number, n = 0) => kinds(late, ms(addDays(END, days), n));
    assert.deepEqual([at(0), at(7, -1), at(7), at(13, -1), at(13), at(14, -1), at(14)], [["failed_0"], ["failed_0"], ["failed_7"], ["failed_7"], ["failed_13"], ["failed_13"], []]);
  });
  it("Visszaigazolás csak friss előfizetéshez; lezárt állapothoz semmi", () => {
    assert.deepEqual([kinds(sub(), CREATED), kinds(sub(), addDays(CREATED, 3))], [["started"], []]);
    for (const state of ["pending", "suspended", "ended", "expired", "revoked"] as const) assert.deepEqual(kinds(sub({ state }), CREATED), [], state);
  });
  it("Minden levélben van ár vagy dátum, teendő és működő link; a HTML-be írt cím escape-elt", () => {
    for (const kind of ["started", "failed_0", "failed_7", "failed_13", "cancelled", "renewal"] as MailKind[]) {
      const mail = buildBillingMail(kind, sub({ graceUntil: addDays(END, 14) }), { baseUrl: "https://websuli.test", payUrl: 'https://invoice.stripe.com/i/a"b' });
      assert.match(mail.text, /24\s900\sFt|2027\. (június 30|július 14)\./, kind);
      assert.ok(mail.text.includes(kind.startsWith("failed") ? "https://invoice.stripe.com/" : "https://websuli.test/csalad"), kind);
      assert.ok(!mail.html.includes('a"b"'), kind);
    }
    assert.ok(buildBillingMail("failed_0", sub(), { baseUrl: "https://websuli.test", payUrl: null }).text.includes("https://websuli.test/csalad"));
  });
});
