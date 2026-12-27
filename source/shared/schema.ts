import { sql } from "drizzle-orm";
import { pgTable, varchar, text, integer, bigint, smallint, index, uniqueIndex, boolean, timestamp, jsonb, real, primaryKey, date, char, customType, check, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { MissedTopic } from "./missed-topics";
import type { BillingProvider, ProductCode, SubscriptionProduct, SubscriptionState } from "./billing";

// System prompts for AI customization
export const systemPrompts = pgTable("system_prompts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  prompt: text("prompt").notNull(),
  description: text("description"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type SystemPrompt = typeof systemPrompts.$inferSelect;
export type InsertSystemPrompt = typeof systemPrompts.$inferInsert;

export const insertSystemPromptSchema = createInsertSchema(systemPrompts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// User storage table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  googleId: varchar("google_id").unique(),
  email: varchar("email").unique(),
  password: varchar("password"),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  isAdmin: boolean("is_admin").default(false).notNull(),
  isBanned: boolean("is_banned").default(false).notNull(),
  lastSeenAt: timestamp("last_seen_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;

// HTML Files table
export const htmlFiles = pgTable("html_files", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  title: text("title").notNull(),
  content: text("content").notNull(),
  description: text("description"),
  classroom: integer("classroom").notNull().default(1),
  /** #1986 (migrations/0046): külön tananyagcsoport-tagság (shared/tracks.ts), pl. ["gimi6"]. */
  tracks: text("tracks").array().notNull().default(sql`'{}'::text[]`),
  contentType: varchar("content_type").notNull().default('html'),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  /**
   * ADMIN-TARGY-FELULIRAS (migrations/0054, docs/specs/2026-12-07-admin-targy-feluliras.md): stored admin override of the card
   * subject — a key of `shared/subject-override.ts`, `egyeb` (the „Egyéb” group) or NULL (automatic, computed). `_by` / `_at`:
   * who set it and when (audit).
   */
  subjectOverride: varchar("subject_override", { length: 32 }),
  subjectOverrideBy: varchar("subject_override_by").references(() => users.id, { onDelete: "set null" }),
  subjectOverrideAt: timestamp("subject_override_at", { withTimezone: true }),
  /** Előfizetés F1 (migrations/0059): `paid` = csak jogosultnak adható ki (server/billing/gate.ts), ha a tartalomzár be van kapcsolva. */
  accessLevel: varchar("access_level", { length: 8 }).notNull().default("free").$type<"free" | "paid">()
    // F9a: ha már van fizetős anyag, az új is az — új lecke nem maradhat véletlenül ingyen.
    .$defaultFn(() => sql`CASE WHEN EXISTS (SELECT 1 FROM html_files WHERE access_level = 'paid') THEN 'paid' ELSE 'free' END`),
  /** Előfizetés F8 (migrations/0064): kitöltve a család saját anyaga — nyilvános lekérdezésben soha nem szerepelhet (server/own-materials/visibility.ts). */
  familyId: varchar("family_id").references((): AnyPgColumn => families.id, { onDelete: "restrict" }),
}, (table) => ({
  accessLevelCheck: check("html_files_access_level_check", sql`access_level IN ('free', 'paid')`),
  // A családi anyagot a család dönti el, nem a tartalomzár.
  familyFreeCheck: check("html_files_family_free_check", sql`family_id IS NULL OR access_level = 'free'`),
  familyIdx: index("html_files_family_idx").on(table.familyId).where(sql`family_id IS NOT NULL`),
  classroomIdx: index("html_files_classroom_idx").on(table.classroom),
  createdAtIdx: index("html_files_created_at_idx").on(table.createdAt),
  classroomCreatedIdx: index("html_files_classroom_created_idx").on(table.classroom, table.createdAt),
  displayOrderIdx: index("html_files_display_order_idx").on(table.displayOrder),
}));

export const insertHtmlFileSchema = createInsertSchema(htmlFiles).omit({
  id: true,
  userId: true,
  createdAt: true,
  // ADMIN-TARGY-FELULIRAS: only the admin subject route writes the override.
  subjectOverride: true,
  subjectOverrideBy: true,
  subjectOverrideAt: true,
  // Előfizetés F1, F8: a feltöltő kérés nem dönthet arról, hogy az anyag fizetős-e, és melyik családé.
  accessLevel: true,
  familyId: true,
}).extend({
  title: z.string().min(1, "A cím nem lehet üres"),
  content: z.string().min(1, "A tartalom nem lehet üres"),
  classroom: z.number().int().min(0).max(12).optional(),
  contentType: z.enum(['html', 'pdf', 'lesson']).optional(),
});

export type InsertHtmlFile = z.infer<typeof insertHtmlFileSchema>;
export type HtmlFile = typeof htmlFiles.$inferSelect;

// Email Subscriptions table - classrooms as PostgreSQL integer array
export const emailSubscriptions = pgTable("email_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  email: varchar("email").notNull().unique(),
  classrooms: integer("classrooms").array().notNull().default(sql`ARRAY[1]`),
  isSubscribed: boolean("is_subscribed").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertEmailSubscriptionSchema = createInsertSchema(emailSubscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  classrooms: z.array(z.number().min(0).max(12)).min(1, "Legalább egy osztály kiválasztása kötelező"),
});

export type InsertEmailSubscription = z.infer<typeof insertEmailSubscriptionSchema>;
export type EmailSubscription = typeof emailSubscriptions.$inferSelect;

// Extra email addresses - classrooms as PostgreSQL integer array
export const extraEmailAddresses = pgTable("extra_email_addresses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").notNull().unique(),
  classrooms: integer("classrooms").array().notNull().default(sql`ARRAY[1]`),
  addedBy: varchar("added_by").references(() => users.id),
  isActive: boolean("is_active").default(true).notNull(),
  /** Napi emlékeztető (docs/specs/2026-10-18-napi-emlekezteto.md): a nevesített cím egy tanulóé, és napi tananyag-levelet kap. */
  studentName: varchar("student_name", { length: 80 }),
  /** Tanulói profil (docs/specs/2026-10-18-tanuloi-profil.md): a cím tanulója; a név szerint szinkronizált (server/learners.ts). */
  learnerId: varchar("learner_id").references(() => learners.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertExtraEmailSchema = createInsertSchema(extraEmailAddresses).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  learnerId: true,
}).extend({
  classrooms: z.array(z.number().min(0).max(12)).min(1, "Legalább egy osztály kiválasztása kötelező"),
});

export type InsertExtraEmail = z.infer<typeof insertExtraEmailSchema>;
export type ExtraEmail = typeof extraEmailAddresses.$inferSelect;

// Email Logs table
export const emailLogs = pgTable("email_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  htmlFileId: varchar("html_file_id").references(() => htmlFiles.id),
  recipientEmail: varchar("recipient_email").notNull(),
  status: varchar("status").notNull(),
  resendId: varchar("resend_id"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertEmailLogSchema = createInsertSchema(emailLogs).omit({
  id: true,
  createdAt: true,
});

export type InsertEmailLog = z.infer<typeof insertEmailLogSchema>;
export type EmailLog = typeof emailLogs.$inferSelect;

// AI Generation Requests table
export const aiGenerationRequests = pgTable("ai_generation_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  prompt: text("prompt").notNull(),
  generatedContent: text("generated_content"),
  status: varchar("status").notNull(),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Push Subscriptions table - keys stored as PostgreSQL jsonb
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  email: varchar("email"),
  endpoint: text("endpoint").notNull().unique(),
  keys: jsonb("keys").notNull(),
  userAgent: text("user_agent"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAiGenerationRequestSchema = createInsertSchema(aiGenerationRequests).omit({
  id: true,
  createdAt: true,
});

export type InsertAiGenerationRequest = z.infer<typeof insertAiGenerationRequestSchema>;
export type AiGenerationRequest = typeof aiGenerationRequests.$inferSelect;

export const insertPushSubscriptionSchema = createInsertSchema(pushSubscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  endpoint: z.string().url("Az endpoint érvényes URL kell legyen"),
  keys: z.object({
    p256dh: z.string(),
    auth: z.string(),
  }),
});

export type InsertPushSubscription = z.infer<typeof insertPushSubscriptionSchema>;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;

// Backups table - data stored as PostgreSQL jsonb
export const backups = pgTable("backups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  data: jsonb("data").notNull(),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertBackupSchema = createInsertSchema(backups).omit({
  id: true,
  createdAt: true,
});

export type InsertBackup = z.infer<typeof insertBackupSchema>;
export type Backup = typeof backups.$inferSelect;

// Material Views table
export const materialViews = pgTable("material_views", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  materialId: varchar("material_id").notNull().references(() => htmlFiles.id),
  viewedAt: timestamp("viewed_at").defaultNow().notNull(),
  userAgent: text("user_agent"),
}, (table) => ({
  materialIdx: index("material_views_material_idx").on(table.materialId),
  userIdx: index("material_views_user_idx").on(table.userId),
  viewedAtIdx: index("material_views_viewed_at_idx").on(table.viewedAt),
}));

export const insertMaterialViewSchema = createInsertSchema(materialViews).omit({
  id: true,
  viewedAt: true,
});

export type InsertMaterialView = z.infer<typeof insertMaterialViewSchema>;
export type MaterialView = typeof materialViews.$inferSelect;

// Tags lookup table
export const tags = pgTable("tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  description: text("description"),
  color: varchar("color"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertTagSchema = createInsertSchema(tags).omit({
  id: true,
  createdAt: true,
});

export type InsertTag = z.infer<typeof insertTagSchema>;
export type Tag = typeof tags.$inferSelect;

// Material Tags - Many-to-many
/** #1986 (migrations/0046): fiók–csoport hozzárendelés a P-020 fiókkulcsán (Google- és játékos-fiók). */
export const trackAssignments = pgTable("track_assignments", {
  track: varchar("track", { length: 32 }).notNull(),
  emailKey: varchar("email_key", { length: 254 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({ pk: primaryKey({ columns: [table.track, table.emailKey] }) }));

export const materialTags = pgTable("material_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  materialId: varchar("material_id").notNull().references(() => htmlFiles.id),
  tagId: varchar("tag_id").notNull().references(() => tags.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  materialIdx: index("material_tags_material_idx").on(table.materialId),
  tagIdx: index("material_tags_tag_idx").on(table.tagId),
  uniqueMaterialTag: uniqueIndex("material_tags_material_tag_unique").on(table.materialId, table.tagId),
}));

export const insertMaterialTagSchema = createInsertSchema(materialTags).omit({
  id: true,
  createdAt: true,
});

export type InsertMaterialTag = z.infer<typeof insertMaterialTagSchema>;
export type MaterialTag = typeof materialTags.$inferSelect;

// Material Stats
export const materialStats = pgTable("material_stats", {
  materialId: varchar("material_id").primaryKey().references(() => htmlFiles.id),
  totalViews: integer("total_views").default(0).notNull(),
  uniqueViewers: integer("unique_viewers").default(0).notNull(),
  totalLikes: integer("total_likes").default(0).notNull(),
  averageRating: real("average_rating").default(0),
  lastViewedAt: timestamp("last_viewed_at"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertMaterialStatSchema = createInsertSchema(materialStats).omit({
  updatedAt: true,
});

export type InsertMaterialStat = z.infer<typeof insertMaterialStatSchema>;
export type MaterialStat = typeof materialStats.$inferSelect;

// Material Likes
export const materialLikes = pgTable("material_likes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  materialId: varchar("material_id").notNull().references(() => htmlFiles.id),
  fingerprint: varchar("fingerprint").notNull(),
  userId: varchar("user_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  materialIdx: index("material_likes_material_idx").on(table.materialId),
  fingerprintIdx: index("material_likes_fingerprint_idx").on(table.fingerprint),
  uniqueMaterialFingerprint: uniqueIndex("material_likes_material_fingerprint_unique").on(table.materialId, table.fingerprint),
}));

export const insertMaterialLikeSchema = createInsertSchema(materialLikes).omit({
  id: true,
  createdAt: true,
});

export type InsertMaterialLike = z.infer<typeof insertMaterialLikeSchema>;
export type MaterialLike = typeof materialLikes.$inferSelect;

// Material Ratings
export const materialRatings = pgTable("material_ratings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  materialId: varchar("material_id").notNull().references(() => htmlFiles.id),
  rating: integer("rating").notNull(),
  fingerprint: varchar("fingerprint").notNull(),
  userId: varchar("user_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  materialIdx: index("material_ratings_material_idx").on(table.materialId),
  fingerprintIdx: index("material_ratings_fingerprint_idx").on(table.fingerprint),
}));

export const insertMaterialRatingSchema = createInsertSchema(materialRatings).omit({
  id: true,
  createdAt: true,
}).extend({
  rating: z.number().int().min(1).max(5),
});

export type InsertMaterialRating = z.infer<typeof insertMaterialRatingSchema>;
export type MaterialRating = typeof materialRatings.$inferSelect;

// Scheduled Jobs - payload as PostgreSQL jsonb
export const scheduledJobs = pgTable("scheduled_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: varchar("type").notNull(),
  scheduledFor: timestamp("scheduled_for").notNull(),
  payload: jsonb("payload").notNull(),
  status: varchar("status").notNull().default('pending'),
  error: text("error"),
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => ({
  statusIdx: index("scheduled_jobs_status_idx").on(table.status),
  scheduledForIdx: index("scheduled_jobs_scheduled_for_idx").on(table.scheduledFor),
}));

export const insertScheduledJobSchema = createInsertSchema(scheduledJobs).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});

export type InsertScheduledJob = z.infer<typeof insertScheduledJobSchema>;
export type ScheduledJob = typeof scheduledJobs.$inferSelect;

// Material Comments
export const materialComments = pgTable("material_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  materialId: varchar("material_id").notNull().references(() => htmlFiles.id),
  authorName: varchar("author_name").notNull(),
  authorEmail: varchar("author_email").notNull(),
  body: text("body").notNull(),
  isApproved: boolean("is_approved").default(false).notNull(),
  userId: varchar("user_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  approvedAt: timestamp("approved_at"),
  approvedBy: varchar("approved_by").references(() => users.id),
}, (table) => ({
  materialIdx: index("material_comments_material_idx").on(table.materialId),
  approvedIdx: index("material_comments_approved_idx").on(table.isApproved),
  createdAtIdx: index("material_comments_created_at_idx").on(table.createdAt),
  materialCreatedIdx: index("material_comments_material_created_idx").on(table.materialId, table.createdAt),
}));

export const insertMaterialCommentSchema = createInsertSchema(materialComments).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
  approvedBy: true,
});

export type InsertMaterialComment = z.infer<typeof insertMaterialCommentSchema>;
export type MaterialComment = typeof materialComments.$inferSelect;

// Weekly Email Reports - metrics as PostgreSQL jsonb
export const weeklyEmailReports = pgTable("weekly_email_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  reportType: varchar("report_type").notNull(),
  metrics: jsonb("metrics").notNull(),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
});

export const insertWeeklyEmailReportSchema = createInsertSchema(weeklyEmailReports).omit({
  id: true,
  sentAt: true,
});

export type InsertWeeklyEmailReport = z.infer<typeof insertWeeklyEmailReportSchema>;
export type WeeklyEmailReport = typeof weeklyEmailReports.$inferSelect;

// Improved HTML Files table - for AI-improved materials before applying
export const improvedHtmlFiles = pgTable("improved_html_files", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  originalFileId: varchar("original_file_id").notNull().references(() => htmlFiles.id, { onDelete: 'cascade' }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  description: text("description"),
  classroom: integer("classroom").notNull().default(1),
  contentType: varchar("content_type").notNull().default('html'),
  improvementPrompt: text("improvement_prompt"),
  baselineHash: varchar("baseline_hash"),
  improvementNotes: text("improvement_notes"),
  status: varchar("status").notNull().default('pending'), // pending, approved, rejected, applied
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  appliedAt: timestamp("applied_at"),
  appliedBy: varchar("applied_by").references(() => users.id),
}, (table) => ({
  originalFileIdx: index("improved_html_files_original_file_idx").on(table.originalFileId),
  statusIdx: index("improved_html_files_status_idx").on(table.status),
  createdAtIdx: index("improved_html_files_created_at_idx").on(table.createdAt),
  appliedAtIdx: index("improved_html_files_applied_at_idx").on(table.appliedAt),
}));

export const insertImprovedHtmlFileSchema = createInsertSchema(improvedHtmlFiles).omit({
  id: true,
  createdAt: true,
  appliedAt: true,
  appliedBy: true,
});

export type InsertImprovedHtmlFile = z.infer<typeof insertImprovedHtmlFileSchema>;
export type ImprovedHtmlFile = typeof improvedHtmlFiles.$inferSelect;

// Material Improvement Backups table - backups before applying improvements
export const materialImprovementBackups = pgTable("material_improvement_backups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  originalFileId: varchar("original_file_id").notNull().references(() => htmlFiles.id, { onDelete: 'cascade' }),
  improvedFileId: varchar("improved_file_id").references(() => improvedHtmlFiles.id, { onDelete: 'set null' }),
  backupData: jsonb("backup_data").notNull(), // Original file data before replacement
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  notes: text("notes"),
}, (table) => ({
  originalFileIdx: index("material_improvement_backups_original_file_idx").on(table.originalFileId),
  createdAtIdx: index("material_improvement_backups_created_at_idx").on(table.createdAt),
}));

export const insertMaterialImprovementBackupSchema = createInsertSchema(materialImprovementBackups).omit({
  id: true,
  createdAt: true,
});

export type InsertMaterialImprovementBackup = z.infer<typeof insertMaterialImprovementBackupSchema>;
export type MaterialImprovementBackup = typeof materialImprovementBackups.$inferSelect;

/** Regisztrált játékok metaadatai (Neon) — új játékhoz INSERT a katalógusba */
export const gamesCatalog = pgTable("games_catalog", {
  id: varchar("id", { length: 64 }).primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type GameCatalogEntry = typeof gamesCatalog.$inferSelect;
export type InsertGameCatalogEntry = typeof gamesCatalog.$inferInsert;

/** Játékos pontok: Google OAuth + e-mail lista (feliratkozás vagy extra e-mail) */
export const gameScores = pgTable(
  "game_scores",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    gameId: varchar("game_id", { length: 64 })
      .notNull()
      .references(() => gamesCatalog.id, { onDelete: "cascade" }),
    difficulty: varchar("difficulty", { length: 32 }).notNull().default("normal"),
    totalXp: integer("total_xp").notNull().default(0),
    bestRunXp: integer("best_run_xp").notNull().default(0),
    bestStreak: integer("best_streak").notNull().default(0),
    bestRunSeconds: integer("best_run_seconds").notNull().default(0),
    gamesPlayed: integer("games_played").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    userGameDiffUnique: uniqueIndex("game_scores_user_game_difficulty_unique").on(
      table.userId,
      table.gameId,
      table.difficulty,
    ),
    gameDiffBestIdx: index("game_scores_game_difficulty_best_run_idx").on(
      table.gameId,
      table.difficulty,
      table.bestRunXp,
    ),
  }),
);

export type GameScore = typeof gameScores.$inferSelect;
export type InsertGameScore = typeof gameScores.$inferInsert;

/**
 * Játék-kvíz bank (Neon): bővíthető SQL-lel vagy későbbi admin felülettel.
 * sourceMaterialId → opcionális kapcsolat egy html_files tananyaghoz (strukturált kvíz nincs a HTML-ben, ez a hivatkozási pont).
 */
export const gameQuizItems = pgTable(
  "game_quiz_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    gameId: varchar("game_id", { length: 64 })
      .notNull()
      .references(() => gamesCatalog.id, { onDelete: "cascade" }),
    tier: varchar("tier", { length: 16 }).notNull(),
    topic: varchar("topic", { length: 128 }),
    prompt: text("prompt").notNull(),
    options: jsonb("options").notNull().$type<string[]>(),
    correctIndex: integer("correct_index").notNull(),
    /**
     * T-1: a MIÉRT, amit a játék rossz válasznál megmutat.
     *
     * A lecke-séma LS-2 óta megköveteli a per-opció visszajelzést, de az eddig
     * nem jutott el a játékokba: ugyanaz a kérdés a leckében tanított, a
     * játékban némán büntetett. Opcionális, mert a régi sorokban nincs.
     */
    explanation: text("explanation"),
    sourceMaterialId: varchar("source_material_id").references(() => htmlFiles.id, { onDelete: "set null" }),
    /** LS-5: a lecke fogalma, amelyhez az elem tartozik — a feedback-loop így a játékbeli hibákat is fogalomhoz köti. */
    conceptId: varchar("concept_id", { length: 64 }).references(() => kmConcepts.id, { onDelete: "set null" }),
    /** Audit 2026-09-05: a publikálási kapu exportja — leckéhez kötve, hogy az újra-publikálás idempotens legyen. */
    lessonId: varchar("lesson_id").references(() => lessons.id, { onDelete: "cascade" }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    gameIdx: index("game_quiz_items_game_id_idx").on(table.gameId),
    gameTierIdx: index("game_quiz_items_game_tier_idx").on(table.gameId, table.tier),
    lessonIdx: index("game_quiz_items_lesson_id_idx").on(table.lessonId),
  }),
);

export type GameQuizItem = typeof gameQuizItems.$inferSelect;
export type InsertGameQuizItem = typeof gameQuizItems.$inferInsert;

export const errorLogs = pgTable("error_logs", {
  id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
  fingerprint: varchar("fingerprint", { length: 32 }).notNull().unique(),
  errorType: varchar("error_type", { length: 50 }).notNull(),
  severity: varchar("severity", { length: 10 }).notNull().default("ERROR"),
  message: text("message").notNull(),
  stack: text("stack"),
  commitSha: varchar("commit_sha", { length: 40 }),
  appName: varchar("app_name", { length: 50 }).notNull().default("Websuli"),
  repoPath: varchar("repo_path", { length: 100 }).notNull().default("D:/repo/WEBSULI"),
  environment: varchar("environment", { length: 20 }).notNull().default("production"),
  breadcrumbs: jsonb("breadcrumbs"),
  url: varchar("url", { length: 500 }),
  requestId: varchar("request_id", { length: 100 }),
  requestMethod: varchar("request_method", { length: 10 }),
  requestBody: text("request_body"),
  userId: varchar("user_id", { length: 100 }),
  userEmail: varchar("user_email", { length: 200 }),
  browser: varchar("browser", { length: 300 }),
  occurrenceCount: integer("occurrence_count").notNull().default(1),
  firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  emailSent: boolean("email_sent").notNull().default(false),
  emailSentAt: timestamp("email_sent_at"),
  resolved: boolean("resolved").notNull().default(false),
  resolvedAt: timestamp("resolved_at"),
  resolvedCommit: varchar("resolved_commit", { length: 40 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  fingerprintIdx: index("error_logs_fingerprint_idx").on(table.fingerprint),
  severityIdx: index("error_logs_severity_idx").on(table.severity),
  resolvedIdx: index("error_logs_resolved_idx").on(table.resolved),
  createdAtIdx: index("error_logs_created_at_idx").on(table.createdAt),
}))

/**
 * LS-1 — Tudás-térkép (KnowledgeMap).
 *
 * Egy feltöltött forráscsomag (PDF/JPG/DOCX/TXT) strukturált kivonata. Ez határolja
 * be, mit taníthat a később generált lecke: a szerző csak olyan állítást írhat le,
 * ami visszavezethető egy itteni fogalomra.
 *
 * `inputHash` = sha256(rendezett fájltartalmak + hatókör) — ugyanarra a feltöltésre
 * nem indul újra a drága vision-hívás. A különálló kinyerés (`/maps/extract`,
 * `extractMapSingleRun`) útján a lenyomat gazda-kötött (`ownerMapHash`: a tartalmi
 * lenyomat + `created_by`), így két tanár ugyanarra a tartalomra két térképet kap;
 * a javítás előtti, tartalmi lenyomatú sor csak ugyanannak a gazdának jön vissza.
 */
export const knowledgeMaps = pgTable(
  "knowledge_maps",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    title: varchar("title", { length: 255 }).notNull(),
    subject: varchar("subject", { length: 120 }).notNull(),
    /** 0-12, a shared/classrooms.ts szerint (0 = programozási alapismeretek). */
    classroom: integer("classroom").notNull(),
    unit: varchar("unit", { length: 255 }),
    /** draft | review | approved */
    status: varchar("status", { length: 16 }).notNull().default("draft"),
    sourceFiles: jsonb("source_files")
      .notNull()
      .$type<Array<{ name: string; kind: string; pages?: number; extractedText?: string; visuals?: import("./source-visuals").SourceVisual[] }>>(),
    /** A kivonatolt nyers forrásszöveg — ehhez mérjük a szó szerinti idézeteket (D1). */
    sourceText: text("source_text"),
    classification: jsonb("classification").$type<import("./source-classification").ScopeClassification>(),
    inputHash: varchar("input_hash", { length: 64 }).notNull().unique(),
    model: varchar("model", { length: 120 }),
    createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
    approvedBy: varchar("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    hashIdx: index("knowledge_maps_input_hash_idx").on(table.inputHash),
    scopeIdx: index("knowledge_maps_scope_idx").on(table.subject, table.classroom),
    statusIdx: index("knowledge_maps_status_idx").on(table.status),
  }),
);

export type KnowledgeMapRow = typeof knowledgeMaps.$inferSelect;
export type InsertKnowledgeMapRow = typeof knowledgeMaps.$inferInsert;

/**
 * Egy fogalom a térképen. A `quote` a forrás SZÓ SZERINTI részlete; a `verbatimOk`
 * azt rögzíti, hogy a szerver ezt tényleg megtalálta-e a forrásszövegben (D1).
 * Kulcsfogalom (`core`) hamis `verbatimOk`-kal nem hagyható jóvá.
 */
export const kmConcepts = pgTable(
  "km_concepts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    mapId: varchar("map_id")
      .notNull()
      .references(() => knowledgeMaps.id, { onDelete: "cascade" }),
    /** A modell által adott azonosító a térképen belül (relatedIds hivatkozik rá). */
    localId: varchar("local_id", { length: 64 }).notNull(),
    term: varchar("term", { length: 200 }).notNull(),
    definition: text("definition").notNull(),
    quote: text("quote").notNull(),
    sourceRef: jsonb("source_ref")
      .notNull()
      .$type<{ file: string; page?: number; region?: { x: number; y: number; w: number; h: number } }>(),
    /** definition | fact | date | formula | procedure | person | place */
    type: varchar("type", { length: 24 }).notNull(),
    /** core | supporting | extra */
    examWeight: varchar("exam_weight", { length: 16 }).notNull(),
    relatedIds: jsonb("related_ids").notNull().default(sql`'[]'::jsonb`).$type<string[]>(),
    verbatimOk: boolean("verbatim_ok").notNull().default(false),
    verbatimReason: varchar("verbatim_reason", { length: 32 }),
    /** pending | kept | edited | rejected */
    reviewState: varchar("review_state", { length: 16 }).notNull().default("pending"),
    orderIndex: integer("order_index").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    mapIdx: index("km_concepts_map_id_idx").on(table.mapId),
    mapOrderIdx: index("km_concepts_map_order_idx").on(table.mapId, table.orderIndex),
    weightIdx: index("km_concepts_exam_weight_idx").on(table.mapId, table.examWeight),
  }),
);

