import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { estimateAfterFix, replayQuotaPolicy, stationMedians, type CostFixture } from "../scripts/measure/gyak-kvota-koltseg.mts";

// GYAK-KVOTA-KOLTSEG (docs/specs/2026-11-30-gyak-kvota-koltseg.md): a rögzített élő telemetria + bank-bukássor visszajátszása.
const fixture = JSON.parse(readFileSync(new URL("../scripts/measure/fixtures/gyak-kvota-koltseg.json", import.meta.url), "utf8")) as CostFixture;

test("élő adat: a 11-27 előtti bukásokban nincs kvóta-hiba, utána a bukások 93%-a csak kvóta", () => {
  const pre = replayQuotaPolicy(fixture.failures.filter((f) => f.at < "2026-11-27"));
  const post = replayQuotaPolicy(fixture.failures.filter((f) => f.at >= "2026-11-27"));
  assert.equal(pre.quotaOnly, 0);
  assert.equal(post.total, 187);
  assert.equal(post.quotaOnly, 174);
  assert.equal(post.overInvolved, 144);
});

test("az új szabály visszajátszva: 58 kör elmarad, 116 célzott, 13 változatlan", () => {
  const post = replayQuotaPolicy(fixture.failures.filter((f) => f.at >= "2026-11-27"));
  assert.deepEqual(post.counts, { elmarad: 58, celzott: 116, valtozatlan: 13 });
});

test("állomás-mediánok: a lecke 7,0 → 13,0 USD, a bank a fő növekmény", () => {
  const pre = stationMedians(fixture, "2026-11-10", "2026-11-26");
  const post = stationMedians(fixture, "2026-11-27", "2026-11-30");
  assert.ok(Math.abs(pre.total - 7.02) < 0.05, `pre ${pre.total}`);
  assert.ok(Math.abs(post.total - 13.0) < 0.05, `post ${post.total}`);
  assert.ok(post.stations["gyakorlóbank"] - pre.stations["gyakorlóbank"] > 4, "a bank +4 USD felett");
});

test("becsült lecke-medián a javítás után (célzott kör kimenete 30–50%): 13,0 → 10,8–11,6 USD", () => {
  for (const share of [0.3, 0.5]) {
    const e = estimateAfterFix(fixture, { since: "2026-11-27", targetedOutputShare: share });
    assert.ok(e.before > 12.9 && e.before < 13.1, `before ${e.before}`);
    assert.ok(e.after >= 10.8 && e.after <= 11.6, `after ${e.after} (share ${share})`);
  }
});
