/**
 * P-054 J6 (docs/specs/2026-12-02-or-j6-fejlesztoi-usd-plafon.md): developer USD cap for local scripts that make paid model calls.
 * Every paid call goes through `LessonConversation.prototype.send`; the cap wraps it: BEFORE a call `spent >= cap` throws
 * `UsdCapError`, AFTER a call its cost is added to a JSON ledger (written after every call; earlier runs in the same ledger count,
 * so a restart does not reset the budget). Opus uses one-hour cache writes, Astra uses the reported write lifetimes.
 */
import { closeSync, existsSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { LessonConversation, type ModelReply } from "../../server/studio/single-run/conversation";
import { PRICE_PER_MTOK } from "../../shared/run-budget";
import { astraCostUsd } from "../../shared/astra-price";

/** Legacy GPT requests (Sol) per million tokens: no cache-write surcharge. */
const GPT_PRICE_PER_MTOK = { input: 2, cached: 0.2, cacheWrite: 2, output: 10 } as const;

export class UsdCapError extends Error {
  constructor(readonly spent: number, readonly cap: number) {
    super(`USD-PLAFON: ${spent.toFixed(4)} >= ${cap}`);
    this.name = "UsdCapError";
  }
}

export function replyCostUsd(reply: Partial<ModelReply> & Pick<ModelReply, "model">): number {
  const u = reply.usage;
  if (!u) return 0;
  if (reply.model === "gpt-6.3-astra") {
    return astraCostUsd(u.input, u.cachedInput ?? 0, u.output, u.cacheWrite, u.cacheWrite12h);
  }
  const p = reply.model.startsWith("claude") ? PRICE_PER_MTOK : GPT_PRICE_PER_MTOK;
  const cached = u.cachedInput ?? 0, write = u.cacheWrite ?? 0;
  const plain = Math.max(0, u.input - cached - write);
  return (plain * p.input + cached * p.cached + write * p.cacheWrite + u.output * p.output) / 1e6;
}

export function usdCapFromEnv(env: Readonly<Record<string, string | undefined>>, fallback: number): number {
  const raw = env.WEBSULI_USD_CAP?.trim();
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`WEBSULI_USD_CAP érvénytelen (${raw}): pozitív USD-összeg kell.`);
  return n;
}

type Ledger = { cap: number; label: string; items: Record<string, { usd: number; calls: number }>; updatedAt: string };

export type UsdCapHandle = {
  spent(): number;
  /** Following calls are booked under this item (e.g. one lesson). */
  setItem(name: string): void;
  /** Look-ahead before starting a unit of work: would `spent + upper` stay within the cap? */
  canStart(upper: number): boolean;
  uninstall(): void;
};

const LOCK_STALE_MS = 60_000;
const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Review #784: processes sharing one ledger (same output folder) must not overwrite each other's spending. Every read-modify-write
 * runs under an exclusive lock file (`<ledger>.lock`, O_EXCL; a lock older than 60 s is considered stale) and re-reads the file.
 */
function withLedgerLock<T>(ledgerPath: string, work: () => T): T {
  const lock = `${ledgerPath}.lock`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    try { closeSync(openSync(lock, "wx")); break; } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try { if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) { rmSync(lock, { force: true }); continue; } } catch { continue; }
      if (Date.now() > deadline) throw new Error(`USD-főkönyv zárolása nem sikerült: ${lock}`, { cause: error });
      sleepSync(25);
    }
  }
  try { return work(); } finally { rmSync(lock, { force: true }); }
}

export function installUsdCap(opts: { cap: number; ledgerPath: string; label: string }): UsdCapHandle {
  const read = (): Ledger => existsSync(opts.ledgerPath)
    ? { ...(JSON.parse(readFileSync(opts.ledgerPath, "utf8")) as Ledger), cap: opts.cap, label: opts.label }
    : { cap: opts.cap, label: opts.label, items: {}, updatedAt: new Date().toISOString() };
  const write = (ledger: Ledger) => {
    ledger.updatedAt = new Date().toISOString();
    const tmp = `${opts.ledgerPath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(ledger, null, 1));
    renameSync(tmp, opts.ledgerPath);
  };
  let item = "default";
  const total = (ledger: Ledger) => Object.values(ledger.items).reduce((s, e) => s + e.usd, 0);
  // Always the file's current state (another process may have spent in the meantime).
  const spent = () => withLedgerLock(opts.ledgerPath, () => total(read()));
  withLedgerLock(opts.ledgerPath, () => write(read()));
  const original = LessonConversation.prototype.send;
  LessonConversation.prototype.send = async function (this: LessonConversation, ...args: Parameters<typeof original>) {
    const before = spent();
    if (before >= opts.cap) throw new UsdCapError(before, opts.cap);
    const reply = await original.apply(this, args);
    const cost = replyCostUsd(reply);
    withLedgerLock(opts.ledgerPath, () => {
      const ledger = read();
      const e = (ledger.items[item] ??= { usd: 0, calls: 0 });
      e.usd += cost;
      e.calls++;
      write(ledger);
    });
    return reply;
  };
  return {
    spent,
    setItem: (name) => { item = name; },
    canStart: (upper) => spent() + upper <= opts.cap,
    uninstall: () => { LessonConversation.prototype.send = original; },
  };
}