export type KmConceptRow = typeof kmConcepts.$inferSelect;
export type InsertKmConceptRow = typeof kmConcepts.$inferInsert;

/**
 * LS-2 — a strukturált lecke.
 *
 * 1:1 egy `html_files` sorral, amelynek `contentType`-ja `'lesson'` — így a meglévő
 * lista, jogosultság és nézettség-számlálás változatlanul működik, de a Preview nem
 * iframe-et tesz ki, hanem a lecke-futtatót.
 */
export const lessons = pgTable(
  "lessons",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    htmlFileId: varchar("html_file_id").references(() => htmlFiles.id, { onDelete: "cascade" }),
    mapId: varchar("map_id")
      .notNull()
      .references(() => knowledgeMaps.id, { onDelete: "restrict" }),
    version: integer("version").notNull().default(1),
    /** A teljes Lesson JSON (shared/lesson-schema.ts). */
    json: jsonb("json").notNull(),
    /** A publikáláskori fedettség pillanatképe: core/supporting arányok. */
    coverage: jsonb("coverage"),
    publishedAt: timestamp("published_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    mapIdx: index("lessons_map_id_idx").on(table.mapId),
    fileIdx: index("lessons_html_file_id_idx").on(table.htmlFileId),
    publishedIdx: index("lessons_published_at_idx").on(table.publishedAt),
  }),
);

