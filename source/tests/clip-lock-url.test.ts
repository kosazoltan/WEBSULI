import { test } from "node:test";
import assert from "node:assert/strict";
import { clipLockUrl } from "../server/lesson-clips-lock-url";

// K5c (mért): a Neon pooler (tranzakció-módú pgbouncer) mögött a munkamenet-szintű advisory-zár más háttér-folyamaton ragad;
// a zárnak közvetlen (pooler nélküli) kapcsolaton kell futnia.
test("K5c: a pooleres Neon-címből közvetlen cím lesz, minden más változatlan", () => {
  assert.equal(clipLockUrl("postgresql://u:p@ep-cool-name-123456-pooler.eu-central-1.aws.neon.tech/db?sslmode=require"), "postgresql://u:p@ep-cool-name-123456.eu-central-1.aws.neon.tech/db?sslmode=require");
  assert.equal(clipLockUrl("postgresql://u:p@ep-cool-name-123456.eu-central-1.aws.neon.tech/db"), "postgresql://u:p@ep-cool-name-123456.eu-central-1.aws.neon.tech/db");
  assert.equal(clipLockUrl("postgresql://u:p-pooler@localhost:5432/db"), "postgresql://u:p-pooler@localhost:5432/db");
  assert.equal(clipLockUrl(""), "");
});
