/**
 * Régi naplósorok törlése (docs/specs/2026-12-27-naplo-torles.md). `LOG_RETENTION=on` nélkül csak megszámolja és naplózza, mi törlődne.
 */
import cron from "node-cron";
import type { Pool } from "pg";
import { LOG_RETENTION_DAYS } from "@shared/legal";
import { logger } from "./lib/logger";

/** Tábla és a kort adó oszlop; a hibanapló az utolsó előfordulástól számít. */
const LOGS = [["email_logs", "created_at"], ["error_logs", "last_seen_at"], ["material_views", "viewed_at"]] as const;
const BATCH = 5_000;

export type RetentionResult = { deleted: boolean; rows: Record<string, number | null> };
export const logRetentionOn = (env: NodeJS.ProcessEnv = process.env): boolean => env.LOG_RETENTION === "on";

export async function sweepLogs(pool: Pick<Pool, "query">, on: boolean, now: Date, batch = BATCH): Promise<RetentionResult> {
  // Az oszlopok időzóna nélküliek, UTC-ben: a szöveges alak nem függ a kiszolgáló időzónájától.
  const before = new Date(now.getTime() - LOG_RETENTION_DAYS * 86_400_000).toISOString().replace("Z", "");
  const rows: RetentionResult["rows"] = {};
  for (const [table, column] of LOGS) {
    try {
      let total = 0;
      if (on) {
        for (let n = batch; n === batch; total += n) {
          n = (await pool.query(`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE ${column} < $1::timestamp LIMIT $2) AND ${column} < $1::timestamp`, [before, batch])).rowCount ?? 0;
        }
      } else total = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE ${column} < $1::timestamp`, [before])).rows[0]!.n;
      rows[table] = total;
    } catch (error) {
      rows[table] = null;
      logger.error(`[LOG-RETENTION] ${table}: ${error instanceof Error ? error.name : "hiba"}`);
    }
  }
  logger.info(`[LOG-RETENTION] ${on ? "törölve" : "próba, törölhető"} (${LOG_RETENTION_DAYS} napnál régebbi): ${Object.entries(rows).map(([table, n]) => `${table} ${n ?? "hiba"}`).join(", ")}`);
  return { deleted: on, rows };
}

export function setupLogRetention(pool: Pick<Pool, "query">): void {
  if (process.env.NODE_ENV !== "production") return;
  cron.schedule("10 4 * * *", () => { void sweepLogs(pool, logRetentionOn(), new Date()); }, { timezone: "Europe/Budapest" });
}
