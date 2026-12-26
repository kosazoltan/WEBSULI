/** Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md) E1: az elállás határideje és az elismervény tartalma. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withdrawalDeadline } from "../shared/billing";
import { mulberry32 } from "../shared/seeded";
import { buildWithdrawalMail } from "../server/billing/mails";

describe("Előfizetés F7 — határidő és elismervény", () => {
  it("E1: a 14. nap vége magyar idő szerint, óraátállításkor is; nem munkanapnál a következő munkanap vége", () => {
    const cases: [string, string, string][] = [
      ["2027-01-11T10:00:00Z", "2027-01-25T23:00:00.000Z", "hétfőtől hétfőig"],
      ["2027-01-11T23:30:00Z", "2027-01-26T23:00:00.000Z", "magyar idő szerint már 12-e"],
      ["2027-03-16T10:00:00Z", "2027-03-30T22:00:00.000Z", "a nyári időszámítás kezdetén át (március 28.)"],
      ["2027-10-18T10:00:00Z", "2027-11-02T23:00:00.000Z", "a téli időszámítás kezdetén át; november 1. ünnep"],
      ["2027-01-09T10:00:00Z", "2027-01-25T23:00:00.000Z", "szombat → hétfő"],
      ["2026-12-11T10:00:00Z", "2026-12-28T23:00:00.000Z", "december 25. péntek → hétfő"],
      ["2027-03-12T10:00:00Z", "2027-03-30T22:00:00.000Z", "nagypéntek (március 26.) → húsvét utáni kedd"],
      ["2027-05-03T10:00:00Z", "2027-05-18T22:00:00.000Z", "pünkösdhétfő (május 17.) → kedd"],
    ];
    for (const [from, to, why] of cases) assert.equal(withdrawalDeadline(new Date(from)).toISOString(), to, why);
  });

  it("E1: bármely időpontra legalább 14 teljes nap jár, és a határidő helyi éjfél", () => {
    const random = mulberry32(7);
    for (let i = 0; i < 3000; i++) {
      const at = new Date(Date.UTC(2026, 0, 1) + Math.floor(random() * 10 * 365 * 86_400_000)), end = withdrawalDeadline(at), days = (end.getTime() - at.getTime()) / 86_400_000;
      assert.ok(days > 13.9 && days < 20.1, `${at.toISOString()} → ${days}`);
      assert.equal(end.toLocaleTimeString("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/^0/, ""), "0:00:00");
    }
  });

  it("E2: az elismervényben ott a dátum, az időpont, a név, a szerződés és a visszatérítés határideje", () => {
    const { text, html } = buildWithdrawalMail("received", { product: "alap_ho", name: "<b>Minta</b> Szülő", receivedAt: new Date("2027-01-12T09:05:07Z") }, "https://websuli.test");
    assert.match(text, /Beérkezett: 2027\. január 12\. 10:05:07/);
    assert.match(text, /Alap csomag, 2\s?990\sFt havonta/);
    assert.match(text, /2027\. január 26\. napjáig visszautaljuk/);
    assert.ok(html.includes("&lt;b&gt;Minta") && !html.includes("<b>Minta"));
  });
});
