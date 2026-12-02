/**
 * P-054 J10 step 1 (docs/specs/2026-12-02-or-j10-megorzesi-leltar.md): retention inventory of the live database — pure part.
 * RETENTION_RULES lists only rules verified in the code (source file given); everything else is "no known rule".
 */
export type TableStat = {
  table: string; rows: number; bytes: number;
  /** Rows created in the last 7 / 30 days; null when the table has no `created_at`. */
  new7d: number | null; new30d: number | null;
  /** Age of the oldest row in days; null without `created_at` or when empty. */
  oldestDays: number | null;
};
export type RetentionRule = { rule: string; source: string };
export type RetentionVerdict = "szabály" | "tartalom" | "nő-szabály-nélkül" | "nagy-szabály-nélkül" | "álló";

/** Teaching content / accounts: kept by design (growth is the product), not a retention finding. */
export const CONTENT_TABLES: ReadonlySet<string> = new Set(["lessons", "html_files", "knowledge_maps", "km_concepts", "lesson_clips", "design_assets", "lesson_source_images", "users"]);

export const RETENTION_RULES: Record<string, RetentionRule> = {
  improved_html_files: { rule: "az alkalmazott javítás 7 nap után törlődik", source: "server/cleanupImprovedFiles.ts" },
  advent_progress: { rule: "eszközsorok lejárata (DEVICE_ROW_RETENTION_DAYS), előnézet törlése", source: "server/advent/store.ts" },
  player_auth_codes: { rule: "kódrekord-takarítás (címtelenítés, törlés)", source: "server/player/account-store.ts" },
  lesson_result_pending: { rule: "elküldés / összevonás után törlődik (párosítási ablak)", source: "server/lesson-result-combine.ts" },
  lesson_clip_media: { rule: "a lecserélt kisfilm-média törlődik", source: "server/lesson-clips-db.ts" },
  session: { rule: "lejárt munkamenetek takarítása (connect-pg-simple prune)", source: "npm:connect-pg-simple" },
};

const BIG_BYTES = 50 * 1024 * 1024;

export function classifyRetention(stats: readonly TableStat[], rules: Record<string, RetentionRule> = RETENTION_RULES): Array<TableStat & { verdict: RetentionVerdict; rule?: RetentionRule }> {
  const out = stats.map(s => {
    const rule = rules[s.table];
    const verdict: RetentionVerdict = rule ? "szabály" : CONTENT_TABLES.has(s.table) ? "tartalom" : (s.new30d ?? 0) > 0 ? "nő-szabály-nélkül" : s.bytes >= BIG_BYTES ? "nagy-szabály-nélkül" : "álló";
    return { ...s, verdict, ...(rule ? { rule } : {}) };
  });
  const rank: Record<RetentionVerdict, number> = { "nő-szabály-nélkül": 0, "nagy-szabály-nélkül": 1, "szabály": 2, "tartalom": 3, "álló": 4 };
  return out.sort((a, b) => rank[a.verdict] - rank[b.verdict] || b.bytes - a.bytes);
}
