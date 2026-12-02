import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";

import { verifyPassword } from "../server/lib/password-check";

/**
 * SEC-07 (docs/specs/2026-12-02-sec-07-belepes-idozites.md): the local login answered an unknown e-mail without any bcrypt
 * work, a known one after a ~50–100 ms compare — the timing revealed which addresses have a password (admin) account.
 */

test("SEC-07: hiányzó hash esetén is pontosan egy, azonos költségű bcrypt-összevetés fut, és false", async () => {
  const calls: string[] = [];
  const compare = async (password: string, hash: string) => { calls.push(hash); return bcrypt.compare(password, hash); };
  assert.equal(await verifyPassword("barmi", null, compare), false);
  assert.equal(await verifyPassword("barmi", undefined, compare), false);
  assert.equal(await verifyPassword("barmi", "", compare), false);
  assert.equal(calls.length, 3);
  for (const hash of calls) assert.equal(bcrypt.getRounds(hash), 10);
});

test("SEC-07: meglévő hash esetén a valódi összevetés dönt", async () => {
  const hash = await bcrypt.hash("helyes-jelszo", 10);
  assert.equal(await verifyPassword("helyes-jelszo", hash), true);
  assert.equal(await verifyPassword("rossz", hash), false);
});

test("SEC-07: a LocalStrategy a verifyPassword-öt hívja (nincs bcrypt nélküli korai kilépés)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../server/auth.ts", import.meta.url), "utf8");
  const check = src.indexOf("await verifyPassword(password, user?.password)");
  const earlyExit = src.indexOf("if (!user || !user.password) {");
  assert.ok(check > 0, "a LocalStrategy nem hívja a verifyPassword-öt");
  assert.ok(earlyExit < 0 || check < earlyExit, "a hiányzó fiók korai kilépése a bcrypt-munka ELŐTT van");
});

test("SEC-07 review #780: the dummy hash exists before the first request (no lazy hashSync on the first missing-hash login)", async () => {
  const mod = (await import("../server/lib/password-check")) as Record<string, unknown>;
  const dummy = mod.DUMMY_PASSWORD_HASH;
  assert.equal(typeof dummy, "string", "the dummy hash is computed at module load, before requests are served");
  assert.equal(bcrypt.getRounds(dummy as string), 10);
  const seen: string[] = [];
  await verifyPassword("barmi", null, async (_p, hash) => { seen.push(hash); return false; });
  assert.deepEqual(seen, [dummy], "the missing-hash path compares against the precomputed hash only");
});
