/**
 * Playwright e2e on a disposable PostgreSQL (docs/specs/2026-10-17-e2e-eldobhato-adatbazis.md).
 * Never loads project ENV files: its own postgres:17 container on loopback, migrations + e2e seed, then the Playwright suite
 * with WEBSULI_E2E=1. Extra arguments go to `playwright test` (e.g. `npm run test:e2e -- tests/websuli.spec.ts`).
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import pg from "pg";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const docker = process.platform === "win32" ? "docker.exe" : "docker";
const name = `websuli-e2e-${randomBytes(6).toString("hex")}`;
const password = randomBytes(24).toString("hex");
const env: NodeJS.ProcessEnv = { ...process.env, POSTGRES_PASSWORD: password };
delete env.DATABASE_URL; delete env.DEV_DATABASE_URL; delete env.NEON_DATABASE_URL;
// E2E-REPO-ZAR (owner #320/#321, docs/specs/2026-12-03-e2e-repo-zar.md): every test:e2e run takes the per-repo E2E lock, so a
// manual / sub-agent run queues behind the gate's E2E instead of running beside it (measured 12-04: a parallel targeted run made
// an admin page miss its 5 s load). Under gate:e2e the harness inherits the lock (GATE_E2E_LOCK_HELD = the holder's pid).
// #858: an own run also holds the exclusive nehez.sh lock (owner rule E2E-UNIT-NEM-FED) and gets the S6.7 worker budget as
// --workers (scripts/qa/e2e-harness-lock.mjs); every child is recorded in the lock and its tree is stopped before release.
const harnessLock = await import("../../scripts/qa/e2e-harness-lock.mjs");
let locks: Awaited<ReturnType<typeof harnessLock.acquireHarnessLocks>>;
try {
  locks = await harnessLock.acquireHarnessLocks({ cwd, argv: process.argv.slice(2), log: (line: string) => console.log(`[E2E-HARNESS] ${line}`) });
} catch (error) {
  console.error(`[E2E-HARNESS] repo lock: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
const releaseLock = locks.release;
/** The running child (migrations, seed, Playwright) — a signal stops its whole tree before the lock is released. */
let active: ChildProcess | undefined;
const stopTree = (child: ChildProcess | undefined): Promise<void> => harnessLock.stopTree(child);
function command(file: string, args: string[]) {
  return execFileSync(file, args, { cwd, env, encoding: "utf8", windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
// The whole Playwright run is bounded (default 60 min). The local PR gate runs every UI spec that names a changed component in ONE
// worker (2026-11-23: 556 tests / 27 specs hit the 60-min cap with 549 passed and 0 failed) and raises it via WEBSULI_E2E_TIMEOUT_MIN.
export function playwrightTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const minutes = Number(env.WEBSULI_E2E_TIMEOUT_MIN);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 60) * 60_000;
}
function run(args: string[], childEnv: NodeJS.ProcessEnv, timeoutMs: number, label: string) {
  return new Promise<number>((resolve, reject) => {
    // POSIX: own process group, so the tree kill reaches the web server and workers (Windows: taskkill /T in stopTree).
    const child = spawn(process.execPath, args, { cwd, env: childEnv, windowsHide: true, stdio: "inherit", detached: process.platform !== "win32" });
    active = child;
    locks.setChild(child.pid);
    let timedOut = false;
    const timeout = setTimeout(() => {
      // child.kill() would end only the CLI and orphan the web server and workers: end the whole tree, wait for its exit,
      // and only then reject — the lock is released after this run, never while the workload still runs.
      timedOut = true;
      void stopTree(child).then(() => reject(new Error(`${label} timed out`)));
    }, timeoutMs);
    child.once("error", error => { clearTimeout(timeout); reject(error); });
    child.once("exit", status => { if (timedOut) return; clearTimeout(timeout); resolve(status ?? 1); });
  });
}
/** A free local port for the e2e web server, so a server another checkout left on 5000 cannot block the run. */
function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => typeof address === "object" && address ? resolve(address.port) : reject(new Error("No free port")));
    });
  });
}
let containerId = "";
let pool: pg.Pool | undefined;
let cleaned = false;
/** Idempotent: a normal finish and a signal both end here, the container is stopped once. */
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  if (/^[a-f0-9]{64}$/.test(containerId)) {
    try { command(docker, ["stop", "--time", "2", containerId]); console.log("[E2E-HARNESS] Owned disposable database removed."); }
    catch { console.error(`[E2E-HARNESS] A konténer leállítása nem sikerült: ${name}`); }
  }
}
// Review #296: Ctrl+C / SIGTERM esetén a finally nem fut — a jelkezelő is leállítja a saját konténert.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    console.error(`[E2E-HARNESS] ${signal} — a futó gyerek-folyamatfa és a saját konténer leállítása…`);
    // #858: stop the running child tree and wait for its exit BEFORE the lock is released.
    void stopTree(active).finally(() => {
      cleanup();
      releaseLock();
      process.exit(130);
    });
  });
}
try {
  containerId = command(docker, ["run", "--rm", "-d", "--name", name, "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_DB=websuli_e2e", "-p", "127.0.0.1::5432", "postgres:17"]);
  if (!/^[a-f0-9]{64}$/.test(containerId)) throw new Error("Unexpected container identity");
  const address = command(docker, ["port", containerId, "5432/tcp"]);
  if (!/^127\.0\.0\.1:\d+$/.test(address)) throw new Error("Database must bind only to loopback");
  const databaseUrl = `postgresql://postgres:${password}@${address}/websuli_e2e`;
  pool = new pg.Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 1000 });
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try { await pool.query("select 1"); ready = true; break; }
    catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  if (!ready) throw new Error("Disposable PostgreSQL did not become ready");
  await pool.end(); pool = undefined;
  console.log(`[E2E-HARNESS] Disposable PostgreSQL 17 ready: container ${name}, ${address} (loopback only).`);
  const dbEnv: NodeJS.ProcessEnv = { ...env, DATABASE_URL: databaseUrl, WEBSULI_DISPOSABLE_DB: name };
  // Same schema path as CI: the migration runner on an empty database, then the e2e seed.
  if (await run(["--import", "tsx", "server/migrate.ts"], dbEnv, 120_000, "Migrations") !== 0) throw new Error("Migrations failed");
  if (await run(["--import", "tsx", "tests/e2e-seed.ts"], dbEnv, 60_000, "E2E seed") !== 0) throw new Error("E2E seed failed");
  process.exitCode = await run(["node_modules/@playwright/test/cli.js", "test", ...locks.args], {
    ...dbEnv, WEBSULI_E2E: "1", WEBSULI_E2E_PORT: String(await freePort()), SESSION_SECRET: randomBytes(32).toString("hex"), PW_TEST_HTML_REPORT_OPEN: "never",
  }, playwrightTimeoutMs(), "Playwright");
} catch (error) {
  // Do not print an error object that could include a child environment/connection URL.
  console.error(error instanceof Error ? error.message.replaceAll(password, "[redacted]") : "E2E harness failed");
  process.exitCode = 1;
} finally {
  await pool?.end();
  cleanup();
  releaseLock();
}
