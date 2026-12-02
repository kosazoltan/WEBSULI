/**
 * P-054 J10 step 1 (docs/specs/2026-12-02-or-j10-megorzesi-leltar.md): retention inventory of the live database — pure part.
 * RETENTION_RULES lists only rules verified in the code (source file given); everything else is "no known rule".
 */
export type TableStat = {
  table: string; rows: number; bytes: number;
  /** Rows created in the last 7 / 30 days, measured on `timeColumn`; null when the table has no insertion-time column. */
  new7d: number | null; new30d: number | null;
  /** Age of the oldest row in days; null without an insertion-time column or when empty. */
  oldestDays: number | null;
  /** The insertion-time column the growth was measured on (`created_at`, `viewed_at`, `started_at`, …); null = not measurable. */
  timeColumn?: string | null;
};
/**
 * `sortörlés` caps the row count (rows are deleted); `mezőürítés` only blanks content fields — the rows themselves stay and can
 * keep growing, so such a table is NOT excluded from the growth findings (review #792). Missing kind = `sortörlés`.
 */
export type RetentionRuleKind = "sortörlés" | "mezőürítés";
export type RetentionRule = { rule: string; source: string; kind?: RetentionRuleKind };
export type RetentionVerdict =
  | "szabály" | "tartalom" | "nő-szabály-nélkül" | "nő-csak-mezőürítés" | "nagy-szabály-nélkül" | "növekedés-ismeretlen" | "álló";
export const RETENTION_VERDICTS: readonly RetentionVerdict[] =
  ["nő-szabály-nélkül", "nő-csak-mezőürítés", "nagy-szabály-nélkül", "növekedés-ismeretlen", "szabály", "tartalom", "álló"];

/**
 * Insertion-time columns in preference order: growth is measured on the first one a table has (review #792: `material_views`
 * has `viewed_at`, `one_step_runs` `started_at` — with `created_at` only they looked idle). `updated_at` is not insertion time.
 */
export const INSERT_TIME_COLUMNS: readonly string[] = ["created_at", "inserted_at", "viewed_at", "started_at", "occurred_at", "recorded_at", "submitted_at", "attempted_at", "banned_at"];

/** Teaching content / accounts: kept by design (growth is the product), not a retention finding. */
export const CONTENT_TABLES: ReadonlySet<string> = new Set(["lessons", "html_files", "knowledge_maps", "km_concepts", "lesson_clips", "design_assets", "lesson_source_images", "users"]);

export const RETENTION_RULES: Record<string, RetentionRule> = {
  improved_html_files: { rule: "az alkalmazott javítás 7 nap után törlődik", source: "server/cleanupImprovedFiles.ts", kind: "sortörlés" },
  advent_progress: { rule: "eszközsorok lejárata (DEVICE_ROW_RETENTION_DAYS), előnézet törlése", source: "server/advent/store.ts", kind: "sortörlés" },
  advent_announcements: { rule: "a korábbi évadok értesítő-foglalásai törlődnek (advent-söprő, induláskor és naponta)", source: "server/advent/store.ts", kind: "sortörlés" },
  player_auth_codes: { rule: "kódrekord-takarítás (címtelenítés, törlés)", source: "server/player/account-store.ts", kind: "sortörlés" },
  player_ban_fingerprints: { rule: "a banRetentionMonths() (alap 12) hónapnál régebbi ujjlenyomatok törlődnek — csak élesben vagy PLAYER_BAN_MAINTENANCE=on mellett (player-söprő)", source: "server/player/account-store.ts", kind: "sortörlés" },
  learner_activity: { rule: "a 365 napnál régebbi sorok törlődnek — napi cron 03:30, csak NODE_ENV=production", source: "server/learner-reports.ts", kind: "sortörlés" },
  // Review #792: delivery / combining does NOT delete rows — only the replaced open row is deleted (pairOrPark), the sweeper
  // blanks `graded` / `learner` of delivered rows; the row count is not capped.
  lesson_result_pending: { rule: "a kézbesített sorok graded / learner mezője ürül (söprő); sorkorlát nincs (a párosítás csak a lecserélt nyitott sort törli)", source: "server/lesson-result-sweeper.ts", kind: "mezőürítés" },
  lesson_clip_media: { rule: "a lecserélt kisfilm-média törlődik", source: "server/lesson-clips-db.ts", kind: "sortörlés" },
  session: { rule: "lejárt munkamenetek takarítása (connect-pg-simple prune)", source: "npm:connect-pg-simple", kind: "sortörlés" },
};

const BIG_BYTES = 50 * 1024 * 1024;

export function classifyRetention(stats: readonly TableStat[], rules: Record<string, RetentionRule> = RETENTION_RULES): Array<TableStat & { verdict: RetentionVerdict; rule?: RetentionRule }> {
  const out = stats.map(s => {
    const rule = rules[s.table];
    const capsRows = rule !== undefined && (rule.kind ?? "sortörlés") === "sortörlés";
    // Review #792: an unmeasured growth (null) is its own state, never silently 0; a field-clearing rule does not cap rows.
    const verdict: RetentionVerdict = capsRows ? "szabály"
      : CONTENT_TABLES.has(s.table) ? "tartalom"
      : s.new30d !== null && s.new30d > 0 ? (rule ? "nő-csak-mezőürítés" : "nő-szabály-nélkül")
      : s.bytes >= BIG_BYTES ? "nagy-szabály-nélkül"
      : s.new30d === null ? "növekedés-ismeretlen"
      : rule ? "szabály" : "álló";
    return { ...s, verdict, ...(rule ? { rule } : {}) };
  });
  const rank = Object.fromEntries(RETENTION_VERDICTS.map((v, i) => [v, i])) as Record<RetentionVerdict, number>;
  return out.sort((a, b) => rank[a.verdict] - rank[b.verdict] || b.bytes - a.bytes);
}
