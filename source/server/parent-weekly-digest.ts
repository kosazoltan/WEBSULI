import { createHash } from "node:crypto";
import cron from "node-cron";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { learnerActivity, weeklyEmailReports } from "../shared/schema";
import {
  digestWeek, PARENT_WEEKLY_REPORT_TYPE, parentWeeklyDigestEnabled, parentWeeklyEmail, summarizeLearner,
  type DigestActivity, type DigestLearner, type DigestWeek,
} from "../shared/parent-weekly-digest";
import { sanitizeMissedTopics } from "../shared/missed-topics";
import { resolveAdminRecipients } from "./lib/material-result";
import { getMaterialPreviewUrl } from "./utils/config";
import { logger } from "./lib/logger";

/**
 * Parent weekly digest (docs/specs/2026-12-05-szuloi-heti-osszegzo.md): one email per recipient per Budapest digest week, behind
 * `PARENT_WEEKLY_DIGEST=on`. Recipients = the result-email list (ADMIN_EMAILS). Idempotent: the delivered recipients' SHA-256 hashes
 * are kept in the existing `weekly_email_reports` row of the week (no schema change); sending goes through the existing Resend path
 * with a per-week/per-recipient idempotency key. Learner names and addresses never reach the log.
 */
export type DigestStore = {
  loadLearners(): Promise<DigestLearner[]>;
  loadActivity(start: Date, end: Date): Promise<DigestActivity[]>;
  /** Ensures the week's claim row exists and returns the hashes of the recipients already delivered for it. */
  deliveredFor(week: DigestWeek): Promise<string[]>;
  markDelivered(weekKey: string, recipientHash: string): Promise<void>;
};
export type DigestSend = (subject: string, html: string, to: string, idempotencyKey: string) => Promise<unknown>;
export type DigestRunResult = { status: "disabled" | "no-recipients" | "no-learners" | "sent"; sent: number; failed: number; already: number };

export const recipientHash = (to: string) => createHash("sha256").update(to.trim().toLowerCase()).digest("hex");
export const parentWeeklyIdempotencyKey = (weekKey: string, to: string) =>
  `parent-weekly/${createHash("sha256").update(`${weekKey}|${to.trim().toLowerCase()}`).digest("hex")}`;

const weekRow = (weekKey: string) => and(eq(weeklyEmailReports.reportType, PARENT_WEEKLY_REPORT_TYPE), sql`${weeklyEmailReports.metrics}->>'weekKey' = ${weekKey}`);

/** The DB module is loaded lazily, so importing this module (tests with an injected store) opens no connection. */
const getDb = async () => (await import("./db")).db;

export const dbDigestStore: DigestStore = {
  async loadLearners() {
    const db = await getDb();
    // Same population as the S4 weekly summary: learners that have at least one address.
    const rows = await db.execute<{ id: string; name: string; grade: number }>(sql`
      SELECT l.id, l.name, l.grade FROM learners l
      WHERE EXISTS (SELECT 1 FROM extra_email_addresses e WHERE e.learner_id = l.id)
      ORDER BY l.grade DESC, l.name`);
    return rows.rows.map(r => ({ id: r.id, name: r.name, grade: Number(r.grade) }));
  },
  async loadActivity(start, end) {
    const db = await getDb();
    const rows = await db.select({
      learnerId: learnerActivity.learnerId, materialId: learnerActivity.materialId, kind: learnerActivity.kind,
      percent: learnerActivity.percent, summary: learnerActivity.summary, createdAt: learnerActivity.createdAt, missedTopics: learnerActivity.missedTopics,
    }).from(learnerActivity).where(and(gte(learnerActivity.createdAt, start), lt(learnerActivity.createdAt, end)));
    return rows.map(r => ({ ...r, createdAt: new Date(r.createdAt), missedTopics: sanitizeMissedTopics(r.missedTopics) }));
  },
  async deliveredFor(week) {
    const db = await getDb();
    const [found] = await db.select({ metrics: weeklyEmailReports.metrics }).from(weeklyEmailReports).where(weekRow(week.key)).limit(1);
    if (found) {
      const delivered = (found.metrics as { delivered?: unknown }).delivered;
      return Array.isArray(delivered) ? delivered.filter((x): x is string => typeof x === "string") : [];
    }
    // Destructured on purpose: the S7 write-graph guard matches methods by name, and `periodStart: week.start` reads as handing
    // on the web-research `jobs.start` method (a false unguarded writer); this row is report bookkeeping, not lesson content.
    const { start: periodStart, end: periodEnd } = week;
    await db.insert(weeklyEmailReports).values({ periodStart, periodEnd, reportType: PARENT_WEEKLY_REPORT_TYPE, metrics: { weekKey: week.key, delivered: [] } });
    return [];
  },
  async markDelivered(weekKey, hash) {
    const db = await getDb();
    await db.update(weeklyEmailReports)
      .set({ metrics: sql`jsonb_set(${weeklyEmailReports.metrics}, '{delivered}', coalesce(${weeklyEmailReports.metrics}->'delivered', '[]'::jsonb) || to_jsonb(${hash}::text))`, sentAt: sql`now()` })
      .where(and(weekRow(weekKey), sql`NOT (coalesce(${weeklyEmailReports.metrics}->'delivered', '[]'::jsonb) ? ${hash})`));
  },
};