export type LessonRow = typeof lessons.$inferSelect;

/**
 * Fejezetenkénti rajzfilmes kisfilmek (migrations/0038, spec 2026-11-10-fejezet-kisfilmek): jelenet-JSON (shared/lesson-clip.ts).
 * A lecke `json`-ja érintetlen; a sor a fejezet indexéhez, címéhez és a tanítószöveg lenyomatához kötött.
 */
export const lessonClips = pgTable(
  "lesson_clips",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    sectionIndex: integer("section_index").notNull(),
    heading: varchar("heading", { length: 255 }).notNull(),
    /** Kézi kisfilmnél NULL: azt csak a fejezetcím köti. */
    sourceHash: char("source_hash", { length: 64 }),
    status: varchar("status", { length: 8 }).notNull().$type<"ready" | "failed">(),
    clip: jsonb("clip"),
    origin: varchar("origin", { length: 8 }).notNull().$type<"handmade" | "auto">(),
    model: varchar("model", { length: 80 }),
    /** KISFILM-NAPI-KERET-EHEZES: who wrote the row; the server's daily cap counts only `server`. NULL = older row. */
    producer: varchar("producer", { length: 8 }).$type<"server" | "backfill" | "revoice">(),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** KISFILM-KLIP-HANG-TAROLAS (0052): the narrating voice, e.g. `gemini/Aoede` (shared/clip-voice.ts). NULL = unknown. */
    voice: varchar("voice", { length: 160 }),
  },
  (table) => ({ sectionUnique: uniqueIndex("lesson_clips_section_unique").on(table.lessonId, table.sectionIndex) }),
);
export type InsertLessonRow = typeof lessons.$inferInsert;

/**
 * Egy csővezeték-lépés futása. DB-sor, nem memóriabeli map: újraindítás után is
 * követhető, és a kliens ezt kérdezi le (ugyanaz a minta, mint az improveAsync.ts).
 */
/**
 * #170 — OCR átirat-cache (tartalom-hash + modell). A régi OCR-olvasó (server/studio/ocr.ts) az S4b-ben kivezetve; a tábla adatai megmaradnak.
 */
/**
 * Tételgyár T7.1 (docs/specs/2026-10-15-tetelgyar-t7-dontobiro-vegrehajtas.md): a döntőbíró gyorsítótára — kulcs-hash → ítélet.
 * A gyerek válaszának szövege NEM tárolódik (adatminimalizálás, tulajdonosi döntés 2026-10-15).
 */
