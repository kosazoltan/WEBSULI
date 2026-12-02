/**
 * P-054 J6 (docs/specs/2026-12-02-or-j6-fejlesztoi-usd-plafon.md): developer USD cap for local scripts that make paid model calls.
 * Every paid call goes through `LessonConversation.prototype.send`; the cap wraps it: BEFORE a call `spent >= cap` throws
 * `UsdCapError`, AFTER a call its cost is added to a JSON ledger (written after every call; earlier runs in the same ledger count,
 * so a restart does not reset the budget). Cache writes are priced separately at 2x input (`ttl: "1h"`, shared/run-budget.ts).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { LessonConversation, type ModelReply } from "../../server/studio/single-run/conversation";
import { PRICE_PER_MTOK } from "../../shared/run-budget";

/** GPT (fallback) per million tokens: no cache-write surcharge. */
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

export function installUsdCap(opts: { cap: number; ledgerPath: string; label: string }): UsdCapHandle {
  const ledger: Ledger = existsSync(opts.ledgerPath)
    ? { ...(JSON.parse(readFileSync(opts.ledgerPath, "utf8")) as Ledger), cap: opts.cap, label: opts.label }
    : { cap: opts.cap, label: opts.label, items: {}, updatedAt: new Date().toISOString() };
  let item = "default";
  const spent = () => Object.values(ledger.items).reduce((s, e) => s + e.usd, 0);
  const save = () => {
    ledger.updatedAt = new Date().toISOString();
    const tmp = `${opts.ledgerPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(ledger, null, 1));
    renameSync(tmp, opts.ledgerPath);
  };
  save();
  const original = LessonConversation.prototype.send;
  LessonConversation.prototype.send = async function (this: LessonConversation, ...args: Parameters<typeof original>) {
    const before = spent();
    if (before >= opts.cap) throw new UsdCapError(before, opts.cap);
    const reply = await original.apply(this, args);
    const e = (ledger.items[item] ??= { usd: 0, calls: 0 });
    e.usd += replyCostUsd(reply);
    e.calls++;
    save();
    return reply;
  };
  return {
    spent,
    setItem: (name) => { item = name; },
    canStart: (upper) => spent() + upper <= opts.cap,
    uninstall: () => { LessonConversation.prototype.send = original; },
  };
}
