/** Disposable PostgreSQL integration harness. Never loads project ENV files. */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import pg from "pg";
import {
  INTEGRATION_CONCURRENCY, INTEGRATION_FILES, TEMPLATE_DATABASE, TEST_DATABASE, freshDatabaseStatements, parseCounts, runBounded,
  sumCounts, type TestCounts,
} from "./learning-db-parallel";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const docker = process.platform === "win32" ? "docker.exe" : "docker";
const password = randomBytes(24).toString("hex");
const env: NodeJS.ProcessEnv = { ...process.env, POSTGRES_PASSWORD: password };
delete env.DATABASE_URL; delete env.DEV_DATABASE_URL;
function command(file: string, args: string[]) {
  return execFileSync(file, args, { cwd, env, encoding: "utf8", windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
/** One parallel slot: its own disposable container (LEARNING-DB-GYORSITAS — files never share a database at once). */
type Slot = { name: string; containerId: string; address: string };
const slots: Slot[] = [];
const pools = new Set<pg.Pool>();
const running = new Set<ChildProcess>();
const urlFor = (address: string, database: string) => `postgresql://postgres:${password}@${address}/${database}`;
function openPool(address: string, database: string) {
  const pool = new pg.Pool({ connectionString: urlFor(address, database), max: 1, connectionTimeoutMillis: 1000 });
  pools.add(pool);
  return pool;
}
async function closePool(pool: pg.Pool) { pools.delete(pool); await pool.end(); }

/** Loads the real application schema and exercises the migrations into the slot's own `websuli_test`. */
async function loadSchema(pool: pg.Pool, ddl: string) {
  await pool.query(ddl);
  // This database was created above, has no external data, and is owned by this run.
  // Exercise the additive migration from the preceding schema, then its repeatability.
  await pool.query("DROP TABLE lesson_attempts");
  const migration = await readFile(new URL("../migrations/0016_lesson_attempts.sql", import.meta.url), "utf8");
  await pool.query(migration);
  await pool.query(migration);
  await pool.query("ALTER TABLE coupons DROP COLUMN quiz_snapshot, DROP COLUMN quiz_answers");
  const couponMigration = await readFile(new URL("../migrations/0017_coupon_quiz_answers.sql", import.meta.url), "utf8");
  await pool.query(couponMigration);
  await pool.query(couponMigration);
  await pool.query("ALTER TABLE knowledge_maps DROP COLUMN classification");
  const sourceMigration = await readFile(new URL("../migrations/0018_source_classification.sql", import.meta.url), "utf8");
  await pool.query(sourceMigration);
  await pool.query(sourceMigration);
  const workflowMigration = await readFile(new URL("../migrations/0019_lesson_workflow_runs.sql", import.meta.url), "utf8");
  await pool.query(workflowMigration);
  await pool.query(workflowMigration);
  const skillMigration = await readFile(new URL("../migrations/0020_lesson_skill_learning.sql", import.meta.url), "utf8");
  await pool.query(skillMigration);
  await pool.query(skillMigration);
  // Erőforrás S2b: a futás→job keresés generált oszlopa (0036) a migrációs fájlból, kétszer — idempotens.
  const resourceIdMigration = await readFile(new URL("../migrations/0036_workflow_resource_id.sql", import.meta.url), "utf8");
  await pool.query(resourceIdMigration);
  await pool.query(resourceIdMigration);
  // S8: the outcome table from the migration file itself (not the schema export), twice.
  await pool.query("DROP TABLE catalog_item_outcomes");
  const outcomeMigration = await readFile(new URL("../migrations/0023_catalog_item_outcomes.sql", import.meta.url), "utf8");
  await pool.query(outcomeMigration);
  await pool.query(outcomeMigration);
  // Websuli Design §7: the review tables from the migration file itself (not the schema export), twice.
  await pool.query("DROP TABLE review_events; DROP TABLE review_states");
  const reviewMigration = await readFile(new URL("../migrations/0027_review_states.sql", import.meta.url), "utf8");
  await pool.query(reviewMigration);
  await pool.query(reviewMigration);
  // Ikonkészlet: the design_assets table from the migration file itself (not the schema export), twice.
  await pool.query("DROP TABLE design_assets");
  const designMigration = await readFile(new URL("../migrations/0028_design_assets.sql", import.meta.url), "utf8");
  await pool.query(designMigration);
  await pool.query(designMigration);
  // Arculati bank: 0029 (topic + bővített kind CHECK) a 0028 után, kétszer — idempotens.
  const topicMigration = await readFile(new URL("../migrations/0029_design_assets_topic.sql", import.meta.url), "utf8");
  await pool.query(topicMigration);
  await pool.query(topicMigration);
  // Tanulói eredmény e-mail: 0030 a migrációs fájlból (nem a séma-exportból), kétszer — idempotens.
  await pool.query("DROP TABLE lesson_result_emails");
  const resultMigration = await readFile(new URL("../migrations/0030_lesson_result_emails.sql", import.meta.url), "utf8");
  await pool.query(resultMigration);
  await pool.query(resultMigration);
  // Napi emlékeztető: 0031 (tanulónév-oszlop + ismétlésvédelmi tábla) a migrációs fájlból, kétszer — idempotens.
  await pool.query("DROP TABLE daily_reminder_emails; ALTER TABLE extra_email_addresses DROP COLUMN student_name");
  const reminderMigration = await readFile(new URL("../migrations/0031_daily_reminders.sql", import.meta.url), "utf8");
  await pool.query(reminderMigration);
  await pool.query(reminderMigration);
  // S4b: a feladatszintű eredmény táblája (0037) a migrációs fájlból (nem a séma-exportból), kétszer — idempotens.
  await pool.query("DROP TABLE task_results");
  const taskResultsMigration = await readFile(new URL("../migrations/0037_task_results.sql", import.meta.url), "utf8");
  await pool.query(taskResultsMigration);
  await pool.query(taskResultsMigration);
  // Adventi naptár S2a: az adventi táblák (0042) a player_accounts-ra hivatkoznak, ezért az eldobható adatbázisban előbb ezek
  // törlődnek; a 0040 után a 0042 migrációs fájl hozza létre őket újra.
  await pool.query("DROP TABLE advent_announcements; DROP TABLE advent_progress");
  // JM7a: a játékos-fiók táblái (0040) a migrációs fájlból (nem a séma-exportból), kétszer — idempotens.
  // Előfizetés F2: the billing tables (0058, re-created at the end) reference player_accounts — dropped first.
  // Előfizetés F8: the own-material tables (0064, re-created at the end) reference the family and billing tables — dropped first.
  await pool.query("DROP TABLE own_material_credits, own_material_files, own_material_requests; ALTER TABLE html_files DROP COLUMN family_id");
  await pool.query("DROP TABLE billing_documents, billing_refunds, billing_withdrawals, billing_mails, billing_events, billing_payments, billing_subscriptions, billing_orders, billing_accounts");
  // Előfizetés S2a: the family tables (0055, re-created at the end) reference player_accounts — dropped first.
  await pool.query("DROP TABLE family_pair_codes; DROP TABLE family_children; DROP TABLE family_consents; DROP TABLE families");
  await pool.query("DROP TABLE player_auth_codes; DROP TABLE player_accounts");
  const playerMigration = await readFile(new URL("../migrations/0040_player_accounts.sql", import.meta.url), "utf8");
  await pool.query(playerMigration);
  await pool.query(playerMigration);
  // Adventi naptár S2a: az előrehaladás és az értesítő-foglalás táblái (0042) a migrációs fájlból, kétszer — idempotens.
  const adventMigration = await readFile(new URL("../migrations/0042_advent_progress.sql", import.meta.url), "utf8");
  await pool.query(adventMigration);
  await pool.query(adventMigration);
  // S8b: a leckehangok táblája (0043) a migrációs fájlból (nem a séma-exportból), kétszer — idempotens.
  await pool.query("DROP TABLE lesson_tts_audio");
  const ttsAudioMigration = await readFile(new URL("../migrations/0043_lesson_tts_audio.sql", import.meta.url), "utf8");
  await pool.query(ttsAudioMigration);
  await pool.query(ttsAudioMigration);
  // Copilot-review #418: a kisfilm-média árvasági oszlopa (0044) a migrációs fájlból (nem a séma-exportból), kétszer — idempotens.
  await pool.query("ALTER TABLE lesson_clip_media DROP COLUMN orphaned_at");
  const clipOrphanMigration = await readFile(new URL("../migrations/0044_lesson_clip_media_orphaned.sql", import.meta.url), "utf8");
  await pool.query(clipOrphanMigration);
  await pool.query(clipOrphanMigration);
  // P-020: a postafiók-kulcs (generált oszlop) + ütközés-jelölő + részleges egyedi index (0045) a migrációs fájlból, kétszer —
  // idempotens. A player_accounts a 0040-ből jött létre (fent), így az oszlopok itt, a migrációból kerülnek rá.
  const emailKeyMigration = await readFile(new URL("../migrations/0045_player_email_key.sql", import.meta.url), "utf8");
  await pool.query(emailKeyMigration);
  await pool.query(emailKeyMigration);
  // #1986: a tananyagcsoportok (0046) a migrációs fájlból (a tulajdonosi hozzárendeléssel együtt), kétszer — idempotens.
  await pool.query("DROP TABLE track_assignments; ALTER TABLE html_files DROP COLUMN tracks");
  const tracksMigration = await readFile(new URL("../migrations/0046_material_tracks.sql", import.meta.url), "utf8");
  await pool.query(tracksMigration);
  await pool.query(tracksMigration);
  // U4a: az összevont eredménylevél félretételi táblája (0047) a migrációs fájlból, kétszer — idempotens.
  await pool.query("DROP TABLE lesson_result_pending");
  const pendingMigration = await readFile(new URL("../migrations/0047_lesson_result_pending.sql", import.meta.url), "utf8");
  await pool.query(pendingMigration);
  await pool.query(pendingMigration);
  // U4b review #586: a kézbesítés tartós nyoma (0048), kétszer — idempotens.
  const deliveryMigration = await readFile(new URL("../migrations/0048_lesson_result_pending_delivery.sql", import.meta.url), "utf8");
  await pool.query(deliveryMigration);
  await pool.query(deliveryMigration);
  // D1H-1: a forrás kivágott képei (0049) a migrációs fájlból, kétszer — idempotens.
  await pool.query("DROP TABLE lesson_source_images");
  const sourceImagesMigration = await readFile(new URL("../migrations/0049_lesson_source_images.sql", import.meta.url), "utf8");
  await pool.query(sourceImagesMigration);
  await pool.query(sourceImagesMigration);
  // EMAIL-FELBESZAKADT-DEPLOY: the partial-mail handoff tables (0050) from the migration file itself, twice — idempotent.
  await pool.query("DROP TABLE IF EXISTS lesson_result_partial_handoff; DROP TABLE IF EXISTS lesson_result_learner_finals");
  const handoffMigration = await readFile(new URL("../migrations/0050_lesson_result_partial_handoff.sql", import.meta.url), "utf8");
  await pool.query(handoffMigration);
  await pool.query(handoffMigration);
  // KISFILM-KLIP-HANG-TAROLAS: the clip voice column (0052) from the migration file itself, twice — idempotent.
  await pool.query("ALTER TABLE lesson_clips DROP COLUMN IF EXISTS voice");
  const clipVoiceMigration = await readFile(new URL("../migrations/0052_lesson_clip_voice.sql", import.meta.url), "utf8");
  await pool.query(clipVoiceMigration);
  await pool.query(clipVoiceMigration);
  // Előfizetés S2a: the family tables (0055) from the migration file itself, twice — idempotent.
  await pool.query("ALTER TABLE learners DROP COLUMN family_managed");
  // The name rule of 0032 lives only in that migration (not in the schema export): 0055 must replace it.
  await pool.query("CREATE UNIQUE INDEX learners_name_lower_unique ON learners (lower(name))");
  const familyMigration = await readFile(new URL("../migrations/0055_families.sql", import.meta.url), "utf8");
  await pool.query(familyMigration);
  await pool.query(familyMigration);
  const pairCodeMigration = await readFile(new URL("../migrations/0056_family_pair_codes.sql", import.meta.url), "utf8");
  await pool.query(pairCodeMigration);
  await pool.query(pairCodeMigration);
  const resultEmailsMigration = await readFile(new URL("../migrations/0057_family_result_emails.sql", import.meta.url), "utf8");
  await pool.query("ALTER TABLE families DROP COLUMN IF EXISTS result_emails");
  await pool.query(resultEmailsMigration);
  await pool.query(resultEmailsMigration);
  // Előfizetés F2: the billing tables (0058) from the migration file itself, twice — idempotent.
  const billingMigration = await readFile(new URL("../migrations/0058_billing.sql", import.meta.url), "utf8");
  await pool.query(billingMigration);
  await pool.query(billingMigration);
  const checkoutMigration = await readFile(new URL("../migrations/0060_billing_checkout.sql", import.meta.url), "utf8");
  await pool.query(checkoutMigration);
  await pool.query(checkoutMigration);
  const billingMailsMigration = await readFile(new URL("../migrations/0061_billing_mails.sql", import.meta.url), "utf8");
  await pool.query(billingMailsMigration);
  await pool.query(billingMailsMigration);
  const withdrawalsMigration = await readFile(new URL("../migrations/0062_billing_withdrawals.sql", import.meta.url), "utf8");
  await pool.query(withdrawalsMigration);
  await pool.query(withdrawalsMigration);
  const documentsMigration = await readFile(new URL("../migrations/0063_billing_documents.sql", import.meta.url), "utf8");
  await pool.query(documentsMigration);
  await pool.query(documentsMigration);
  // Előfizetés F1: the paid / free column (0059) from the migration file itself, twice — idempotent.
  await pool.query("ALTER TABLE html_files DROP COLUMN access_level");
  const accessMigration = await readFile(new URL("../migrations/0059_material_access.sql", import.meta.url), "utf8");
  await pool.query(accessMigration);
  await pool.query(accessMigration);
  const ownMaterialsMigration = await readFile(new URL("../migrations/0064_own_materials.sql", import.meta.url), "utf8");
  await pool.query(ownMaterialsMigration);
  await pool.query(ownMaterialsMigration);
  const purchasesMigration = await readFile(new URL("../migrations/0065_billing_purchases.sql", import.meta.url), "utf8");
  await pool.query(purchasesMigration);
  await pool.query(purchasesMigration);
}

/** Waits for the slot's server, migrates `websuli_test`, then turns it into the slot's template. */
async function prepareSlot(slot: Slot, ddl: string) {
  const pool = openPool(slot.address, TEST_DATABASE);
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try { await pool.query("select 1"); ready = true; break; }
    catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  if (!ready) throw new Error("Disposable PostgreSQL did not become ready");
  await loadSchema(pool, ddl);
  await closePool(pool);
  const admin = openPool(slot.address, "postgres");
  await admin.query(`ALTER DATABASE "${TEST_DATABASE}" RENAME TO "${TEMPLATE_DATABASE}"`);
  await closePool(admin);
}

/** Gives the next file of the slot a fresh database cloned from the migrated template. */
async function freshDatabase(slot: Slot) {
  const admin = openPool(slot.address, "postgres");
  try { for (const statement of freshDatabaseStatements()) await admin.query(statement); }
  finally { await closePool(admin); }
}

/** One integration file on the slot's fresh database; its output is printed in one block when it ends. */
async function runFile(file: string, slot: Slot): Promise<{ file: string; status: number; ms: number; counts: TestCounts | null }> {
  await freshDatabase(slot);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "--test", "--test-reporter=spec", file], {
      cwd, env: { ...env, DATABASE_URL: urlFor(slot.address, TEST_DATABASE), NODE_ENV: "test", WEBSULI_DISPOSABLE_DB: slot.name },
      windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    running.add(child);
    let output = "";
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
    child.once("error", error => { running.delete(child); reject(error); });
    child.once("close", status => {
      running.delete(child);
      const ms = Date.now() - started;
      process.stdout.write(`\n# ${file} — ${(ms / 1000).toFixed(1)} s, exit ${status ?? 1}\n${output.replaceAll(password, "[redacted]")}`);
      resolve({ file, status: status ?? 1, ms, counts: parseCounts(output) });
    });
  });
}

try {
  const ddl = command(process.execPath, ["node_modules/drizzle-kit/bin.cjs", "export", "--dialect=postgresql", "--schema=./shared/schema.ts"]);
  for (let i = 0; i < INTEGRATION_CONCURRENCY; i++) {
    const name = `websuli-learning-test-${randomBytes(6).toString("hex")}`;
    const containerId = command(docker, ["run", "--rm", "-d", "--name", name, "-e", "POSTGRES_PASSWORD", "-e", `POSTGRES_DB=${TEST_DATABASE}`, "-p", "127.0.0.1::5432", "postgres:17"]);
    if (!/^[a-f0-9]{64}$/.test(containerId)) throw new Error("Unexpected container identity");
    slots.push({ name, containerId, address: "" });
    const address = command(docker, ["port", containerId, "5432/tcp"]);
    if (!/^127\.0\.0\.1:\d+$/.test(address)) throw new Error("Database must bind only to loopback");
    slots[i].address = address;
  }
  await Promise.all(slots.map(slot => prepareSlot(slot, ddl)));
  console.log(`Disposable PostgreSQL 17 ready; real application schema loaded (${slots.length} isolated databases, one file each at a time).`);
  const started = Date.now();
  const results = await new Promise<Awaited<ReturnType<typeof runFile>>[]>((resolve, reject) => {
    // The whole parallel run shares the budget. History: 120 → 300 → 480 s (JM7a, advent S2b); owner decision 2026-12-02
    // (CI-SAJAT-FUTTATO): 480 → 600 s; gate:full runs it under the repo lock. LEARNING-DB-GYORSITAS (2026-12-09, measured):
    // serial 316–577 s → bounded parallel files; if the headroom shrinks again, speed the tests up, never raise this limit.
    const timeout = setTimeout(() => { for (const child of running) child.kill(); reject(new Error("Database integration tests timed out")); }, 600_000);
    runBounded(INTEGRATION_FILES, slots.length, (file, slot) => runFile(file, slots[slot]))
      .then(value => { clearTimeout(timeout); resolve(value); }, error => { clearTimeout(timeout); reject(error); });
  });
  const total = sumCounts(results.flatMap(result => result.counts ? [result.counts] : []));
  const broken = results.filter(result => result.status !== 0 || !result.counts);
  // LEARNINGDB-SKIP-OR (review #869): a skipped / todo integration test proves nothing — it must not read as green.
  const unproven = results.filter(result => result.counts && result.counts.skipped + result.counts.todo > 0);
  console.log("\n# per-file wall time (s): " + [...results].sort((a, b) => b.ms - a.ms).map(r => `${r.file.replace(/^tests\//, "")} ${(r.ms / 1000).toFixed(1)}`).join(", "));
  for (const key of ["tests", "suites", "pass", "fail", "cancelled", "skipped", "todo"] as const) console.log(`ℹ ${key} ${total[key]}`);
  console.log(`ℹ duration_ms ${Date.now() - started}`);
  if (broken.length) console.error(`Failed integration files: ${broken.map(result => result.file).join(", ")}`);
  if (unproven.length) console.error(`Skipped / todo integration tests: ${unproven.map(result => result.file).join(", ")}`);
  process.exitCode = broken.length || unproven.length ? 1 : 0;
} catch (error) {
  // Do not print an error object that could include a child environment/connection URL.
  console.error(error instanceof Error ? error.message.replaceAll(password, "[redacted]") : "Database test harness failed");
  process.exitCode = 1;
} finally {
  for (const child of running) child.kill();
  await Promise.allSettled([...pools].map(pool => pool.end()));
  for (const slot of slots) {
    try { command(docker, ["stop", "--time", "2", slot.containerId]); }
    catch { console.error(`Could not stop disposable database ${slot.name}`); }
  }
  if (slots.length) console.log("Owned disposable database removed.");
}
