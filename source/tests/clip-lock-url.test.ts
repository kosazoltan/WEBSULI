import { test } from "node:test";
import assert from "node:assert/strict";
import { directDbUrl as clipLockUrl } from "../server/db-advisory-lock";

// K5c (mért): a Neon pooler (tranzakció-módú pgbouncer) mögött a munkamenet-szintű advisory-zár más háttér-folyamaton ragad;
// a zárnak közvetlen (pooler nélküli) kapcsolaton kell futnia.
test("K5c: a pooleres Neon-címből közvetlen cím lesz, minden más változatlan", () => {
  assert.equal(clipLockUrl("postgresql://ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech/db?sslmode=require"), "postgresql://ep-cool-name-123456.eu-central-1.aws.neon.tech/db?sslmode=require");
  assert.equal(clipLockUrl("postgresql://ep-cool-name-123456.eu-central-1.aws.neon.tech/db"), "postgresql://ep-cool-name-123456.eu-central-1.aws.neon.tech/db");
  assert.equal(clipLockUrl("postgresql://localhost-pooler:5432/db"), "postgresql://localhost-pooler:5432/db");
  assert.equal(clipLockUrl(""), "");
});

// K5c review T3: nem Neon pooler URL változatlan marad
test("K5c T3: nem Neon pooler-tartalmú host változatlan", () => {
  assert.equal(clipLockUrl("postgresql://my-pooler.example.com/db"), "postgresql://my-pooler.example.com/db");
  assert.equal(clipLockUrl("postgresql://ep-cool-name-pooler.other-cloud.com/db"), "postgresql://ep-cool-name-pooler.other-cloud.com/db");
});

// K5c review T4: host/hostaddr query paraméter is törlődik
test("K5c T4: Neon pooler URL-ből host és hostaddr query param törlődik", () => {
  const url = "postgresql://ep-x-pooler.eu-central-1.aws.neon.tech/db?sslmode=require&host=ep-x-pooler.eu-central-1.aws.neon.tech";
  const result = clipLockUrl(url);
  assert.ok(!result.includes("host="), `host param nem törölve: ${result}`);
  assert.equal(new URL(result).hostname, "ep-x.eu-central-1.aws.neon.tech");
  // hostaddr is törlődik
  const url2 = "postgresql://ep-x-pooler.eu-central-1.aws.neon.tech/db?hostaddr=1.2.3.4";
  const result2 = clipLockUrl(url2);
  assert.ok(!result2.includes("hostaddr="), `hostaddr param nem törölve: ${result2}`);
});
