import { test } from "node:test";
import assert from "node:assert/strict";
import { frameQaVerdict } from "../server/lesson-clips-providers";

// Mért 2026-11-28: a kapumodell üres / csonka válasza miatt egy kisfilm-fejezet „nincs válasz” ítélettel bukott.
test("frameQaVerdict: olvashatatlan válasznál egyszer újrakérdez; két olvashatatlan válasz után bukik", async () => {
  const good = '{"text":false,"unsafe":false,"matches":true,"note":"ok"}';
  let calls = 0;
  const once = await frameQaVerdict(async () => (++calls === 1 ? '{"text":false,"unsafe":fal' : good));
  assert.equal(once.ok, true);
  assert.equal(calls, 2);
  calls = 0;
  const never = await frameQaVerdict(async () => { calls++; return ""; });
  assert.equal(never.ok, false);
  assert.equal(calls, 2);
  assert.match(never.note, /nincs válasz/);
  calls = 0;
  const bad = await frameQaVerdict(async () => { calls++; return '{"text":true,"unsafe":false,"matches":true}'; });
  assert.equal(bad.ok, false);
  assert.equal(calls, 1, "olvasható, de bukó ítéletnél nincs ismétlés");
});