export const arbiterVerdicts = pgTable("arbiter_verdicts", {
  cacheKey: varchar("cache_key", { length: 64 }).primaryKey(),
  state: varchar("state", { length: 8 }).notNull(),
  score: real("score").notNull(),
  reason: text("reason").notNull(),
  model: varchar("model", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Tételgyár T7.1: a döntőbíró napi hívásszámlálója (a napi plafon atomi foglalásához). */
export const arbiterDailyUsage = pgTable("arbiter_daily_usage", {
  day: date("day").primaryKey(),
  calls: integer("calls").notNull().default(0),
});

export const ocrTranscripts = pgTable("ocr_transcripts", {
  cacheKey: varchar("cache_key", { length: 64 }).primaryKey(),
  text: text("text").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/**
 * #168 — az egylépeses gyártás futás-státusza (a kliens állapotjelzőjéé).
 * Memória-first, de minden fázisváltás ide is íródik, hogy a Render-restart
 * ne fagyassza be a jelzőt.
 */
export const oneStepRuns = pgTable(
  "one_step_runs",
  {
    id: varchar("id").primaryKey(),
    /** indul | ocr | extract | pedagogue | author | animator | lektor | done | parked | error */
    phase: varchar("phase", { length: 16 }).notNull(),
    detail: text("detail"),
    error: text("error"),
    mapId: varchar("map_id"),
    jobId: varchar("job_id"),
    lessonId: varchar("lesson_id"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    updatedIdx: index("one_step_runs_updated_idx").on(table.updatedAt),
    // Spec 2026-10-16-gyartas-haladas (review #264): a job legutóbbi futása (draftlista haladásjelzés).
    jobUpdatedIdx: index("one_step_runs_job_updated_idx").on(table.jobId, table.updatedAt.desc()),
  }),
);

export const studioJobs = pgTable(
  "studio_jobs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id").references(() => lessons.id, { onDelete: "cascade" }),
    mapId: varchar("map_id")
      .notNull()
      .references(() => knowledgeMaps.id, { onDelete: "cascade" }),
    /** pedagogue | author | lektor | gate | done | error */
    step: varchar("step", { length: 16 }).notNull(),
    /** pending | running | ok | error */
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    /** Hányadik szerző-kör (0 = első írás). Limit: MAX_AUTHOR_ROUNDS. */
    round: integer("round").notNull().default(0),
    model: varchar("model", { length: 120 }),
    promptVersion: varchar("prompt_version", { length: 32 }),
    inputHash: varchar("input_hash", { length: 64 }).notNull(),
    output: jsonb("output"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (table) => ({
    mapIdx: index("studio_jobs_map_id_idx").on(table.mapId),
    lessonIdx: index("studio_jobs_lesson_id_idx").on(table.lessonId),
    hashIdx: index("studio_jobs_input_hash_idx").on(table.inputHash),
    stepStatusIdx: index("studio_jobs_step_status_idx").on(table.step, table.status),
  }),
);

export type StudioJobRow = typeof studioJobs.$inferSelect;
export type InsertStudioJobRow = typeof studioJobs.$inferInsert;

/**
 * A Lektor megállapításai — CSAK adminnak. A `book_probably_wrong` fajta `info`
 * szintű, és a lecke szövegét soha nem módosítja (D1).
 */
export const lektorNotes = pgTable(
  "lektor_notes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    jobId: varchar("job_id")
      .notNull()
      .references(() => studioJobs.id, { onDelete: "cascade" }),
    /** source_conflict | coverage_gap | language | age */
    kind: varchar("kind", { length: 24 }).notNull(),
    /** pl. book_probably_wrong | not_in_map | contradicts_source | core | supporting */
    subkind: varchar("subkind", { length: 32 }),
    /** blocker | warn | info */
    severity: varchar("severity", { length: 12 }).notNull(),
    message: text("message").notNull(),
    /** "szakaszIndex.blokkIndex", ha egy blokkra mutat. */
    blockPath: varchar("block_path", { length: 32 }),
    /** Spec 2026-09-30 (U5, H48): a banktétel stabil azonosítója (a lelet nem a tömbindexhez kötött). */
    itemId: varchar("item_id", { length: 96 }),
    /** Audit 2026-09-05: a lektor-kör, amelyben a jegyzet született — az author csak az előző kört kapja. */
    round: integer("round").notNull().default(0),
    resolvedBy: varchar("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolution: text("resolution"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    jobIdx: index("lektor_notes_job_id_idx").on(table.jobId),
    severityIdx: index("lektor_notes_severity_idx").on(table.jobId, table.severity),
  }),
);

export type LektorNoteRow = typeof lektorNotes.$inferSelect;
export type InsertLektorNoteRow = typeof lektorNotes.$inferInsert;

/**
 * LS-3a — a jutalom-politika (D2) hangolható paraméterei.
 *
 * Kulcs-érték tábla, nem oszlopok: a tulajdonos a Stúdióból állítja a létrát a saját
 * gyerekéhez, deploy nélkül. Egyetlen aktív sor van, `key = 'default'`.
 */
export const rewardPolicy = pgTable("reward_policy", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: varchar("key", { length: 32 }).notNull().unique(),
  /** shared/reward-policy.ts RewardPolicy alakja. */
  value: jsonb("value").notNull(),
  updatedBy: varchar("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type RewardPolicyRow = typeof rewardPolicy.$inferSelect;
export type InsertRewardPolicyRow = typeof rewardPolicy.$inferInsert;

/**
 * LS-3a — egy kiadott játékidő-kupon.
 *
 * A `serverStartedAt` a SZERVEREN íródik, és a hátralévő időt is a szerver számolja
 * (D2): a képernyőidő valódi jutalom, tehát a kliens érdekelt lenne a hazugságban.
 * A `servedItems` azokat a kvíz-kérdéseket sorolja, amelyeket a szerver adott ki ehhez
 * a menethez — bónusz csak ezekre jár, és mindegyikre egyszer (`claimedItems`).
 */
export const coupons = pgTable(
  "coupons",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    /** Bejelentkezett gyerek azonosítója; anonim esetben null. */
    userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Anonim azonosító (normalizeFingerprint); bejelentkezve null. */
    fingerprint: varchar("fingerprint", { length: 128 }),
    lessonId: varchar("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    sectionIdx: integer("section_idx").notNull(),
    minutes: integer("minutes").notNull(),
    bonusSeconds: integer("bonus_seconds").notNull().default(0),
    /** section_perfect | section_good | lesson_perfect */
    reason: varchar("reason", { length: 24 }).notNull(),
    servedItems: jsonb("served_items").notNull().default(sql`'[]'::jsonb`).$type<string[]>(),
    claimedItems: jsonb("claimed_items").notNull().default(sql`'[]'::jsonb`).$type<string[]>(),
    quizSnapshot: jsonb("quiz_snapshot").notNull().default(sql`'[]'::jsonb`).$type<import("./coupon-quiz").CouponQuizQuestion[]>(),
    quizAnswers: jsonb("quiz_answers").notNull().default(sql`'{}'::jsonb`).$type<Record<string, import("./coupon-quiz").CouponQuizAnswer>>(),
    issuedAt: timestamp("issued_at").notNull().defaultNow(),
    serverStartedAt: timestamp("server_started_at"),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => ({
    userIdx: index("coupons_user_id_idx").on(table.userId),
    fingerprintIdx: index("coupons_fingerprint_idx").on(table.fingerprint),
    lessonIdx: index("coupons_lesson_id_idx").on(table.lessonId),
    expiryIdx: index("coupons_expires_at_idx").on(table.expiresAt),
  }),
);

export const lessonAttempts = pgTable("lesson_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
  bankVersion: varchar("bank_version", { length: 64 }).notNull(),
  status: varchar("status", { length: 16 }).notNull().default("active"),
  questions: jsonb("questions").notNull().$type<import("./lesson-attempt").AttemptQuestion[]>(),
  answers: jsonb("answers").notNull().default(sql`'{}'::jsonb`).$type<Record<string, import("./lesson-attempt").AttemptAnswer>>(),
  hints: jsonb("hints").notNull().default(sql`'[]'::jsonb`).$type<string[]>(),
  result: jsonb("result").$type<import("./lesson-attempt").AttemptResult>(),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  finishedAt: timestamp("finished_at"),
}, table => ({
  activeUnique: uniqueIndex("lesson_attempts_active_unique").on(table.userId, table.lessonId).where(sql`${table.status} = 'active'`),
  historyIdx: index("lesson_attempts_history_idx").on(table.userId, table.lessonId, table.startedAt),
  reportIdx: index("lesson_attempts_report_idx").on(table.lessonId, table.finishedAt),
}));

export type CouponRow = typeof coupons.$inferSelect;
export type InsertCouponRow = typeof coupons.$inferInsert;

/**
 * LS-3a — fogalmankénti eredmény, a visszacsatolás nyersanyaga.
 *
 * Nem összesítve tároljuk, hanem eseményenként: az LS-5 ebből számol „érti / még nem"
 * bontást, és utólag nem lehet visszakérdezni egy elveszett részletre.
 */
export const conceptResults = pgTable(
  "concept_results",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    /** A térkép fogalmának localId-ja (a lecke blokkjai ezt hivatkozzák). */
    conceptId: varchar("concept_id", { length: 64 }).notNull(),
    userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
    fingerprint: varchar("fingerprint", { length: 128 }),
    sectionIdx: integer("section_idx").notNull(),
    correct: boolean("correct").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    lessonIdx: index("concept_results_lesson_id_idx").on(table.lessonId),
    conceptIdx: index("concept_results_concept_idx").on(table.lessonId, table.conceptId),
    userIdx: index("concept_results_user_id_idx").on(table.userId),
  }),
);

export type ConceptResultRow = typeof conceptResults.$inferSelect;
export type InsertConceptResultRow = typeof conceptResults.$inferInsert;


/**
 * Spec 2026-10-05-s3-katalogus-bank — a régi (szülő-ellenőrzött) és a fúziós leckék tartalom alapú besorolása (S2).
 * `admin_subject`: az admin döntése az eltérő/hiányzó besorolású leckéről (az import ezt követi).
 */
export const catalogLessons = pgTable(
  "catalog_lessons",
  {
    provenance: varchar("provenance", { length: 96 }).primaryKey(),
    title: text("title").notNull(),
    classroom: integer("classroom"),
    subject: varchar("subject", { length: 32 }),
    secondarySubjects: jsonb("secondary_subjects").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    topicArea: text("topic_area"),
    topic: text("topic"),
    lessonType: varchar("lesson_type", { length: 32 }),
    /** agreed | review | unclassified */
    classificationStatus: varchar("classification_status", { length: 16 }).notNull(),
    candidates: jsonb("candidates").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    models: jsonb("models").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    reason: text("reason"),
    classifiedAt: timestamp("classified_at", { withTimezone: true }).notNull().defaultNow(),
    adminSubject: varchar("admin_subject", { length: 32 }),
    adminDecidedBy: varchar("admin_decided_by").references(() => users.id, { onDelete: "set null" }),
    adminDecidedAt: timestamp("admin_decided_at", { withTimezone: true }),
  },
  (table) => ({ statusIdx: index("catalog_lessons_status_idx").on(table.classificationStatus) }),
);

/**
 * Tantárgyi katalógus-bank tétele: a `subject` a bank (minden tantárgy és ág külön). `status`: active | flagged (gépi lelet,
 * admin-átnézésig szó szerint nem vehető át) | review (a lecke besorolása nem egyező) | rejected (admin). Az admin által
 * beállított státuszt (`status_by_admin`) az újraimport nem írja felül.
 */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    subject: varchar("subject", { length: 32 }).notNull(),
    grade: integer("grade"),
    topicArea: text("topic_area"),
    topic: text("topic"),
    lessonType: varchar("lesson_type", { length: 32 }),
    kind: varchar("kind", { length: 16 }).notNull(),
    prompt: text("prompt").notNull(),
    body: text("body"),
    options: jsonb("options").$type<string[]>(),
    correctIndex: integer("correct_index"),
    accepted: jsonb("accepted").$type<string[]>(),
    keywordGroups: jsonb("keyword_groups").$type<string[][]>(),
    steps: jsonb("steps").$type<string[]>(),
    pair: jsonb("pair").$type<{ source: string; target: string; sourceLang: string; targetLang: string }>(),
    conceptIds: jsonb("concept_ids").$type<string[]>(),
    provenances: jsonb("provenances").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** parent_verified | pipeline_verified */
    trust: varchar("trust", { length: 24 }).notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    statusByAdmin: boolean("status_by_admin").notNull().default(false),
    checks: jsonb("checks").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    fingerprint: varchar("fingerprint", { length: 32 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    subjectFingerprintIdx: uniqueIndex("catalog_items_subject_fingerprint_idx").on(table.subject, table.fingerprint),
    subjectStatusIdx: index("catalog_items_subject_status_idx").on(table.subject, table.status),
    subjectTopicIdx: index("catalog_items_subject_topic_idx").on(table.subject, table.grade, table.topicArea),
  }),
);

/**
 * Spec 2026-10-06-s8-tanuloi-eredmenyesseg — tételenkénti tanulói eredményesség, a katalógus-tétel tartalmi lenyomatára
 * (`catalog_items.fingerprint`) kulcsolva. Csak összesített darabszám; nincs felhasználó- vagy lecke-azonosító.
 */
export const catalogItemOutcomes = pgTable("catalog_item_outcomes", {
  fingerprint: varchar("fingerprint", { length: 32 }).primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  correct: integer("correct").notNull().default(0),
  /** Helyes ÉS segítség nélkül. */
  independentCorrect: integer("independent_correct").notNull().default(0),
  rate: real("rate").generatedAlwaysAs(sql`CASE WHEN attempts > 0 THEN correct::real / attempts END`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CatalogLessonRow = typeof catalogLessons.$inferSelect;
export type CatalogItemRow = typeof catalogItems.$inferSelect;

/**
 * Spec 2026-10-06-s5-tantargyi-memoria (migráció 0024): tantárgyi memória-kártya = egy tantárgy visszatérő hibaosztálya egy
 * lépésen (dedup-kulcs: tantárgy + lépés + kód lenyomata). Szabad szöveg csak a titok-redaktált javító összefoglaló.
 */
export const subjectMemoryCards = pgTable(
  "subject_memory_cards",
  {
    fingerprint: varchar("fingerprint", { length: 32 }).primaryKey(),
    subject: varchar("subject", { length: 32 }).notNull(),
    step: varchar("step", { length: 32 }).notNull(),
    code: varchar("code", { length: 64 }).notNull(),
    occurrences: integer("occurrences").notNull().default(0),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull(),
    /** open | watch | closed — az írás pillanatáé; olvasáskor újraszámolva (statusAt). */
    status: varchar("status", { length: 8 }).notNull(),
    evidence: jsonb("evidence").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    correctiveSummary: text("corrective_summary"),
    correctiveAt: timestamp("corrective_at", { withTimezone: true }),
    correctiveCount: integer("corrective_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ subjectStatusIdx: index("subject_memory_cards_subject_status_idx").on(table.subject, table.status) }),
);

/** Egy bizonyíték (futás / lektorált job) egy kártyán egyszer számol — az idempotencia alapja. */
export const subjectMemoryEvents = pgTable(
  "subject_memory_events",
  {
    cardFingerprint: varchar("card_fingerprint", { length: 32 }).notNull().references(() => subjectMemoryCards.fingerprint, { onDelete: "cascade" }),
    evidenceKey: varchar("evidence_key", { length: 160 }).notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.cardFingerprint, table.evidenceKey] }) }),
);

export type SubjectMemoryCardRow = typeof subjectMemoryCards.$inferSelect;

/**
 * Websuli Design §7 — memóriakártya-ismétlés (migrations/0027_review_states.sql). Tanuló × lecke × kártya aktuális állapota és
 * minden értékelés tanulási eseményként. Szöveget nem tárol, csak azonosítót, értékelést és időpontot.
 */
export const reviewStates = pgTable(
  "review_states",
  {
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    cardId: varchar("card_id", { length: 80 }).notNull(),
    intervalDays: integer("interval_days").notNull(),
    repetitions: integer("repetitions").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.userId, table.lessonId, table.cardId] }) }),
);

