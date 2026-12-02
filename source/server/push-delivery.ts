/**
 * P-054 J8 (docs/specs/2026-12-02-or-j8-push-e2e.md): web push delivery with a send-time guard. The stored endpoint and keys are
 * re-validated before EVERY send (rows stored before the subscribe-time check could point anywhere — SSRF); an invalid row is
 * not sent to and is removed. 404 / 410 remove the subscription; `removed` counts only deletions that succeeded. Sends run with
 * bounded concurrency.
 */
import { validatePushEndpoint, validatePushKeys } from "./lib/push-endpoint";
import { logger } from "./lib/logger";

export type StoredPushSubscription = { endpoint: string; keys: unknown };
export type PushSendDeps = {
  send(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string): Promise<void>;
  remove(endpoint: string): Promise<void>;
  log?: (message: string) => void;
};
export type PushDeliveryResult = { sent: number; failed: number; skipped: number; removed: number; total: number };

const hostOf = (endpoint: string) => { try { return new URL(endpoint).hostname; } catch { return "?"; } };
const statusOf = (error: unknown) =>
  error && typeof error === "object" && "statusCode" in error && typeof (error as { statusCode: unknown }).statusCode === "number"
    ? (error as { statusCode: number }).statusCode : null;

export async function deliverPush(subs: readonly StoredPushSubscription[], payload: string, deps: PushSendDeps, opts: { concurrency?: number } = {}): Promise<PushDeliveryResult> {
  const log = deps.log ?? ((m: string) => logger.info(m));
  const result: PushDeliveryResult = { sent: 0, failed: 0, skipped: 0, removed: 0, total: subs.length };
  const queue = [...subs];
  // Review #791: success is reported (counter + log) only after the row is really deleted; a failed deletion is logged with the
  // host only — the endpoint path is a per-device token and never reaches the log.
  const tryRemove = async (endpoint: string): Promise<boolean> => {
    try {
      await deps.remove(endpoint);
      result.removed++;
      return true;
    } catch (error) {
      log(`[PUSH] törlés sikertelen (${hostOf(endpoint)}): ${error instanceof Error ? error.name : "ismeretlen hiba"}`);
      return false;
    }
  };
  const worker = async () => {
    for (let sub = queue.shift(); sub; sub = queue.shift()) {
      const endpoint = validatePushEndpoint(sub.endpoint);
      const keys = validatePushKeys(sub.keys);
      if (!endpoint || !keys) {
        result.skipped++;
        if (await tryRemove(sub.endpoint)) log(`[PUSH] érvénytelen tárolt feliratkozás (${hostOf(sub.endpoint)}) — nincs küldés, törölve`);
        continue;
      }
      try {
        await deps.send({ endpoint, keys }, payload);
        result.sent++;
      } catch (error) {
        result.failed++;
        const status = statusOf(error);
        log(`[PUSH] küldés sikertelen (${hostOf(endpoint)}): ${status ?? (error instanceof Error ? error.message : String(error))}`);
        if (status === 404 || status === 410) await tryRemove(sub.endpoint);
      }
    }
  };
  const n = Math.max(1, Math.min(opts.concurrency ?? 8, subs.length || 1));
  await Promise.all(Array.from({ length: n }, worker));
  return result;
}
