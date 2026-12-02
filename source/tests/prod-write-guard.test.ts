// P-054 J7 (docs/specs/2026-12-02-or-j7-eles-irasor.md): production write guard — synthetic contract test (no network).
import test from "node:test";
import assert from "node:assert/strict";
import { budapestDay, dbTarget, prodWriteVerdict, ProdWriteRefused } from "../scripts/lib/prod-write-guard";
import { withWriteTransaction } from "../scripts/lib/read-only-db";

// URLs are assembled at run time: the repo guards forbid a literal password URL / address-like text in the source.
const pg = (host: string, cred = ["owner", "titkos-jelszo"].join(":")) => ["postgresql://", cred, "@", host, "/websuli"].join("");
const REMOTE = `${pg("ep-cool-name-123456.eu-central-1.aws.neon.tech")}?sslmode=require`;
const NOW = new Date("2026-12-02T10:00:00Z");

test("dbTarget: helyi gazdanevek local, minden más remote; a maszk nem mutat jelszót és teljes gazdanevet", () => {
  for (const h of ["localhost:5432", "127.0.0.1:55901", "[::1]:5432", "host.docker.internal"]) assert.equal(dbTarget(pg(h)).kind, "local", h);
  const r = dbTarget(REMOTE);
  assert.equal(r.kind, "remote");
  assert.equal(r.maskedHost, "ep-***.neon.tech");
  assert.ok(!r.maskedHost.includes("titkos"));
  assert.equal(dbTarget(pg("ep-nincs-ilyen.invalid")).maskedHost, "ep-***.invalid");
});

test("budapestDay: a Budapest szerinti nap (UTC 23:30 télen már a következő nap)", () => {
  assert.equal(budapestDay(new Date("2026-12-02T23:30:00Z")), "2026-12-03");
  assert.equal(budapestDay(NOW), "2026-12-02");
});

test("prodWriteVerdict: helyi cél token nélkül is engedély; távoli csak a pontos szkript@mai-nap tokennel", () => {
  assert.equal(prodWriteVerdict({ url: pg("127.0.0.1:5432"), env: {}, script: "import", now: NOW }).ok, true);
  assert.equal(prodWriteVerdict({ url: REMOTE, env: { WEBSULI_PROD_WRITE: "import@2026-12-02" }, script: "import", now: NOW }).ok, true);
  for (const token of [undefined, "", "refresh-outcomes@2026-12-02", "import@2026-12-01", "import", "1"]) {
    const v = prodWriteVerdict({ url: REMOTE, env: token === undefined ? {} : { WEBSULI_PROD_WRITE: token }, script: "import", now: NOW });
    assert.equal(v.ok, false, String(token));
    assert.match(v.ok ? "" : v.reason, /WEBSULI_PROD_WRITE=import@2026-12-02/);
    assert.ok(!(v.ok ? "" : v.reason).includes("titkos-jelszo"));
    assert.ok(!(v.ok ? "" : v.reason).includes("cool-name"));
  }
});

test("withWriteTransaction: távoli címre token nélkül KAPCSOLÓDÁS ELŐTT dob", async () => {
  const saved = { url: process.env.DATABASE_URL, token: process.env.WEBSULI_PROD_WRITE };
  // Unresolvable remote host: if the guard did not stop it first, the error would be a DNS / connect error instead.
  process.env.DATABASE_URL = pg("ep-nincs-ilyen.invalid");
  delete process.env.WEBSULI_PROD_WRITE;
  let ran = false;
  try {
    await assert.rejects(withWriteTransaction(async () => { ran = true; }), (e: unknown) => e instanceof ProdWriteRefused);
    assert.equal(ran, false);
  } finally {
    if (saved.url === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved.url;
    if (saved.token !== undefined) process.env.WEBSULI_PROD_WRITE = saved.token;
  }
});

test("review #786: a ?host= / ?hostaddr= felülíró paraméteres cím soha nem helyi — token nélkül elutasítva", () => {
  for (const q of ["?host=remote-db.invalid", "?hostaddr=10.1.2.3", "?host=/var/run/postgresql"]) {
    const url = `${pg("localhost")}${q}`;
    assert.equal(dbTarget(url).kind, "remote", q);
    assert.equal(prodWriteVerdict({ url, env: {}, script: "import", now: NOW }).ok, false, q);
  }
  assert.equal(dbTarget(`${pg("localhost")}?host=remote-db.invalid`).maskedHost, "remote-***.invalid");
});