export const reviewEvents = pgTable(
  "review_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    cardId: varchar("card_id", { length: 80 }).notNull(),
    rating: varchar("rating", { length: 8 }).notNull().$type<import("./review-schedule").ReviewRating>(),
    /** Review #268: értékelésenként egyedi, újrapróbáláskor változatlan kliensazonosító (idempotencia). */
    requestId: varchar("request_id", { length: 64 }).notNull(),
    /** Az értékelés eredeti eredménye: az ismételt beküldés ezt kapja vissza, újabb léptetés nélkül. */
    result: jsonb("result").notNull().$type<import("./review-schedule").ReviewState>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    learnerIdx: index("review_events_learner_idx").on(table.userId, table.lessonId, table.createdAt),
    requestUnique: uniqueIndex("review_events_request_unique").on(table.userId, table.requestId),
  }),
);

/**
 * Websuli ikonkészlet (migrations/0028_design_assets.sql, docs/specs/2026-10-17-websuli-ikonkeszlet.md): a jóváhagyott,
 * MI-generált saját képek bájtjai és metaadatai. A szerver induláskor a verziókezelt katalógusból tölti (server/design-assets.ts).
 */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
export const designAssets = pgTable(
  "design_assets",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    kind: varchar("kind", { length: 16 }).notNull(),
    band: varchar("band", { length: 16 }).notNull(),
    subjects: text("subjects").array().notNull().default(sql`'{}'`),
    keywords: text("keywords").array().notNull().default(sql`'{}'`),
    /** Arculati bank (migrations/0029): a témaköri borító témakörkulcsa. */
    topic: varchar("topic", { length: 64 }),
    alt: text("alt").notNull(),
    mime: varchar("mime", { length: 32 }).notNull(),
    sha256: char("sha256", { length: 64 }).notNull(),
    bytes: bytea("bytes").notNull(),
    origin: text("origin").notNull(),
    model: varchar("model", { length: 80 }).notNull(),
    promptHash: varchar("prompt_hash", { length: 16 }).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ kindBandIdx: index("design_assets_kind_band_idx").on(table.kind, table.band) }),
);

/** Tanulói eredmény e-mailben (migrations/0030): körönként egy levél — a (lecke, fajta, kör) egyedi. Tanulói szöveget nem tárol. */
export const lessonResultEmails = pgTable(
  "lesson_result_emails",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 8 }).notNull().$type<"tasks" | "quiz">(),
    roundKey: char("round_key", { length: 64 }).notNull(),
    percent: integer("percent").notNull(),
    /** Review #280: címzettenkénti kézbesítés (a hiányzó címzett pótolható). */
    delivered: text("delivered").array().notNull().default(sql`'{}'`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ roundUnique: uniqueIndex("lesson_result_emails_round_unique").on(table.lessonId, table.kind, table.roundKey) }),
);