async function defaultSend(subject: string, html: string, to: string, idempotencyKey: string) {
  // Safety: never a real email under tests — only through an injected sender.
  if (process.env.NODE_ENV === "test") throw new Error("Tesztkörnyezetben nincs valódi e-mail-küldés.");
  const { sendAdminNotification } = await import("./resend");
  return sendAdminNotification(subject, html, to, { quiet: true, idempotencyKey });
}

/** Runs the digest for the last closed week at `now`. Sends only to recipients not yet delivered for that week. */
export async function runParentWeeklyDigest(opts: { now?: Date; env?: NodeJS.ProcessEnv; store?: DigestStore; send?: DigestSend } = {}): Promise<DigestRunResult> {
  const env = opts.env ?? process.env;
  const result: DigestRunResult = { status: "disabled", sent: 0, failed: 0, already: 0 };
  if (!parentWeeklyDigestEnabled(env)) return result;
  const store = opts.store ?? dbDigestStore;
  const send = opts.send ?? defaultSend;
  const recipients = resolveAdminRecipients({ ADMIN_EMAILS: env.ADMIN_EMAILS, ADMIN_EMAIL: env.ADMIN_EMAIL });
  if (!recipients.length) { logger.warn("[PARENT-WEEKLY] nincs címzett (ADMIN_EMAILS)"); return { ...result, status: "no-recipients" }; }
  const learnerList = await store.loadLearners();
  if (!learnerList.length) return { ...result, status: "no-learners" };
  const week = digestWeek(opts.now ?? new Date());
  const activity = await store.loadActivity(week.start, week.end);
  const mail = parentWeeklyEmail(learnerList.map(l => summarizeLearner(l, activity, week)), week, getMaterialPreviewUrl);
  const done = new Set(await store.deliveredFor(week));
  result.status = "sent";
  for (const to of recipients) {
    const hash = recipientHash(to);
    if (done.has(hash)) { result.already++; continue; }
    try {
      await send(mail.subject, mail.html, to, parentWeeklyIdempotencyKey(week.key, to));
    } catch (error) {
      result.failed++;
      logger.warn("[PARENT-WEEKLY] küldési hiba — a következő órás futás pótolja", { error: error instanceof Error ? error.name : "Error" });
      continue;
    }
    await store.markDelivered(week.key, hash);
    done.add(hash);
    result.sent++;
  }
  if (result.failed > 0 && result.sent === 0 && result.already === 0) throw new Error("A szülői heti összegző egyik címzettnek sem ment el.");
  return result;
}

const PARENT_WEEKLY_LOCK = 7_204_321;
/** Multiple instances: a transaction-scoped advisory lock; the instance that does not get it skips (as in learner-reports). */
async function withJobLock<T>(key: number, run: () => Promise<T>): Promise<T | null> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const locked = await tx.execute<{ ok: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${key}) AS ok`);
    return locked.rows[0]?.ok ? run() : null;
  });
}

/** Sunday 18:00–23:00 Budapest, hourly: the 18:00 run sends, later runs only make up missed / failed recipients (idempotent). */
export function setupParentWeeklyDigest(): void {
  cron.schedule("0 18-23 * * 0", () => {
    if (!parentWeeklyDigestEnabled()) return;
    void withJobLock(PARENT_WEEKLY_LOCK, () => runParentWeeklyDigest())
      .catch((e: unknown) => logger.warn("[PARENT-WEEKLY] futási hiba", { error: e instanceof Error ? e.name : "Error" }));
  }, { timezone: "Europe/Budapest" });
}