/** U4 (docs/specs/2026-11-24-osszevont-eredmenylevel.md): a kétrészes lecke félretett végleges részeredménye (0047). */
/** D1H-1 (migrations/0049): a forrás kivágott képei, tartalomcímzetten (sha256). */
export const lessonSourceImages = pgTable("lesson_source_images", {
  id: char("id", { length: 64 }).primaryKey(),
  mime: varchar("mime", { length: 32 }).notNull(),
  bytes: bytea("bytes").notNull(),
  sourceUrl: text("source_url"),
  sourceFile: text("source_file"),
  page: smallint("page"),
  credit: text("credit").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const lessonResultPending = pgTable(
  "lesson_result_pending",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    ownerKey: varchar("owner_key", { length: 128 }).notNull(),
    kind: varchar("kind", { length: 8 }).notNull().$type<"tasks" | "quiz">(),
    roundId: varchar("round_id", { length: 128 }).notNull(),
    graded: jsonb("graded"),
    learner: jsonb("learner"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    sentReason: varchar("sent_reason", { length: 8 }).$type<"pair" | "timeout">(),
    /** U4b review #586 (0048): a pár közös kulcsa és a sikeres kézbesítés ideje (kézbesítetlen pár újrapróbálható). */
    pairKey: char("pair_key", { length: 64 }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => ({
    // Review #585: a 0047-es migráció CHECK-jei azonos néven (sémaexportból létrehozott táblán is éljenek).
    kindCheck: check("lesson_result_pending_kind_check", sql`${table.kind} IN ('tasks', 'quiz')`),
    sentReasonCheck: check("lesson_result_pending_sent_reason_check", sql`${table.sentReason} IN ('pair', 'timeout')`),
    openHasContent: check("lesson_result_pending_open_has_content", sql`${table.sentAt} IS NOT NULL OR (${table.graded} IS NOT NULL AND ${table.learner} IS NOT NULL)`),
    openUnique: uniqueIndex("lesson_result_pending_open_unique").on(table.lessonId, table.ownerKey, table.kind).where(sql`sent_at IS NULL`),
    openAge: index("lesson_result_pending_open_age").on(table.createdAt).where(sql`sent_at IS NULL`),
    undelivered: index("lesson_result_pending_undelivered").on(table.sentAt).where(sql`sent_at IS NOT NULL AND delivered_at IS NULL`),
  }),
);

/**
 * EMAIL-FELBESZAKADT-DEPLOY (migrations/0050, docs/specs/2026-12-02-eredmeny-email-atadas.md): the waiting "abandoned quiz" snapshot
 * handed off on shutdown; another instance adopts it with the remaining delay. `payload` (learner content) is NULL once sent / dropped.
 */
export const lessonResultPartialHandoff = pgTable(
  "lesson_result_partial_handoff",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    roundId: varchar("round_id", { length: 128 }).notNull(),
    ownerKey: char("owner_key", { length: 64 }).notNull(),
    answered: integer("answered").notNull().default(0),
    startedAt: bigint("started_at", { mode: "number" }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    payload: jsonb("payload"),
    status: varchar("status", { length: 8 }).notNull().default("pending").$type<"pending" | "sent" | "dropped">(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    statusCheck: check("lesson_result_partial_handoff_status_check", sql`${table.status} IN ('pending', 'sent', 'dropped')`),
    pendingHasPayload: check("lesson_result_partial_handoff_pending_has_payload", sql`${table.status} <> 'pending' OR ${table.payload} IS NOT NULL`),
    pendingUnique: uniqueIndex("lesson_result_partial_handoff_pending_unique").on(table.lessonId, table.roundId).where(sql`status = 'pending'`),
    pendingDue: index("lesson_result_partial_handoff_pending_due").on(table.dueAt).where(sql`status = 'pending'`),
  }),
);

/** EMAIL-FELBESZAKADT-DEPLOY (0050): durable trace of a learner's final quiz round — suppresses their abandoned mail on any instance. */
export const lessonResultLearnerFinals = pgTable(
  "lesson_result_learner_finals",
  {
    ownerKey: char("owner_key", { length: 64 }).notNull(),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    roundId: varchar("round_id", { length: 128 }).notNull(),
    startedAt: bigint("started_at", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.ownerKey, table.lessonId, table.roundId] }),
    age: index("lesson_result_learner_finals_age").on(table.createdAt),
  }),
);

/**
 * Spec 2026-10-20-s4 (S4b, migrations/0037): feladatszintű, NÉVTELEN tanulói eredmény körönként — tanulói szöveg és felhasználó nélkül.
 * A gépi rubrika-szigorítás (S3c) mérése és automatikus lazítása (S4c) ebből számol.
 */
export const taskResults = pgTable(
  "task_results",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: varchar("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    taskId: varchar("task_id", { length: 64 }).notNull(),
    roundKey: char("round_key", { length: 64 }).notNull(),
    /** Review #340: álnevesített közreműködő-kulcs (HMAC) — a lazítási küszöb közreműködőnként számol. */
    contributor: char("contributor", { length: 64 }).notNull(),
    /** Review #340: a feladat pontozási lenyomata (`rubricHash`) — a statisztika csak az aktuális rubrikára számol. */
    rubricHash: char("rubric_hash", { length: 64 }).notNull(),
    detState: varchar("det_state", { length: 8 }).notNull().$type<"ok" | "partial" | "fail">(),
    finalState: varchar("final_state", { length: 8 }).notNull().$type<"ok" | "partial" | "fail">(),
    arbiterRaised: boolean("arbiter_raised").notNull().default(false),
    tightenedOnlyMiss: boolean("tightened_only_miss").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ roundUnique: uniqueIndex("task_results_round_unique").on(table.lessonId, table.taskId, table.roundKey) }),
);

/** Napi tananyag-emlékeztető ismétlésvédelme (migrations/0031): címenként naponta legfeljebb egy levél. */
export const dailyReminderEmails = pgTable(
  "daily_reminder_emails",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    email: varchar("email").notNull(),
    day: date("day").notNull(),
    materialId: varchar("material_id").notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending").$type<"pending" | "sent" | "failed">(),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ emailDay: uniqueIndex("daily_reminder_emails_email_day_unique").on(table.email, table.day) }),
);

/** Tanulói profil (migrations/0032): a tanuló egy sor; a személyes link tokenje a token_version-nel vonható vissza. */
export const learners = pgTable("learners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 80 }).notNull(),
  grade: integer("grade").notNull(),
  tokenVersion: integer("token_version").notNull().default(1),
  /** S4 (migrations/0033): egy inaktivitási időszakra egy riasztás. */
  inactivityAlertedAt: timestamp("inactivity_alerted_at", { withTimezone: true }),
  /** Review #304: az aktuális inaktivitási időszak kulcsa és a benne már értesített admin-címzettek. */
  inactivityAlertKey: text("inactivity_alert_key"),
  inactivityAlertedTo: text("inactivity_alerted_to").array().notNull().default(sql`'{}'::text[]`),
  /** „Mai felfedezés” hírlevél (migrations/0034): érdeklődési címkék és a napi hírlevél kapcsolója (alapból KI). */
  interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
  newsletter: boolean("newsletter").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Előfizetés S2a (migrations/0055): családi fiók gyereke — a név csak az admin tanulók között egyedi, és az admin listákon nem látszik. */
  familyManaged: boolean("family_managed").notNull().default(false),
}, () => ({
  adminNameUnique: uniqueIndex("learners_admin_name_lower_unique").on(sql`lower(name)`).where(sql`NOT family_managed`),
}));
export type Learner = typeof learners.$inferSelect;

/** „Mai felfedezés” hírlevél (migrations/0035): tanulónként és naponként egy foglalás → küldés. */
export const learnerNewsletters = pgTable(
  "learner_newsletters",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    learnerId: varchar("learner_id").notNull().references(() => learners.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending").$type<"pending" | "sent" | "failed" | "skipped">(),
    attempts: integer("attempts").notNull().default(1),
    articleUrl: text("article_url"),
    articleTitle: text("article_title"),
    materialId: varchar("material_id"),
    /** Review #313: a kiválasztott cikk szövege és a kézbesített címek kivonata (nem cím). */
    teaser: text("teaser"),
    question: text("question"),
    deliveredTo: text("delivered_to").array().notNull().default(sql`'{}'::text[]`),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ learnerDayIdx: uniqueIndex("learner_newsletters_learner_day_idx").on(table.learnerId, table.day) }),
);

/** Megtekintés és eredmény tanulónként (migrations/0032); megőrzés 365 nap. */
export const learnerActivity = pgTable(
  "learner_activity",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    learnerId: varchar("learner_id").notNull().references(() => learners.id, { onDelete: "cascade" }),
    materialId: varchar("material_id"),
    kind: varchar("kind", { length: 16 }).notNull().$type<"view" | "result">(),
    percent: integer("percent"),
    summary: text("summary"),
    /** SZULOI-HETI-KERDESTEMA (migrations/0053): at most 3 missed quiz questions `{ topic, question }` — never the child's answer. */
    missedTopics: jsonb("missed_topics").$type<MissedTopic[] | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ learnerCreated: index("learner_activity_learner_created_idx").on(table.learnerId, table.createdAt) }),
);

/** A kisfilmek médiája (migrations/0039): tartalomcímzett kép / hang / mozgókép; a sor soha nem módosul. */
export const lessonClipMedia = pgTable("lesson_clip_media", {
  id: char("id", { length: 32 }).primaryKey(),
  kind: varchar("kind", { length: 8 }).notNull().$type<"image" | "audio" | "video">(),
  mime: varchar("mime", { length: 40 }).notNull(),
  bytes: bytea("bytes").notNull(),
  size: integer("size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Az árvaság kezdete (0044): a söprés jelöli, csak a türelmi idő után töröl; újrahivatkozáskor NULL. */
  orphanedAt: timestamp("orphaned_at", { withTimezone: true }),
});

/**
 * A nyelvleckék előre gyártott felolvasó hangjai (migrations/0043; terv 2026-11-18-tananyag-gyartas-minoseg, S8b / D4). Az azonosító a
 * (hangverzió, nyelv, normalizált szöveg) lenyomata (shared/tts-audio-key.ts); a szöveg nem tárolódik, a sor soha nem módosul.
 */
export const lessonTtsAudio = pgTable(
  "lesson_tts_audio",
  {
    id: char("id", { length: 32 }).primaryKey(),
    voiceVersion: varchar("voice_version", { length: 16 }).notNull(),
    language: varchar("language", { length: 8 }).notNull(),
    mime: varchar("mime", { length: 40 }).notNull(),
    bytes: bytea("bytes").notNull(),
    // A migráció `CHECK (size > 0)` megkötését a séma — a repó meglévő tábláinak mintájára (pl. lesson_clip_media) — nem fejezi ki;
    // az érvényes méretet az írás előtt a tároló réteg ellenőrzi (server/tts/audio-store.ts).
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ voiceLanguage: index("lesson_tts_audio_voice_language_idx").on(table.voiceVersion, table.language) }),
);

/**
 * JM7a játékos-fiók (migrations/0040; docs/specs/2026-11-16-jatekok-jatekelmeny.md 10.4, D11 / D12). SZERKEZETILEG külön a
 * `users`-től: nincs admin-mezője, a belépés külön munkamenet-kulcsot (`session.player`) állít, `req.user`-t soha.
 * Az e-mail kisbetűsítve (trim + NFC); más felhasználónak soha nem látszik. Életkor és valódi név nem tárolódik.
 */
export const playerAccounts = pgTable("player_accounts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email", { length: 254 }).notNull().unique(),
  /**
   * P-020 (migrations/0045): a postafiók-kulcs (generált; = codes.ts `accountEmailKey`): Gmailen pont / `+címke` / googlemail
   * nélkül, máshol csak trim + kisbetű. Egyedi az `email_key_dup` sorszámmal együtt (a migráció előtti ütközések miatt).
   */
  emailKey: varchar("email_key", { length: 254 }).generatedAlwaysAs(sql`CASE WHEN split_part(lower(btrim(email)), '@', 2) IN ('gmail.com', 'googlemail.com') THEN replace(split_part(split_part(lower(btrim(email)), '@', 1), '+', 1), '.', '') || '@gmail.com' ELSE lower(btrim(email)) END`),
  /**
   * P-020: a migráció előtt már ütköző (azonos `email_key`-ű) sorok sorszáma (legrégebbi 0, kézi összevonásra vár); új sor
   * mindig 0 → az (email_key, email_key_dup) egyedi index új aliast nem enged.
   */
  emailKeyDup: smallint("email_key_dup").notNull().default(0),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  nickname: varchar("nickname", { length: 24 }),
  nicknameKey: varchar("nickname_key", { length: 32 }).unique(),
  avatarKey: varchar("avatar_key", { length: 32 }),
  friendCode: char("friend_code", { length: 8 }).unique(),
  linkedLearnerId: varchar("linked_learner_id").references(() => learners.id, { onDelete: "set null" }),
  googleSub: varchar("google_sub", { length: 64 }).unique(),
  bannedAt: timestamp("banned_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
}, (table) => ({
  emailKeyUnique: uniqueIndex("player_accounts_email_key_unique").on(table.emailKey, table.emailKeyDup),
}));
export type PlayerAccount = typeof playerAccounts.$inferSelect;

/**
 * Előfizetés S2a (migrations/0055): családi fiók. A szülő a `player_accounts` fiókja, a gyerek egy `learners` sor a `family_children`
 * kapcsolóval. RESTRICT: gyerekprofil nem maradhat gazdátlanul; a törlés sorrendje a server/player/family-store.ts-ben.
 */
export const families = pgTable("families", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ownerAccountId: varchar("owner_account_id").notNull().unique().references(() => playerAccounts.id, { onDelete: "restrict" }),
  /** Előfizetés S2d (migrations/0057): a szülő kér-e levelet a gyerekei eredményeiről. */
  resultEmails: boolean("result_emails").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Az elfogadott szöveg fajtája, változata és időpontja. */
export const familyConsents = pgTable("family_consents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  familyId: varchar("family_id").notNull().references(() => families.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 16 }).notNull().$type<"terms" | "privacy" | "guardian">(),
  version: varchar("version", { length: 32 }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  unique: uniqueIndex("family_consents_unique").on(table.familyId, table.kind, table.version),
  kindCheck: check("family_consents_kind_check", sql`kind IN ('terms', 'privacy', 'guardian')`),
}));

export const familyChildren = pgTable("family_children", {
  learnerId: varchar("learner_id").primaryKey().references(() => learners.id, { onDelete: "cascade" }),
  familyId: varchar("family_id").notNull().references(() => families.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({ familyIdx: index("family_children_family_idx").on(table.familyId) }));

/** Előfizetés F8 (migrations/0064): a szülő kérése egy saját tananyagra; `html_file_id` a gyártás indításakor létrejövő családi anyag. */
export const ownMaterialRequests = pgTable("own_material_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  familyId: varchar("family_id").notNull().references(() => families.id, { onDelete: "cascade" }),
  grade: smallint("grade").notNull(),
  subject: varchar("subject", { length: 60 }).notNull(),
  topic: varchar("topic", { length: 200 }).notNull(),
  note: varchar("note", { length: 1000 }).notNull().default(""),
  status: varchar("status", { length: 16 }).notNull().default("draft").$type<"draft" | "waiting" | "working" | "done" | "rejected">(),
  htmlFileId: varchar("html_file_id").unique().references(() => htmlFiles.id, { onDelete: "set null" }),
  runId: varchar("run_id"),
  runStartedAt: timestamp("run_started_at", { withTimezone: true }),
  rejectReason: varchar("reject_reason", { length: 500 }),
  handledBy: varchar("handled_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
}, (table) => ({
  familyIdx: index("own_material_requests_family_idx").on(table.familyId),
  draftUnique: uniqueIndex("own_material_requests_draft_unique").on(table.familyId).where(sql`status = 'draft'`),
  gradeCheck: check("own_material_requests_grade_check", sql`grade BETWEEN 1 AND 12`),
  statusCheck: check("own_material_requests_status_check", sql`status IN ('draft', 'waiting', 'working', 'done', 'rejected') AND (status = 'draft') = (submitted_at IS NULL) AND (status IN ('done', 'rejected')) = (closed_at IS NOT NULL)`),
}));

/** F8: a kéréshez feltöltött lapok; a lezárás után 30 nappal törlődnek. */
export const ownMaterialFiles = pgTable("own_material_files", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  requestId: varchar("request_id").notNull().references(() => ownMaterialRequests.id, { onDelete: "cascade" }),
  position: smallint("position").notNull(),
  mime: varchar("mime", { length: 32 }).notNull(),
  bytes: bytea("bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  positionUnique: uniqueIndex("own_material_files_position_unique").on(table.requestId, table.position),
  positionCheck: check("own_material_files_position_check", sql`position BETWEEN 1 AND 5`),
  mimeCheck: check("own_material_files_mime_check", sql`mime IN ('image/jpeg', 'application/pdf')`),
}));

/** F8: a keret egységei; egy sor egy saját tananyag, a felhasznált sorban a kérés áll. */
export const ownMaterialCredits = pgTable("own_material_credits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  familyId: varchar("family_id").notNull().references(() => families.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 16 }).notNull().$type<"vip" | "purchase">(),
  /** A forráson belül egyedi: előfizetés és hónap, illetve megrendelés és sorszám. */
  reference: varchar("reference", { length: 128 }).notNull(),
  subscriptionId: varchar("subscription_id").references((): AnyPgColumn => billingSubscriptions.id, { onDelete: "set null" }),
  /** F12 (migrations/0065): a vásárolt egység megrendelése. */
  orderId: varchar("order_id").references((): AnyPgColumn => billingOrders.id, { onDelete: "set null" }),
  requestId: varchar("request_id").unique().references(() => ownMaterialRequests.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  referenceUnique: uniqueIndex("own_material_credits_reference_unique").on(table.source, table.reference),
  familyIdx: index("own_material_credits_family_idx").on(table.familyId),
  orderIdx: index("own_material_credits_order_idx").on(table.orderId).where(sql`order_id IS NOT NULL`),
  sourceCheck: check("own_material_credits_source_check", sql`source IN ('vip', 'purchase')`),
}));

/** Előfizetés S2c (migrations/0056): a gyerek eszközének egyszeri belépőkódja — gyerekenként egy, csak HMAC-lenyomatként. */
export const familyPairCodes = pgTable("family_pair_codes", {
  learnerId: varchar("learner_id").primaryKey().references(() => learners.id, { onDelete: "cascade" }),
  codeHash: char("code_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * Előfizetés F2 (migrations/0058): fizetés. Gyerekadat egyikben sincs; a szülői fiók törlése után a számlázási sor hivatkozás nélkül marad.
 * Az állapotváltás szabályai: shared/billing.ts, az írás: server/billing/store.ts.
 */
export const billingAccounts = pgTable("billing_accounts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ownerAccountId: varchar("owner_account_id").unique().references(() => playerAccounts.id, { onDelete: "set null" }),
  name: varchar("name", { length: 200 }).notNull(),
  country: char("country", { length: 2 }).notNull(),
  postalCode: varchar("postal_code", { length: 16 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  address: varchar("address", { length: 200 }).notNull(),
  stripeCustomerId: varchar("stripe_customer_id", { length: 255 }).unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A megrendelés bizonyítéka: ár, árváltozat, elfogadott szövegváltozat és a nyilatkozatok ideje. */
export const billingOrders = pgTable("billing_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  accountId: varchar("account_id").notNull().references(() => billingAccounts.id, { onDelete: "restrict" }),
  product: varchar("product", { length: 16 }).notNull().$type<ProductCode>(),
  amountHuf: integer("amount_huf").notNull(),
  priceVersion: varchar("price_version", { length: 32 }).notNull(),
  termsVersion: varchar("terms_version", { length: 32 }).notNull(),
  consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull().unique(),
  status: varchar("status", { length: 16 }).notNull().default("pending").$type<"pending" | "paid" | "expired">(),
  /** F3 (migrations/0060): a szolgáltató fizetőoldalának azonosítója. */
  checkoutId: varchar("checkout_id", { length: 255 }).unique(),
  /** F12 (migrations/0065): a bankjánál vitatott egyszeri vásárlás; amíg ki van töltve, a kerete nem használható. */
  disputedAt: timestamp("disputed_at", { withTimezone: true }),
  /** F12: az egyszeri vásárlás visszaigazoló levele. */
  mailedAt: timestamp("mailed_at", { withTimezone: true }),
  mailAttempts: integer("mail_attempts").notNull().default(0),
  mailNextAt: timestamp("mail_next_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  accountIdx: index("billing_orders_account_idx").on(table.accountId),
  amountCheck: check("billing_orders_amount_check", sql`amount_huf > 0`),
  statusCheck: check("billing_orders_status_check", sql`status IN ('pending', 'paid', 'expired')`),
}));

export const billingSubscriptions = pgTable("billing_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  accountId: varchar("account_id").notNull().references(() => billingAccounts.id, { onDelete: "restrict" }),
  provider: varchar("provider", { length: 16 }).notNull().$type<BillingProvider>(),
  externalId: varchar("external_id", { length: 255 }).notNull(),
  product: varchar("product", { length: 16 }).notNull().$type<SubscriptionProduct>(),
  state: varchar("state", { length: 16 }).notNull().$type<SubscriptionState>(),
  periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
  periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
  graceUntil: timestamp("grace_until", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  /** F6: a vevő a bankjánál vitatja a fizetést; amíg ki van töltve, az élő előfizetés `suspended`. */
  disputedAt: timestamp("disputed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  externalUnique: uniqueIndex("billing_subscriptions_external_unique").on(table.provider, table.externalId),
  oneLive: uniqueIndex("billing_subscriptions_one_live").on(table.accountId).where(sql`state IN ('pending', 'active', 'past_due', 'suspended')`),
  providerCheck: check("billing_subscriptions_provider_check", sql`provider IN ('stripe', 'paypal')`),
  stateCheck: check("billing_subscriptions_state_check", sql`state IN ('pending', 'active', 'past_due', 'suspended', 'expired', 'ended', 'revoked')`),
  periodCheck: check("billing_subscriptions_period_check", sql`period_start < period_end`),
  graceCheck: check("billing_subscriptions_grace_check", sql`(state = 'past_due') = (grace_until IS NOT NULL)`),
}));

/** Csak hozzáfűzés: javítás új sorral. */
export const billingPayments = pgTable("billing_payments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  accountId: varchar("account_id").notNull().references(() => billingAccounts.id, { onDelete: "restrict" }),
  subscriptionId: varchar("subscription_id").references(() => billingSubscriptions.id, { onDelete: "restrict" }),
  orderId: varchar("order_id").references(() => billingOrders.id, { onDelete: "restrict" }),
  provider: varchar("provider", { length: 16 }).notNull().$type<BillingProvider>(),
  externalId: varchar("external_id", { length: 255 }).notNull(),
  amountHuf: integer("amount_huf").notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  externalUnique: uniqueIndex("billing_payments_external_unique").on(table.provider, table.externalId),
  accountIdx: index("billing_payments_account_idx").on(table.accountId),
  orderIdx: index("billing_payments_order_idx").on(table.orderId).where(sql`order_id IS NOT NULL`),
  providerCheck: check("billing_payments_provider_check", sql`provider IN ('stripe', 'paypal')`),
  amountCheck: check("billing_payments_amount_check", sql`amount_huf > 0`),
}));

/** F5 (migrations/0061): a szülőnek küldött fizetési levelek nyoma, szakaszonként egy; cím nincs benne. */
export const billingMails = pgTable("billing_mails", {
  subscriptionId: varchar("subscription_id").notNull().references(() => billingSubscriptions.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 24 }).notNull(),
  periodKey: varchar("period_key", { length: 32 }).notNull(),
  attempts: integer("attempts").notNull().default(1),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
}, (table) => ({ pk: primaryKey({ name: "billing_mails_pk", columns: [table.subscriptionId, table.kind, table.periodKey] }) }));

/** F6 (migrations/0063): számlák és sztornók sora, fizetésenként fajtánként egy; a sor azonosítóját a számlázó is megkapja (server/billing/documents.ts). */
export const billingDocuments = pgTable("billing_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  paymentId: varchar("payment_id").notNull().references(() => billingPayments.id, { onDelete: "restrict" }),
  kind: varchar("kind", { length: 16 }).notNull().$type<"invoice" | "storno">(),
  amountHuf: integer("amount_huf").notNull(),
  /** A vevő neve és címe a fizetéskor. */
  buyer: jsonb("buyer").notNull(),
  product: varchar("product", { length: 16 }),
  periodStart: timestamp("period_start", { withTimezone: true }),
  periodEnd: timestamp("period_end", { withTimezone: true }),
  status: varchar("status", { length: 16 }).notNull().default("waiting").$type<"waiting" | "attention" | "issued">(),
  number: varchar("number", { length: 64 }),
  provider: varchar("provider", { length: 32 }),
  providerId: varchar("provider_id", { length: 255 }),
  issuedAt: timestamp("issued_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }).defaultNow(),
  errorCode: varchar("error_code", { length: 64 }),
  alertedAt: timestamp("alerted_at", { withTimezone: true }),
  editedBy: varchar("edited_by"),
  editedAt: timestamp("edited_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  paymentUnique: uniqueIndex("billing_documents_payment_unique").on(table.paymentId, table.kind),
  openIdx: index("billing_documents_open_idx").on(table.nextRunAt).where(sql`status = 'waiting'`),
  kindCheck: check("billing_documents_kind_check", sql`kind IN ('invoice', 'storno')`),
  amountCheck: check("billing_documents_amount_check", sql`amount_huf > 0`),
  statusCheck: check("billing_documents_status_check", sql`status IN ('waiting', 'attention', 'issued') AND (status = 'issued') = (number IS NOT NULL AND issued_at IS NOT NULL)`),
}));

/** F7 (migrations/0062, 0065): elállási nyilatkozat, előfizetésenként vagy egyszeri vásárlásonként egy; a hátralévő teendőket a `next_run_at` ütemezi (server/billing/withdrawals.ts). */
export const billingWithdrawals = pgTable("billing_withdrawals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  subscriptionId: varchar("subscription_id").unique().references(() => billingSubscriptions.id, { onDelete: "restrict" }),
  orderId: varchar("order_id").unique().references(() => billingOrders.id, { onDelete: "restrict" }),
  name: varchar("name", { length: 200 }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  ackSentAt: timestamp("ack_sent_at", { withTimezone: true }),
  stoppedAt: timestamp("stopped_at", { withTimezone: true }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /** Az admin azonosítója; hivatkozás nélkül, hogy a fiókja törlése után is megmaradjon. */
  approvedBy: varchar("approved_by"),
  failedAt: timestamp("failed_at", { withTimezone: true }),
  refundedAt: timestamp("refunded_at", { withTimezone: true }),
  refundMailAt: timestamp("refund_mail_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
}, (table) => ({
  dueIdx: index("billing_withdrawals_due_idx").on(table.nextRunAt).where(sql`next_run_at IS NOT NULL`),
  subjectCheck: check("billing_withdrawals_subject_check", sql`num_nonnulls(subscription_id, order_id) = 1`),
  approvedCheck: check("billing_withdrawals_approved_check", sql`(approved_at IS NULL) = (approved_by IS NULL) AND (refunded_at IS NULL OR failed_at IS NULL)`),
}));

/** F7: a visszatérítések a szolgáltató állapotával. `approved_by` üres, ha a szolgáltató felületén indították. */
export const billingRefunds = pgTable("billing_refunds", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  withdrawalId: varchar("withdrawal_id").notNull().references(() => billingWithdrawals.id, { onDelete: "restrict" }),
  paymentId: varchar("payment_id").notNull().references(() => billingPayments.id, { onDelete: "restrict" }),
  provider: varchar("provider", { length: 16 }).notNull().$type<BillingProvider>(),
  externalId: varchar("external_id", { length: 255 }).notNull(),
  amountHuf: integer("amount_huf").notNull(),
  status: varchar("status", { length: 24 }).notNull(),
  approvedBy: varchar("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  externalUnique: uniqueIndex("billing_refunds_external_unique").on(table.provider, table.externalId),
  providerCheck: check("billing_refunds_provider_check", sql`provider IN ('stripe', 'paypal')`),
  amountCheck: check("billing_refunds_amount_check", sql`amount_huf > 0`),
}));

/** A szolgáltató eseményei (ismétlésvédelem, újrapróba); a nyers törzs nem tárolódik. */
export const billingEvents = pgTable("billing_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  provider: varchar("provider", { length: 16 }).notNull().$type<BillingProvider>(),
  eventId: varchar("event_id", { length: 255 }).notNull(),
  type: varchar("type", { length: 100 }).notNull(),
  objectId: varchar("object_id", { length: 255 }),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  errorCode: varchar("error_code", { length: 64 }),
}, (table) => ({
  eventUnique: uniqueIndex("billing_events_event_unique").on(table.provider, table.eventId),
  openIdx: index("billing_events_open_idx").on(table.nextAttemptAt).where(sql`processed_at IS NULL`),
  providerCheck: check("billing_events_provider_check", sql`provider IN ('stripe', 'paypal')`),
}));

/**
 * JM7a egyszeri belépőkódok (migrations/0040): a kód és a link-token csak HMAC-hash-ként; a megerősítendő cím a rekordban
 * (a kódos és a linkes út ugyanabba a közös, atomikus megerősítésbe fut), beváltáskor / lejáratkor üresre törölve.
 * Egyszer használható, lejár; `attempts` = a rekord HIBÁS próbái (≤ 5).
 */
export const playerAuthCodes = pgTable(
  "player_auth_codes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    emailNormalized: varchar("email_normalized", { length: 254 }).notNull(),
    emailHash: char("email_hash", { length: 64 }).notNull(),
    /** A korlátok kulcsa: a kanonizált cím (aliasok összevonva) HMAC-je — nem fiók-azonosító. */
    limitHash: char("limit_hash", { length: 64 }).notNull(),
    codeHash: char("code_hash", { length: 64 }).notNull(),
    linkHash: char("link_hash", { length: 64 }).notNull().unique(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    emailIdx: index("player_auth_codes_email_idx").on(table.emailHash, table.createdAt),
    limitIdx: index("player_auth_codes_limit_idx").on(table.limitHash, table.createdAt),
    createdIdx: index("player_auth_codes_created_idx").on(table.createdAt),
  }),
);

/**
 * JM7b-utójavítás K1 (migrations/0041): a TÖRÖLT, de tiltott játékos-fiók címének kulcsolt, visszafejthetetlen ujjlenyomata
 * (HMAC a kanonizált címen — server/player/codes.ts `banFingerprint`) és a tiltás ideje. Új fiók ugyanerre a címre tiltottként
 * jön létre; a feloldás törli. A teljes cím nem tárolódik.
 */
export const playerBanFingerprints = pgTable("player_ban_fingerprints", {
  fingerprint: char("fingerprint", { length: 64 }).primaryKey(),
  /** A HMAC-kulcs rövid azonosítója (rotáció felismerése — codes.ts `banKeyId`). */
  keyId: char("key_id", { length: 16 }).notNull(),
  bannedAt: timestamp("banned_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Adventi naptár (migrations/0042; docs/specs/2026-11-18-adventi-naptar.md R7, 16.8): alanyonként és évadonként egy sor.
 * Alany: párosított tanuló (`learner`), játékos-fiók (`player`), névtelen eszköz (`device`) vagy admin előnézet (`preview`).
 * A `plan` (kiosztás) és a `doors` (válaszok) körönként tárolt JSON; név, token, e-mail-cím nincs a sorban. A `mailed_to` a szülői
 * levél foglalásai (`<kör>:<fajta>:<cím-lenyomat>`).
 */
export const adventProgress = pgTable(
  "advent_progress",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    season: integer("season").notNull(),
    subjectKind: varchar("subject_kind", { length: 8 }).notNull().$type<"learner" | "player" | "device" | "preview">(),
    subjectId: varchar("subject_id", { length: 64 }).notNull(),
    learnerId: varchar("learner_id").references(() => learners.id, { onDelete: "cascade" }),
    playerId: varchar("player_id").references(() => playerAccounts.id, { onDelete: "cascade" }),
    grade: integer("grade"),
    round: integer("round").notNull().default(1),
    plan: jsonb("plan").notNull().default(sql`'{}'::jsonb`),
    doors: jsonb("doors").notNull().default(sql`'{}'::jsonb`),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    passedAt: timestamp("passed_at", { withTimezone: true }),
    mailedTo: text("mailed_to").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    subjectUnique: uniqueIndex("advent_progress_subject_unique").on(table.season, table.subjectKind, table.subjectId),
    kindUpdatedIdx: index("advent_progress_kind_updated_idx").on(table.subjectKind, table.updatedAt),
    kindCheck: check("advent_progress_kind_check", sql`${table.subjectKind} IN ('learner', 'player', 'device', 'preview')`),
    learnerCheck: check("advent_progress_learner_check", sql`(${table.subjectKind} = 'learner') = (${table.learnerId} IS NOT NULL)`),
    playerCheck: check("advent_progress_player_check", sql`(${table.subjectKind} = 'player') = (${table.playerId} IS NOT NULL)`),
  }),
);
export type AdventProgressRow = typeof adventProgress.$inferSelect;

/**
 * Adventi értesítő (migrations/0042; terv 12.4, 16.6): címzettenként és évadonként egy foglalás. A cím NEM tárolódik — csak a
 * szerver titkával kulcsolt lenyomata (HMAC); a sorokat a takarító az évad után törli.
 */
export const adventAnnouncements = pgTable(
  "advent_announcements",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    season: integer("season").notNull(),
    recipientHash: char("recipient_hash", { length: 64 }).notNull(),
    source: varchar("source", { length: 16 }).notNull(),
    status: varchar("status", { length: 8 }).notNull().default("pending").$type<"pending" | "sent" | "failed">(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({ recipientUnique: uniqueIndex("advent_announcements_recipient_unique").on(table.season, table.recipientHash) }),
);
