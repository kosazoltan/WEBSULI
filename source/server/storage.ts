import {
  htmlFiles,
  users,
  families,
  emailSubscriptions,
  extraEmailAddresses,
  emailLogs,
  aiGenerationRequests,
  backups,
  materialViews,
  pushSubscriptions,
  tags,
  materialTags,
  materialStats,
  materialLikes,
  materialRatings,
  materialComments,
  scheduledJobs,
  systemPrompts,
  improvedHtmlFiles,
  materialImprovementBackups,
  lessons,
  type HtmlFile,
  type InsertHtmlFile,
  type User,
  type UpsertUser,
  type EmailSubscription,
  type InsertEmailSubscription,
  type ExtraEmail,
  type EmailLog,
  type InsertEmailLog,
  type AiGenerationRequest,
  type InsertAiGenerationRequest,
  type Backup,
  type MaterialView,
  type InsertMaterialView,
  type PushSubscription,
  type InsertPushSubscription,
  type Tag,
  type MaterialTag,
  type MaterialStat,
  type MaterialLike,
  type SystemPrompt,
  type ImprovedHtmlFile,
  type InsertImprovedHtmlFile,
  type MaterialImprovementBackup,
  type InsertMaterialImprovementBackup,
} from "@shared/schema";

import { db } from "./db";
import { eq, desc, gt, gte, lt, and, sql, inArray, getTableColumns } from "drizzle-orm";
import { reserveImprovementJob } from "./improve-job-reservation";
import { assertBackupFilesHaveContent } from "./lib/backup-guard";
import { logger } from "./lib/logger";
import { coversByFile, materialCoverId } from "@shared/lesson-cover";
import { isPlaceholderDescription, teaserFromText } from "@shared/lesson-teaser";
import { designThemeForClassroom } from "@shared/lesson-design";
import { thumbUrlFor } from "./design-assets";

// PostgreSQL native arrays and jsonb - no JSON parsing helpers needed

// Egy fájlhoz több lecke is tartozhat. A piszkozat nem takarhatja el a kiadott változatot.
// F8: a családi anyag egyik nyilvános lekérdezésben sincs benne.
export const publicMaterial = sql`${htmlFiles.familyId} IS NULL AND (${htmlFiles.contentType} <> 'lesson' OR EXISTS (
  SELECT 1 FROM ${lessons} WHERE ${lessons.htmlFileId} = ${htmlFiles.id} AND ${lessons.publishedAt} IS NOT NULL
))`;

export interface IStorage {
  // User operations - Required for Google OAuth and Email/Password Auth
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | null>;
  upsertUser(user: UpsertUser): Promise<User>;
  createUser(email: string, hashedPassword: string, firstName?: string, lastName?: string): Promise<User>;
  updatePassword(userId: string, hashedPassword: string): Promise<void>;
  updateLastSeenAt(userId: string): Promise<void>;

  // Admin user management operations
  getAllUsers(): Promise<User[]>;
  deleteUser(userId: string): Promise<boolean>;
  toggleUserBan(userId: string, banned: boolean): Promise<boolean>;
  toggleUserAdmin(userId: string, isAdmin: boolean): Promise<boolean>;

  // HTML file operations
  getAllHtmlFiles(options?: { includeUnpublished?: boolean }): Promise<HtmlFile[]>;
  getHtmlFile(id: string): Promise<HtmlFile | undefined>;
  createHtmlFile(file: InsertHtmlFile, userId: string, classroom: number): Promise<HtmlFile>;
  updateHtmlFile(id: string, userId: string, updates: { title?: string; description?: string; classroom?: number; displayOrder?: number }): Promise<HtmlFile | null>;
  deleteHtmlFile(id: string, userId: string): Promise<boolean>;
  getNewFilesCount(userId: string): Promise<number>;
  getNewFiles(userId: string): Promise<HtmlFile[]>;

  // Email subscription operations
  getEmailSubscription(userId: string): Promise<EmailSubscription | undefined>;
  upsertEmailSubscription(subscription: InsertEmailSubscription): Promise<EmailSubscription>;
  getActiveEmailSubscriptions(): Promise<Array<EmailSubscription & { user?: User }>>;

  // Extra email operations
  addExtraEmail(email: string, classrooms: number[], addedBy: string | null): Promise<ExtraEmail>;
  /** SEC-06b: a cím birtokosa által megerősített feliratkozás; a kikapcsolt cím újra aktív, az aktív cím osztályai nem változnak. */
  confirmExtraEmail(email: string, classrooms: number[]): Promise<void>;
  updateExtraEmailClassrooms(id: string, classrooms: number[]): Promise<ExtraEmail | null>;
  /** Napi emlékeztető: a cím tanulójának neve (null = nem tanuló / nem kap napi levelet). */
  updateExtraEmailStudentName(id: string, studentName: string | null): Promise<ExtraEmail | null>;
  getActiveExtraEmails(): Promise<ExtraEmail[]>;
  deleteExtraEmail(id: string): Promise<boolean>;
  /** Új tanév — minden aktív extra-email osztályait egyel feljebb lépteti (max 12). */
  bulkPromoteExtraEmailClassrooms(): Promise<number>;

  // Email log operations
  createEmailLog(log: InsertEmailLog): Promise<EmailLog>;
  getEmailLogsByFileId(fileId: string): Promise<EmailLog[]>;
  getRecentEmailLogs(limit?: number): Promise<EmailLog[]>;

  // AI generation request operations
  createAiGenerationRequest(request: InsertAiGenerationRequest): Promise<AiGenerationRequest>;
  updateAiGenerationRequest(id: string, updates: Partial<InsertAiGenerationRequest>): Promise<AiGenerationRequest | null>;
  getAiGenerationRequestsByUser(userId: string): Promise<AiGenerationRequest[]>;
  getRecentAiGenerationRequests(limit?: number): Promise<AiGenerationRequest[]>;

  // Backup operations
  createBackup(name: string, createdBy: string): Promise<Backup>;
  getAllBackups(): Promise<Backup[]>;
  getBackup(id: string): Promise<Backup | undefined>;
  deleteBackup(id: string): Promise<boolean>;
  deleteOldBackups(keepCount: number): Promise<number>;
  restoreBackup(id: string): Promise<boolean>;
  getAllHtmlFilesWithContent(): Promise<HtmlFile[]>;
  restoreMaterials(files: readonly HtmlFile[]): Promise<number>;

  // Material view tracking operations
  createMaterialView(view: InsertMaterialView): Promise<MaterialView>;
  getMaterialViewsByFile(materialId: string): Promise<MaterialView[]>;
  getRecentMaterialViews(limit?: number): Promise<Array<MaterialView & { user?: User; material?: HtmlFile }>>;
  getMaterialViewsBetween(from: Date, to: Date): Promise<Array<MaterialView & { user?: User; material?: HtmlFile }>>;
  getMaterialViewsCount(materialId: string): Promise<number>;

  // Push subscription operations
  createPushSubscription(subscription: InsertPushSubscription): Promise<PushSubscription>;
  deletePushSubscription(endpoint: string): Promise<boolean>;
  getPushSubscription(endpoint: string): Promise<PushSubscription | undefined>;
  getAllPushSubscriptions(): Promise<PushSubscription[]>;
  getUserPushSubscriptions(userId: string): Promise<PushSubscription[]>;

  // Backup export operation
  exportBackupSnapshot(): Promise<{
    htmlFiles: HtmlFile[];
    users: User[];
    extraEmails: Array<Omit<ExtraEmail, 'classrooms'> & { classrooms: number[] }>;
    materialViews: MaterialView[];
    emailSubscriptions: Array<Omit<EmailSubscription, 'classrooms'> & { classrooms: number[] }>;
    tags: Tag[];
    systemPrompts: SystemPrompt[];
    emailLogs: EmailLog[];
  }>;


  // Statistics operations
  getOverallStats(): Promise<{
    totalMaterials: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
  }>;
  getMaterialStatsById(materialId: string): Promise<MaterialStat | null>;
  getTopMaterials(limit: number): Promise<Array<{
    id: string;
    title: string;
    classroom: number;
    totalViews: number | null;
    totalLikes: number | null;
  }>>;
  getClassroomDistribution(): Promise<Array<{
    classroom: number;
    count: number;
  }>>;
  getEmailDeliveryStats(): Promise<{ sent: number; failed: number }>;
  updateMaterialStats(materialId: string): Promise<void>;

  // Tag operations
  getAllTags(): Promise<Tag[]>;
  getTag(id: string): Promise<Tag | undefined>;
  createTag(name: string, description?: string, color?: string): Promise<Tag>;
  updateTag(id: string, updates: { name?: string; description?: string; color?: string }): Promise<Tag | null>;
  deleteTag(id: string): Promise<boolean>;
  getMaterialTags(materialId: string): Promise<Tag[]>;
  addMaterialTag(materialId: string, tagId: string): Promise<MaterialTag>;
  removeMaterialTag(materialId: string, tagId: string): Promise<boolean>;

  // Like operations
  addMaterialLike(materialId: string, fingerprint: string, userId?: string): Promise<MaterialLike>;
  removeMaterialLike(materialId: string, fingerprint: string): Promise<boolean>;
  getMaterialLikes(materialId: string): Promise<number>;
  hasUserLiked(materialId: string, fingerprint: string): Promise<boolean>;
  getBatchMaterialLikes(materialIds: string[], fingerprint: string): Promise<Record<string, { liked: boolean; totalLikes: number }>>;
  getUserByGoogleId(googleId: string): Promise<User | null>;
  getUserByEmail(email: string): Promise<User | null>;
  upsertUser(user: UpsertUser): Promise<User>;

  // Improved files operations
  /** IMPROVE-JOB-DUP: `null`, ha a tananyagra már fut javítás (atomikus foglalás). */
  createImprovedHtmlFile(file: InsertImprovedHtmlFile, opts?: { staleAfterMs?: number }): Promise<ImprovedHtmlFile | null>;
  getImprovedHtmlFile(id: string): Promise<ImprovedHtmlFile | undefined>;
  getAllImprovedHtmlFiles(status?: string, originalFileId?: string): Promise<Omit<ImprovedHtmlFile, "content">[]>;
  getImprovedHtmlFileStatus(id: string): Promise<Pick<ImprovedHtmlFile, "id" | "status" | "title" | "contentType" | "createdAt" | "improvementNotes"> | undefined>;
  getImprovedFilesByOriginalId(originalFileId: string): Promise<ImprovedHtmlFile[]>;
  updateImprovedHtmlFileStatus(id: string, status: string, appliedBy?: string, notes?: string): Promise<ImprovedHtmlFile | null>;
  /** Review #366: hibára zárás, kivéve ha a tulajdonos már leállította (a leállítás megjegyzése atomikusan megmarad). Visszaad: írt-e. */
  failImprovedHtmlFileUnlessStopped(id: string, notes: string, stoppedMessage: string): Promise<boolean>;
  updateImprovedHtmlFileContent(id: string, content: string): Promise<void>;
  updateImprovedHtmlFileContentAndStatus(id: string, content: string, status: string): Promise<void>;
  deleteImprovedHtmlFile(id: string): Promise<boolean>;
  
  // Apply improved file to original (TRANSACTION)
  applyImprovedFileToOriginal(improvedFileId: string, userId: string, createBackup: boolean, notes?: string): Promise<{ success: boolean; originalFile: HtmlFile; backupId?: string }>;
  /** docs/specs/2026-12-07-html-szovegcsere-eszkoz.md — text-literal-only fixes of a legacy HTML material (no lesson row). */
  applyHtmlTextFix(fileId: string, userId: string, input: { fixes: Array<{ find: string; replace: string; label?: string }>; expectedContentSha256: string; notes?: string }): Promise<{ success: true; originalFile: HtmlFile; backupId: string; content: string }>;
  
  // Material improvement backup operations
  createMaterialImprovementBackup(backup: InsertMaterialImprovementBackup): Promise<MaterialImprovementBackup>;
  getMaterialImprovementBackup(id: string): Promise<MaterialImprovementBackup | undefined>;
  getAllMaterialImprovementBackups(originalFileId?: string): Promise<MaterialImprovementBackup[]>;
  deleteMaterialImprovementBackup(id: string): Promise<boolean>;
  restoreFromMaterialImprovementBackup(backupId: string, userId: string): Promise<{ success: boolean; restoredFile: HtmlFile }>;
  
  // Cleanup old applied improved files (older than 7 days)
  cleanupOldAppliedImprovedFiles(): Promise<number>;
}

export class DatabaseStorage implements IStorage {
  // User operations - Required for Auth
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByGoogleId(googleId: string): Promise<User | null> {
    const [user] = await db.select().from(users).where(eq(users.googleId, googleId));
    return user || null;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    // Strategy:
    // 1. If googleId provided, try to find by googleId
    // 2. If valid email provided, try to find by email
    // 3. Update existing or insert new

    let existingUser: User | undefined;

    if (userData.googleId) {
      [existingUser] = await db.select().from(users).where(eq(users.googleId, userData.googleId));
    }

    if (!existingUser && userData.email) {
      [existingUser] = await db.select().from(users).where(eq(users.email, userData.email));
    }

    if (existingUser) {
      // User exists, update it
      const updateData: Partial<typeof users.$inferInsert> = {
        firstName: userData.firstName,
        lastName: userData.lastName,
        profileImageUrl: userData.profileImageUrl,
        updatedAt: new Date(),
      };

      // If linking Google Account to existing email account
      if (userData.googleId && !existingUser.googleId) {
        updateData.googleId = userData.googleId;
      }

      // Only update isAdmin if it's explicitly set in userData
      if (userData.isAdmin !== undefined) {
        updateData.isAdmin = userData.isAdmin;
      }

      const [updatedUser] = await db
        .update(users)
        .set(updateData)
        .where(eq(users.id, existingUser.id))
        .returning();
      return updatedUser;
    }

    // If no existing user, insert new one
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.id, // Fallback, though logic above handles most cases
        set: {
          firstName: userData.firstName,
          lastName: userData.lastName,
          profileImageUrl: userData.profileImageUrl,
          updatedAt: new Date(),
        }
      })
      .returning();
    return user;
  }

  async updateLastSeenAt(userId: string): Promise<void> {
    await db
      .update(users)
      .set({ lastSeenAt: new Date() })
      .where(eq(users.id, userId));
  }

  async getUserByEmail(email: string): Promise<User | null> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email));
    return user || null;
  }

  async createUser(email: string, hashedPassword: string, firstName?: string, lastName?: string): Promise<User> {
    const [user] = await db
      .insert(users)
      .values({
        email,
        password: hashedPassword,
        firstName,
        lastName,
      })
      .returning();
    return user;
  }

  async updatePassword(userId: string, hashedPassword: string): Promise<void> {
    await db
      .update(users)
      .set({
        password: hashedPassword,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }

  // Admin user management operations
  async getAllUsers(): Promise<User[]> {
    return await db
      .select()
      .from(users)
      .orderBy(desc(users.createdAt));
  }

  async deleteUser(userId: string): Promise<boolean> {
    // IMPORTANT: Delete or nullify all related records first to avoid foreign key constraint violations
    // The following tables have foreign key references to users:
    // - ai_generation_requests (user_id)
    // - email_subscriptions (user_id)
    // - html_files (user_id) - nullify, don't delete the files
    // - material_views (user_id) - nullify, keep the view record
    // - extra_email_addresses (added_by) - nullify
    // - material_comments (user_id, approved_by) - nullify
    // - material_likes (user_id) - nullify
    // - material_ratings (user_id) - nullify
    // - push_subscriptions (user_id)
    // - scheduled_jobs (created_by) - nullify

    // AUDIT 2026-09-01: (1) egy tranzakcióban — részleges törlés után a user rekord
    // megmaradt, de a feliratkozásai/fájl-hivatkozásai már elvesztek; (2) az
    // improved_html_files.created_by/applied_by és material_improvement_backups.created_by
    // FK-k ON DELETE nélkül jöttek létre (0001), ezeket is nullázni kell, különben 23503.
    return await db.transaction(async (tx) => {
      // Delete owned records (completely remove)
      await tx.delete(aiGenerationRequests).where(eq(aiGenerationRequests.userId, userId));
      await tx.delete(emailSubscriptions).where(eq(emailSubscriptions.userId, userId));
      await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));

      // Nullify references in related tables (keep records but remove user link)
      await tx.update(htmlFiles).set({ userId: null }).where(eq(htmlFiles.userId, userId));
      await tx.update(materialViews).set({ userId: null }).where(eq(materialViews.userId, userId));
      await tx.update(extraEmailAddresses).set({ addedBy: null }).where(eq(extraEmailAddresses.addedBy, userId));
      await tx.update(materialComments).set({ userId: null }).where(eq(materialComments.userId, userId));
      await tx.update(materialComments).set({ approvedBy: null }).where(eq(materialComments.approvedBy, userId));
      await tx.update(materialLikes).set({ userId: null }).where(eq(materialLikes.userId, userId));
      await tx.update(materialRatings).set({ userId: null }).where(eq(materialRatings.userId, userId));
      await tx.update(scheduledJobs).set({ createdBy: null }).where(eq(scheduledJobs.createdBy, userId));
      await tx.update(improvedHtmlFiles).set({ createdBy: null }).where(eq(improvedHtmlFiles.createdBy, userId));
      await tx.update(improvedHtmlFiles).set({ appliedBy: null }).where(eq(improvedHtmlFiles.appliedBy, userId));
      await tx.update(materialImprovementBackups).set({ createdBy: null }).where(eq(materialImprovementBackups.createdBy, userId));

      // Now we can safely delete the user
      const result = await tx
        .delete(users)
        .where(eq(users.id, userId))
        .returning();
      return result.length > 0;
    });
  }

  async toggleUserBan(userId: string, banned: boolean): Promise<boolean> {
    const result = await db
      .update(users)
      .set({
        isBanned: banned,
        updatedAt: new Date()
      })
      .where(eq(users.id, userId))
      .returning();
    return result.length > 0;
  }

  async toggleUserAdmin(userId: string, isAdmin: boolean): Promise<boolean> {
    const result = await db
      .update(users)
      .set({
        isAdmin: isAdmin,
        updatedAt: new Date()
      })
      .where(eq(users.id, userId))
      .returning();
    return result.length > 0;
  }

  // HTML file operations
  async getAllHtmlFiles(options?: { includeUnpublished?: boolean }): Promise<HtmlFile[]> {
    // Order by displayOrder (if set), then createdAt DESC
    // displayOrder=0 means no manual order (use createdAt)
    // OPTIMIZATION: Do NOT fetch the full 'content' (which can be 100MB+) for the list view
    // Return empty string for content to satisfy type interface
    const rows = await db
      .select({
        id: htmlFiles.id,
        userId: htmlFiles.userId,
        title: htmlFiles.title,
        content: sql<string>`''`.as('content'), // Empty content for list view optimization
        description: htmlFiles.description,
        classroom: htmlFiles.classroom,
        tracks: htmlFiles.tracks, // #1986: csoporttagság a főoldali „Gimi felv.” szűrőhöz
        contentType: htmlFiles.contentType,
        displayOrder: htmlFiles.displayOrder,
        createdAt: htmlFiles.createdAt,
        // ADMIN-TARGY-FELULIRAS: the stored subject override (withCurriculum applies it); who set it stays server-side.
        subjectOverride: htmlFiles.subjectOverride,
      })
      .from(htmlFiles)
      .where(options?.includeUnpublished ? undefined : publicMaterial)
      .orderBy(
        sql`CASE WHEN ${htmlFiles.displayOrder} = 0 THEN NULL ELSE ${htmlFiles.displayOrder} END ASC`,
        desc(htmlFiles.createdAt)
      ) as unknown as HtmlFile[];
    // Spec 2026-11-03-fooldal-boritokartyak: a főoldali kártya ugyanazt a kezdőképet mutatja, mint a lecke-lejátszó (review #381:
    // `shownPictureId`, fájlonként a legutóbb publikált lecke). A lecke nélküli anyag (HTML/PDF) null — a kliens a sáv hős-képét
    // mutatja; a borító hibája nem buktatja a listát. Csak a kép kiválasztásához szükséges mezőket olvassuk, nem a teljes leckét.
    let covers = new Map<string, string | null>();
    // Spec 2026-11-03-egyseges-kartya-leiras: a publikálás közös helyőrzője (vagy üres leírás) helyett a lecke bevezetője —
    // csak az első fejezet első magyarázó blokkjának szövege jön le, nem a teljes lecke.
    const teasers = new Map<string, string | null>();
    try {
      const published = await db.select({
        id: lessons.id, htmlFileId: lessons.htmlFileId,
        lesson: sql<{ subject?: unknown; title?: unknown; classroom?: unknown; art?: unknown }>`jsonb_build_object('subject', ${lessons.json}->'subject', 'title', ${lessons.json}->'title', 'classroom', ${lessons.json}->'classroom', 'art', ${lessons.json}->'art')`,
        // Review #383: ugyanaz a választás, mint a `lessonTeaser`-ben — az első szöveges `explain` blokk, ennek hiányában az első
        // szöveges blokk, a blokksorrend szerint.
        teaserText: sql<string | null>`(select b->>'text' from jsonb_array_elements(case when jsonb_typeof(${lessons.json}->'sections'->0->'blocks') = 'array' then ${lessons.json}->'sections'->0->'blocks' else '[]'::jsonb end) with ordinality as e(b, i) where jsonb_typeof(b->'text') = 'string' order by (b->>'kind' = 'explain') desc, i limit 1)`,
      }).from(lessons).where(sql`${lessons.publishedAt} IS NOT NULL`).orderBy(desc(lessons.publishedAt));
      covers = coversByFile(published);
      for (const p of published) if (p.htmlFileId && !teasers.has(p.htmlFileId)) teasers.set(p.htmlFileId, teaserFromText(p.teaserText));
    } catch (error) {
      logger.warn("[storage] A főoldali borítók nem olvashatók, a lista borító nélkül megy:", error);
    }
    return rows.map((row) => {
      const teaser = teasers.get(row.id);
      const cover = covers.get(row.id) ?? (covers.has(row.id) ? null : materialCoverId(row.id));
      // Spec 2026-11-03-fooldal-sebesseg: kész bélyegkép-URL (a build statikus, immutable fájlja; csak a DB-ben lévő kép megy a végpontra).
      const coverThumb = thumbUrlFor(cover ?? `hero-${designThemeForClassroom(row.classroom ?? 1)}`);
      return { ...row, ...(isPlaceholderDescription(row.description) && teaser ? { description: teaser } : {}), cover, coverThumb };
    }) as HtmlFile[];
  }

  async getHtmlFile(id: string): Promise<HtmlFile | undefined> {
    const [file] = await db
      .select()
      .from(htmlFiles)
      .where(eq(htmlFiles.id, id));
    return file;
  }

  async createHtmlFile(insertFile: InsertHtmlFile, userId: string, classroom: number): Promise<HtmlFile> {
    try {
      logger.info('[STORAGE] createHtmlFile called with:', {
        titleLength: insertFile.title?.length || 0,
        contentLength: insertFile.content?.length || 0,
        classroom,
        userId
      });

      const [file] = await db
        .insert(htmlFiles)
        .values({ ...insertFile, userId, classroom })
        .returning();

      logger.info('[STORAGE] File created successfully:', file.id);
      return file;
    } catch (error) {
      logger.error('[STORAGE] Error creating file:', error);
      throw error;
    }
  }

  async updateHtmlFile(id: string, userId: string, updates: { title?: string; description?: string; classroom?: number; displayOrder?: number }): Promise<HtmlFile | null> {
    // NO AUTH - Public platform, no ownership or admin checks required
    // Get the file first to verify it exists
    const file = await this.getHtmlFile(id);
    if (!file) {
      return null;
    }

    const [updatedFile] = await db
      .update(htmlFiles)
      .set(updates)
      .where(eq(htmlFiles.id, id))
      .returning();

    return updatedFile || null;
  }

  async deleteHtmlFile(id: string, _userId: string): Promise<boolean> {
    // NO AUTH - Public platform, no ownership or admin checks required
    // Get the file first to verify it exists
    const file = await this.getHtmlFile(id);
    if (!file) {
      return false;
    }

    // CRITICAL: Use transaction to ensure all related records are deleted atomically
    // If any delete fails, the entire operation rolls back (no partial state)
    return await db.transaction(async (tx) => {
      // Delete in order of dependencies
      // The following tables have foreign key references to html_files:
      await tx.delete(emailLogs).where(eq(emailLogs.htmlFileId, id));
      await tx.delete(materialStats).where(eq(materialStats.materialId, id));
      await tx.delete(materialTags).where(eq(materialTags.materialId, id));
      await tx.delete(materialLikes).where(eq(materialLikes.materialId, id));
      await tx.delete(materialRatings).where(eq(materialRatings.materialId, id));
      await tx.delete(materialComments).where(eq(materialComments.materialId, id));
      await tx.delete(materialViews).where(eq(materialViews.materialId, id));

      // Now we can safely delete the html_file
      // (improved_html_files and material_improvement_backups use ON DELETE CASCADE)
      const result = await tx
        .delete(htmlFiles)
        .where(eq(htmlFiles.id, id))
        .returning();
      return result.length > 0;
    });
  }

  async getNewFilesCount(userId: string): Promise<number> {
    const user = await this.getUser(userId);
    if (!user || !user.lastSeenAt) {
      // If user never checked, all files are new
      const allFiles = await this.getAllHtmlFiles();
      return allFiles.length;
    }

    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(htmlFiles)
      .where(and(publicMaterial, gt(htmlFiles.createdAt, user.lastSeenAt)));

    return Number(result[0]?.count || 0);
  }

  async getNewFiles(userId: string): Promise<HtmlFile[]> {
    const user = await this.getUser(userId);
    if (!user || !user.lastSeenAt) {
      // If user never checked, all files are new
      return await this.getAllHtmlFiles();
    }

    return await db
      .select()
      .from(htmlFiles)
      .where(and(publicMaterial, gt(htmlFiles.createdAt, user.lastSeenAt)))
      .orderBy(desc(htmlFiles.createdAt));
  }

  // Email subscription operations
  async getEmailSubscription(userId: string): Promise<EmailSubscription | undefined> {
    const [subscription] = await db
      .select()
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.userId, userId));
    return subscription as EmailSubscription | undefined;
  }

  async upsertEmailSubscription(subscriptionData: InsertEmailSubscription): Promise<EmailSubscription> {
    const [subscription] = await db
      .insert(emailSubscriptions)
      .values({
        ...subscriptionData,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        // AUDIT 2026-09-01: az email_subscriptions táblán csak az email oszlop unique
        // (0000 migráció); a user_id target 42P10-zel bukott volna minden híváskor.
        target: emailSubscriptions.email,
        set: {
          isSubscribed: subscriptionData.isSubscribed,
          email: subscriptionData.email,
          classrooms: subscriptionData.classrooms,
          updatedAt: new Date(),
        },
      })
      .returning();

    return subscription;
  }

  async getActiveEmailSubscriptions(): Promise<Array<EmailSubscription & { user?: User }>> {
    const results = await db
      .select({
        id: emailSubscriptions.id,
        userId: emailSubscriptions.userId,
        email: emailSubscriptions.email,
        classrooms: emailSubscriptions.classrooms,
        isSubscribed: emailSubscriptions.isSubscribed,
        createdAt: emailSubscriptions.createdAt,
        updatedAt: emailSubscriptions.updatedAt,
        user: users,
      })
      .from(emailSubscriptions)
      .leftJoin(users, eq(emailSubscriptions.userId, users.id))
      .where(eq(emailSubscriptions.isSubscribed, true));

    return results.map(row => ({
      id: row.id,
      userId: row.userId,
      email: row.email,
      classrooms: row.classrooms,
      isSubscribed: row.isSubscribed,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      user: row.user || undefined,
    } as EmailSubscription & { user?: User }));
  }

  // Get all registered users with email addresses for notifications
  async getRegisteredUsersForNotifications(): Promise<User[]> {
    const registeredUsers = await db
      .select()
      .from(users)
      .where(sql`${users.email} IS NOT NULL AND ${users.email} != ''`);

    // Szűrjük ki a teszt és example.com címeket
    return registeredUsers.filter(user =>
      user.email &&
      !user.email.includes('@example.com') &&
      !user.email.includes('@empty.com') &&
      !user.email.includes('@test.com') &&
      !user.email.includes('@toggle.com')
    );
  }

  // Extra email address operations
  async addExtraEmail(email: string, classrooms: number[], addedBy: string | null): Promise<ExtraEmail> {
    // Check if email already exists
    const existingEmail = await db
      .select()
      .from(extraEmailAddresses)
      .where(eq(extraEmailAddresses.email, email))
      .limit(1);

    if (existingEmail.length > 0) {
      throw new Error('duplicate key value violates unique constraint');
    }

    const [extraEmail] = await db
      .insert(extraEmailAddresses)
      .values({
        email,
        classrooms,
        addedBy: addedBy || undefined,
        isActive: true,
      })
      .returning();

    return extraEmail;
  }

  async updateExtraEmailClassrooms(id: string, classrooms: number[]): Promise<ExtraEmail | null> {
    const [updated] = await db
      .update(extraEmailAddresses)
      .set({
        classrooms,
        updatedAt: new Date()
      })
      .where(eq(extraEmailAddresses.id, id))
      .returning();

    return updated || null;
  }

  async updateExtraEmailStudentName(id: string, studentName: string | null): Promise<ExtraEmail | null> {
    const [updated] = await db
      .update(extraEmailAddresses)
      .set({ studentName, updatedAt: new Date() })
      .where(eq(extraEmailAddresses.id, id))
      .returning();
    return updated || null;
  }

  async confirmExtraEmail(email: string, classrooms: number[]): Promise<void> {
    await db.insert(extraEmailAddresses).values({ email, classrooms, isActive: true }).onConflictDoUpdate({
      target: extraEmailAddresses.email, set: { isActive: true, classrooms, updatedAt: new Date() }, setWhere: eq(extraEmailAddresses.isActive, false),
    });
  }

  async getActiveExtraEmails(): Promise<ExtraEmail[]> {
    return await db
      .select()
      .from(extraEmailAddresses)
      .where(eq(extraEmailAddresses.isActive, true));
  }

  /**
   * Tömeges osztály-léptetés (új tanév gomb).
   * MINDKÉT címzett-tábla (`extra_email_addresses` + `email_subscriptions`)
   * `classrooms` PG int-array-ét egyel feljebb lépteti — pl. `{2, 5}` → `{3, 6}`.
   *  - A 12-es osztály változatlan marad (LEAST cap), nem "esnek le" a végzősök.
   *  - A 0-s osztály (Programozási alapismeretek — speciális kategória, nem
   *    évfolyam) szintén változatlan marad, NEM törlődik és NEM léptetődik.
   *  - A duplikációkat DISTINCT megszünteti (pl. {11,12} → {12}).
   *
   * Visszaadja az összesen frissített rekordok számát (extra + subscription).
   */
  async bulkPromoteExtraEmailClassrooms(): Promise<number> {
    const promoteExpr = sql`ARRAY(
            SELECT DISTINCT CASE WHEN c = 0 THEN 0 ELSE LEAST(c + 1, 12) END
            FROM unnest(classrooms) AS c
            WHERE c >= 0 AND c <= 12
            ORDER BY 1
          )`;
    const extraResult = await db.execute(sql`
      UPDATE extra_email_addresses
      SET classrooms = ${promoteExpr},
          updated_at = NOW()
      WHERE is_active = true
    `);
    const subsResult = await db.execute(sql`
      UPDATE email_subscriptions
      SET classrooms = ${promoteExpr},
          updated_at = NOW()
      WHERE is_subscribed = true
    `);
    // Drizzle's execute() returns NeonHttpQueryResult / pg result; rowCount lehet null.
    const extraCount = (extraResult as { rowCount?: number | null }).rowCount ?? 0;
    const subsCount = (subsResult as { rowCount?: number | null }).rowCount ?? 0;
    return extraCount + subsCount;
  }

  async deleteExtraEmail(id: string): Promise<boolean> {
    const result = await db
      .delete(extraEmailAddresses)
      .where(eq(extraEmailAddresses.id, id))
      .returning();
    return result.length > 0;
  }

  // Email log operations
  async createEmailLog(log: InsertEmailLog): Promise<EmailLog> {
    const [emailLog] = await db
      .insert(emailLogs)
      .values(log)
      .returning();
    return emailLog;
  }

  async getEmailLogsByFileId(fileId: string): Promise<EmailLog[]> {
    return await db
      .select()
      .from(emailLogs)
      .where(eq(emailLogs.htmlFileId, fileId))
      .orderBy(desc(emailLogs.createdAt));
  }

  async getRecentEmailLogs(limit: number = 100): Promise<EmailLog[]> {
    return await db
      .select()
      .from(emailLogs)
      .orderBy(desc(emailLogs.createdAt))
      .limit(limit);
  }

  // AI generation request operations
  async createAiGenerationRequest(request: InsertAiGenerationRequest): Promise<AiGenerationRequest> {
    const [aiRequest] = await db
      .insert(aiGenerationRequests)
      .values(request)
      .returning();
    return aiRequest;
  }

  async updateAiGenerationRequest(id: string, updates: Partial<InsertAiGenerationRequest>): Promise<AiGenerationRequest | null> {
    const [updated] = await db
      .update(aiGenerationRequests)
      .set(updates)
      .where(eq(aiGenerationRequests.id, id))
      .returning();
    return updated || null;
  }

  async getAiGenerationRequestsByUser(userId: string): Promise<AiGenerationRequest[]> {
    return await db
      .select()
      .from(aiGenerationRequests)
      .where(eq(aiGenerationRequests.userId, userId))
      .orderBy(desc(aiGenerationRequests.createdAt));
  }

  async getRecentAiGenerationRequests(limit: number = 50): Promise<AiGenerationRequest[]> {
    return await db
      .select()
      .from(aiGenerationRequests)
      .orderBy(desc(aiGenerationRequests.createdAt))
      .limit(limit);
  }

  // Backup operations
  async createBackup(name: string, createdBy: string): Promise<Backup> {
    // AUDIT 2026-09-01: a listanézet-lekérdezés (getAllHtmlFiles, content: '' optimalizáció)
    // üres tartalmat ad — a backupnak a TELJES sorok kellenek, különben a visszaállítás
    // minden tananyagot üres tartalommal ír felül.
    const allFiles = await db.select().from(htmlFiles).orderBy(htmlFiles.displayOrder, desc(htmlFiles.createdAt));

    // Create backup with all files data
    const [backup] = await db
      .insert(backups)
      .values({
        name,
        data: allFiles,
        createdBy,
      })
      .returning();

    // Automatically delete old backups (keep only last 3)
    await this.deleteOldBackups(3);

    return backup;
  }

  async getAllBackups(): Promise<Backup[]> {
    return await db
      .select()
      .from(backups)
      .orderBy(desc(backups.createdAt))
      .limit(3); // Only return the 3 most recent backups
  }

  async getBackup(id: string): Promise<Backup | undefined> {
    const [backup] = await db
      .select()
      .from(backups)
      .where(eq(backups.id, id));
    return backup;
  }

  async deleteBackup(id: string): Promise<boolean> {
    const result = await db
      .delete(backups)
      .where(eq(backups.id, id))
      .returning();
    return result.length > 0;
  }

  async deleteOldBackups(keepCount: number): Promise<number> {
    // Get all backups ordered by creation date
    const allBackups = await db
      .select({ id: backups.id })
      .from(backups)
      .orderBy(desc(backups.createdAt));

    // If we have more than keepCount, delete the old ones
    if (allBackups.length > keepCount) {
      const backupsToDelete = allBackups.slice(keepCount);
      const idsToDelete = backupsToDelete.map(b => b.id);

      // Bulk delete instead of loop
      if (idsToDelete.length > 0) {
        await db.delete(backups).where(inArray(backups.id, idsToDelete));
      }

      return idsToDelete.length;
    }

    return 0;
  }

  async restoreBackup(id: string): Promise<boolean> {
    const backup = await this.getBackup(id);
    if (!backup) {
      return false;
    }

    await this.restoreMaterials(backup.data as HtmlFile[]);
    return true;
  }

  /** Teljes sorok a letölthető másolathoz — a `getAllHtmlFiles` listanézete szándékosan üres `content`-et ad. */
  async getAllHtmlFilesWithContent(): Promise<HtmlFile[]> {
    return await db.select().from(htmlFiles).orderBy(htmlFiles.displayOrder, desc(htmlFiles.createdAt));
  }

  /**
   * Anyagok visszaállítása TÖRLÉS NÉLKÜL (docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap.md, 4.7): a meglévőt frissíti, a hiányzót
   * pótolja. Korábban a teljes `html_files` törlődött, és a `lessons.html_file_id` ON DELETE CASCADE miatt vele minden lecke, kupon,
   * kisfilm és tanulói eredmény is — ezeket az anyag-mentés nem tartalmazza, tehát véglegesen elvesztek volna.
   */
  async restoreMaterials(files: readonly HtmlFile[]): Promise<number> {
    // AUDIT 2026-09-01: kapu — egy régi, listanézetből készült mentés üres tartalmú; abból visszaállítani adatvesztés.
    assertBackupFilesHaveContent(files);
    let restored = 0;
    await db.transaction(async (tx) => {
      const familyIds = new Set((await tx.select({ id: families.id }).from(families)).map((f) => f.id));
      // Törölt felhasználóra mutató anyag gazdátlanul áll vissza (különben idegenkulcs-hiba buktatná a teljes visszaállítást).
      const owners = new Set((await tx.select({ id: users.id }).from(users)).map((u) => u.id));
      for (const file of files) {
        // F8: a megszűnt család anyaga nem áll vissza — gazdátlanul nyilvánossá válna. A meglévő sor családja nem változik.
        if (file.familyId && !familyIds.has(file.familyId)) continue;
        restored++;
        const values = {
          userId: file.userId && owners.has(file.userId) ? file.userId : null,
          title: file.title,
          content: file.content,
          description: file.description,
          classroom: file.classroom,
          // AUDIT 2026-09-01: contentType/displayOrder nélkül a PDF-anyag html-ként állt vissza, a kézi sorrend elveszett.
          contentType: file.contentType ?? 'html',
          displayOrder: file.displayOrder ?? 0,
          // #1986 (review #582): a csoporttagság is visszaáll (régi mentésben nincs → üres).
          tracks: Array.isArray(file.tracks) ? file.tracks : [],
          // Előfizetés F1: a jelölés nélküli (régi) mentés nem oldhat fel fizetős anyagot — a mező ilyenkor kimarad.
          ...(file.accessLevel === 'free' || file.accessLevel === 'paid' ? { accessLevel: file.accessLevel } : {}),
          // A mentés JSON-ból jön: a dátum szövegként érkezik (drizzle Date-et vár).
          createdAt: file.createdAt ? new Date(file.createdAt) : new Date(),
        };
        const { accessLevel, ...rest } = values;
        await tx.insert(htmlFiles).values({ id: file.id, ...values, ...(file.familyId ? { familyId: file.familyId, accessLevel: 'free' as const } : {}) })
          .onConflictDoUpdate({ target: htmlFiles.id, set: { ...rest, ...(accessLevel ? { accessLevel: sql`CASE WHEN ${htmlFiles.familyId} IS NULL THEN ${accessLevel} ELSE 'free' END` } : {}) } });
      }
    });
    return restored;
  }

  // Material view tracking operations
  async createMaterialView(view: InsertMaterialView): Promise<MaterialView> {
    const [materialView] = await db
      .insert(materialViews)
      .values(view)
      .returning();
    return materialView;
  }

  async getMaterialViewsByFile(materialId: string): Promise<MaterialView[]> {
    return await db
      .select()
      .from(materialViews)
      .where(eq(materialViews.materialId, materialId))
      .orderBy(desc(materialViews.viewedAt));
  }

  async getRecentMaterialViews(limit: number = 50): Promise<Array<MaterialView & { user?: User; material?: HtmlFile }>> {
    // Use JOIN to avoid N+1 queries - single database query instead of 1 + (limit * 2)
    const results = await db
      .select()
      .from(materialViews)
      .leftJoin(users, eq(materialViews.userId, users.id))
      .leftJoin(htmlFiles, eq(materialViews.materialId, htmlFiles.id))
      .orderBy(desc(materialViews.viewedAt))
      .limit(limit);

    // Transform results to match expected return type
    return results.map(row => ({
      id: row.material_views.id,
      userId: row.material_views.userId,
      materialId: row.material_views.materialId,
      viewedAt: row.material_views.viewedAt,
      userAgent: row.material_views.userAgent,
      user: row.users || undefined,
      material: row.html_files || undefined,
    }));
  }

  // AUDIT 2026-09-01: a napi összesítő eddig a globális "utolsó 1000" nézetet szűrte
  // kliens-oldalon — 1000 napi megtekintés fölött a nap eleje kimaradt. Dátumszűrt lekérdezés.
  async getMaterialViewsBetween(from: Date, to: Date): Promise<Array<MaterialView & { user?: User; material?: HtmlFile }>> {
    const results = await db
      .select()
      .from(materialViews)
      .leftJoin(users, eq(materialViews.userId, users.id))
      .leftJoin(htmlFiles, eq(materialViews.materialId, htmlFiles.id))
      .where(and(gte(materialViews.viewedAt, from), lt(materialViews.viewedAt, to)))
      .orderBy(desc(materialViews.viewedAt));

    return results.map(row => ({
      id: row.material_views.id,
      userId: row.material_views.userId,
      materialId: row.material_views.materialId,
      viewedAt: row.material_views.viewedAt,
      userAgent: row.material_views.userAgent,
      user: row.users || undefined,
      material: row.html_files || undefined,
    }));
  }

  async getMaterialViewsCount(materialId: string): Promise<number> {
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(materialViews)
      .where(eq(materialViews.materialId, materialId));

    return Number(result[0]?.count || 0);
  }

  // Push subscription operations
  async createPushSubscription(subscription: InsertPushSubscription): Promise<PushSubscription> {
    // Check if subscription already exists (by endpoint)
    const [existing] = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, subscription.endpoint));

    if (existing) {
      // Update existing subscription
      const [updated] = await db
        .update(pushSubscriptions)
        .set({
          userId: subscription.userId,
          email: subscription.email,
          keys: subscription.keys,
          updatedAt: new Date(),
        })
        .where(eq(pushSubscriptions.endpoint, subscription.endpoint))
        .returning();

      return updated;
    }

    // Create new subscription
    const [newSubscription] = await db
      .insert(pushSubscriptions)
      .values(subscription)
      .returning();

    return newSubscription;
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    const result = await db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .returning();
    return result.length > 0;
  }

  async getPushSubscription(endpoint: string): Promise<PushSubscription | undefined> {
    const [subscription] = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));

    return subscription;
  }

  async getAllPushSubscriptions(): Promise<PushSubscription[]> {
    return await db.select().from(pushSubscriptions);
  }

  async getUserPushSubscriptions(userId: string): Promise<PushSubscription[]> {
    return await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
  }

  // Statistics operations
  async getOverallStats(): Promise<{
    totalMaterials: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
  }> {
    const [materialsCount] = await db.select({ count: sql<number>`count(*)` }).from(htmlFiles);
    const [viewsCount] = await db.select({ count: sql<number>`count(*)` }).from(materialViews);
    const [likesCount] = await db.select({ count: sql<number>`count(*)` }).from(materialLikes);
    const [commentsCount] = await db.select({ count: sql<number>`count(*)` }).from(materialComments);

    return {
      totalMaterials: Number(materialsCount?.count || 0),
      totalViews: Number(viewsCount?.count || 0),
      totalLikes: Number(likesCount?.count || 0),
      totalComments: Number(commentsCount?.count || 0),
    };
  }

  async getMaterialStatsById(materialId: string): Promise<MaterialStat | null> {
    const [stats] = await db
      .select()
      .from(materialStats)
      .where(eq(materialStats.materialId, materialId));
    return stats || null;
  }

  async getTopMaterials(limit: number): Promise<Array<{
    id: string;
    title: string;
    classroom: number;
    totalViews: number | null;
    totalLikes: number | null;
  }>> {
    return await db
      .select({
        id: htmlFiles.id,
        title: htmlFiles.title,
        classroom: htmlFiles.classroom,
        totalViews: materialStats.totalViews,
        totalLikes: materialStats.totalLikes,
      })
      .from(htmlFiles)
      .leftJoin(materialStats, eq(htmlFiles.id, materialStats.materialId))
      // AUDIT 2026-09-01: LEFT JOIN + DESC → NULLS FIRST: a soha meg nem tekintett anyagok
      // kerültek a "legnépszerűbb" lista élére. COALESCE(...,0) DESC a helyes.
      .orderBy(sql`COALESCE(${materialStats.totalViews}, 0) DESC`)
      .limit(limit);
  }

  async getClassroomDistribution(): Promise<Array<{
    classroom: number;
    count: number;
  }>> {
    return await db
      .select({
        classroom: htmlFiles.classroom,
        count: sql<number>`count(*)`,
      })
      .from(htmlFiles)
      .groupBy(htmlFiles.classroom)
      .orderBy(htmlFiles.classroom);
  }

  async getEmailDeliveryStats(): Promise<{ sent: number; failed: number }> {
    const [sentCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(emailLogs)
      .where(eq(emailLogs.status, 'sent'));

    const [failedCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(emailLogs)
      .where(eq(emailLogs.status, 'failed'));

    return {
      sent: Number(sentCount?.count || 0),
      failed: Number(failedCount?.count || 0),
    };
  }

  async updateMaterialStats(materialId: string): Promise<void> {
    const [viewsResult] = await db.select({ count: sql<number>`count(*)` }).from(materialViews).where(eq(materialViews.materialId, materialId));
    const [uniqueViewersResult] = await db.select({ count: sql<number>`count(DISTINCT user_id)` }).from(materialViews).where(eq(materialViews.materialId, materialId));
    const [likesResult] = await db.select({ count: sql<number>`count(*)` }).from(materialLikes).where(eq(materialLikes.materialId, materialId));
    const [lastViewResult] = await db.select({ viewedAt: materialViews.viewedAt }).from(materialViews).where(eq(materialViews.materialId, materialId)).orderBy(desc(materialViews.viewedAt)).limit(1);

    await db.insert(materialStats).values({
      materialId,
      totalViews: Number(viewsResult?.count || 0),
      uniqueViewers: Number(uniqueViewersResult?.count || 0),
      totalLikes: Number(likesResult?.count || 0),
      lastViewedAt: lastViewResult?.viewedAt || null,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: materialStats.materialId,
      set: {
        totalViews: Number(viewsResult?.count || 0),
        uniqueViewers: Number(uniqueViewersResult?.count || 0),
        totalLikes: Number(likesResult?.count || 0),
        lastViewedAt: lastViewResult?.viewedAt || null,
        updatedAt: new Date(),
      },
    });
  }

  // Tag operations
  async getAllTags(): Promise<Tag[]> {
    return await db.select().from(tags).orderBy(tags.name);
  }

  async getTag(id: string): Promise<Tag | undefined> {
    const [tag] = await db.select().from(tags).where(eq(tags.id, id));
    return tag;
  }

  async createTag(name: string, description?: string, color?: string): Promise<Tag> {
    const [tag] = await db.insert(tags).values({ name, description, color }).returning();
    return tag;
  }

  async updateTag(id: string, updates: { name?: string; description?: string; color?: string }): Promise<Tag | null> {
    const [tag] = await db.update(tags).set(updates).where(eq(tags.id, id)).returning();
    return tag || null;
  }

  async deleteTag(id: string): Promise<boolean> {
    // IMPORTANT: Delete related material_tags first to avoid foreign key constraint violations
    await db.delete(materialTags).where(eq(materialTags.tagId, id));

    // Now we can safely delete the tag
    const result = await db.delete(tags).where(eq(tags.id, id)).returning();
    return result.length > 0;
  }

  async getMaterialTags(materialId: string): Promise<Tag[]> {
    const result = await db.select({ id: tags.id, name: tags.name, description: tags.description, color: tags.color, createdAt: tags.createdAt }).from(materialTags).innerJoin(tags, eq(materialTags.tagId, tags.id)).where(eq(materialTags.materialId, materialId));
    return result;
  }

  async addMaterialTag(materialId: string, tagId: string): Promise<MaterialTag> {
    const [materialTag] = await db.insert(materialTags).values({ materialId, tagId }).returning();
    return materialTag;
  }

  async removeMaterialTag(materialId: string, tagId: string): Promise<boolean> {
    const result = await db.delete(materialTags).where(and(eq(materialTags.materialId, materialId), eq(materialTags.tagId, tagId))).returning();
    return result.length > 0;
  }

  // Like operations
  async addMaterialLike(materialId: string, fingerprint: string, userId?: string): Promise<MaterialLike> {
    // AUDIT 2026-09-01: két egyidejű like (dupla katt/retry) a unique indexbe ütközött → 500.
    // Idempotens beszúrás: ütközéskor a meglévő sort adjuk vissza.
    const [like] = await db
      .insert(materialLikes)
      .values({ materialId, fingerprint, userId: userId || null })
      .onConflictDoNothing()
      .returning();
    if (like) return like;
    const [existing] = await db
      .select()
      .from(materialLikes)
      .where(and(eq(materialLikes.materialId, materialId), eq(materialLikes.fingerprint, fingerprint)))
      .limit(1);
    return existing;
  }

  async removeMaterialLike(materialId: string, fingerprint: string): Promise<boolean> {
    const result = await db.delete(materialLikes).where(and(eq(materialLikes.materialId, materialId), eq(materialLikes.fingerprint, fingerprint))).returning();
    return result.length > 0;
  }

  async getMaterialLikes(materialId: string): Promise<number> {
    const [result] = await db.select({ count: sql<number>`count(*)` }).from(materialLikes).where(eq(materialLikes.materialId, materialId));
    return Number(result?.count || 0);
  }

  async hasUserLiked(materialId: string, fingerprint: string): Promise<boolean> {
    const [result] = await db.select().from(materialLikes).where(and(eq(materialLikes.materialId, materialId), eq(materialLikes.fingerprint, fingerprint))).limit(1);
    return !!result;
  }

  async getBatchMaterialLikes(materialIds: string[], fingerprint: string): Promise<Record<string, { liked: boolean; totalLikes: number }>> {
    if (materialIds.length === 0) {
      return {};
    }

    // PERF: a second query used to fetch every like row here and then threw the result
    // away — the counts below already come from an aggregated query.

    // Get total likes count for each material
    const totalLikesResults = await db
      .select({
        materialId: materialLikes.materialId,
        count: sql<number>`count(*)`,
      })
      .from(materialLikes)
      .where(inArray(materialLikes.materialId, materialIds))
      .groupBy(materialLikes.materialId);

    // Get user's likes for these materials
    const userLikes = await db
      .select({
        materialId: materialLikes.materialId,
      })
      .from(materialLikes)
      .where(
        and(
          inArray(materialLikes.materialId, materialIds),
          eq(materialLikes.fingerprint, fingerprint)
        )
      );

    // Build result map
    const result: Record<string, { liked: boolean; totalLikes: number }> = {};
    const totalLikesMap = new Map<string, number>();
    const userLikedSet = new Set<string>();

    // Populate total likes map
    for (const row of totalLikesResults) {
      totalLikesMap.set(row.materialId, Number(row.count));
    }

    // Populate user liked set
    for (const row of userLikes) {
      userLikedSet.add(row.materialId);
    }

    // Build result for each material ID
    for (const materialId of materialIds) {
      result[materialId] = {
        liked: userLikedSet.has(materialId),
        totalLikes: totalLikesMap.get(materialId) || 0,
      };
    }

    return result;
  }

  // Export complete backup snapshot
  async exportBackupSnapshot(): Promise<{
    htmlFiles: HtmlFile[];
    users: User[];
    extraEmails: Array<Omit<ExtraEmail, 'classrooms'> & { classrooms: number[] }>;
    materialViews: MaterialView[];
    emailSubscriptions: Array<Omit<EmailSubscription, 'classrooms'> & { classrooms: number[] }>;
    tags: Tag[];
    systemPrompts: SystemPrompt[];
    emailLogs: EmailLog[];
  }> {
    // Fetch all data from database tables
    // AUDIT 2026-09-01: teljes sorok (content-tel) — ld. createBackup megjegyzését.
    const htmlFilesData = await db.select().from(htmlFiles).orderBy(htmlFiles.displayOrder, desc(htmlFiles.createdAt));
    const usersData = await this.getAllUsers();

    // Fetch extra emails
    const extraEmailsData = await db.select().from(extraEmailAddresses).orderBy(desc(extraEmailAddresses.createdAt));

    // Fetch material views
    const materialViewsData = await db.select().from(materialViews).orderBy(desc(materialViews.viewedAt));

    // Fetch email subscriptions
    const emailSubscriptionsData = await db.select().from(emailSubscriptions);

    // Fetch tags
    const tagsData = await this.getAllTags();

    // Fetch system prompts
    const systemPromptsData = await db.select().from(systemPrompts).orderBy(systemPrompts.name);

    // Fetch email logs
    const emailLogsData = await this.getRecentEmailLogs(10000); // Get all email logs

    return {
      htmlFiles: htmlFilesData,
      users: usersData,
      extraEmails: extraEmailsData,
      materialViews: materialViewsData,
      emailSubscriptions: emailSubscriptionsData,
      tags: tagsData,
      systemPrompts: systemPromptsData,
      emailLogs: emailLogsData,
    };
  }

  // ==================== Improved Files Operations ====================

  /**
   * IMPROVE-JOB-DUP (review #640): a foglalás atomikus — tanácsadó zár a tananyag azonosítójára, a zár alatt újraellenőrzött
   * aktív (`processing`) jobnál nincs beszúrás (`null`). A lejárt `processing` sor (szerver-újraindítás után beragadt job) a
   * zár alatt hibára zárul, és az új job létrejön.
   */
  async createImprovedHtmlFile(file: InsertImprovedHtmlFile, opts: { staleAfterMs?: number } = {}): Promise<ImprovedHtmlFile | null> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${file.originalFileId}, 0))`);
      const active = await tx.select({ id: improvedHtmlFiles.id, createdAt: improvedHtmlFiles.createdAt })
        .from(improvedHtmlFiles)
        .where(and(eq(improvedHtmlFiles.originalFileId, file.originalFileId), sql`${improvedHtmlFiles.status} = 'processing'`))
        .for("update");
      // Review #644: MINDEN találat számít — bármely friss job blokkol, különben az összes lejárt sor lezárul.
      const decision = reserveImprovementJob(active, Date.now(), opts.staleAfterMs);
      if (decision.block) return null;
      if (decision.expire.length) {
        await tx.update(improvedHtmlFiles).set({ status: "error", improvementNotes: "Megszakadt feldolgozás (szerver újraindult vagy időtúllépés)." })
          .where(inArray(improvedHtmlFiles.id, decision.expire));
      }
      const [improved] = await tx.insert(improvedHtmlFiles).values(file).returning();
      return improved;
    });
  }

  async getImprovedHtmlFile(id: string): Promise<ImprovedHtmlFile | undefined> {
    const [improved] = await db
      .select()
      .from(improvedHtmlFiles)
      .where(eq(improvedHtmlFiles.id, id));
    return improved;
  }

  /** Spec 2026-10-19-eroforras-s2a: könnyű állapot (a teljes HTML nélkül) — az 5 mp-es állapot-lekérdezéshez. */
  async getImprovedHtmlFileStatus(id: string) {
    const [row] = await db.select({ id: improvedHtmlFiles.id, status: improvedHtmlFiles.status, title: improvedHtmlFiles.title,
      contentType: improvedHtmlFiles.contentType, createdAt: improvedHtmlFiles.createdAt, improvementNotes: improvedHtmlFiles.improvementNotes })
      .from(improvedHtmlFiles).where(eq(improvedHtmlFiles.id, id));
    return row;
  }

  /** Spec 2026-10-19-eroforras-s2a: a lista a teljes `content` nélkül (a felület az előnézetet külön végpontról tölti), legutóbbi 200. */
  async getAllImprovedHtmlFiles(status?: string, originalFileId?: string): Promise<Omit<ImprovedHtmlFile, "content">[]> {
    const { content: _content, ...listColumns } = getTableColumns(improvedHtmlFiles);
    const conditions = [];
    if (status) {
      conditions.push(eq(improvedHtmlFiles.status, status));
    }
    if (originalFileId) {
      conditions.push(eq(improvedHtmlFiles.originalFileId, originalFileId));
    }
    
    const query = conditions.length > 0
      ? db.select(listColumns).from(improvedHtmlFiles).where(and(...conditions))
      : db.select(listColumns).from(improvedHtmlFiles);

    return await query.orderBy(desc(improvedHtmlFiles.createdAt)).limit(200);
  }

  async getImprovedFilesByOriginalId(originalFileId: string): Promise<ImprovedHtmlFile[]> {
    return await db
      .select()
      .from(improvedHtmlFiles)
      .where(eq(improvedHtmlFiles.originalFileId, originalFileId))
      .orderBy(desc(improvedHtmlFiles.createdAt));
  }

  async failImprovedHtmlFileUnlessStopped(id: string, notes: string, stoppedMessage: string): Promise<boolean> {
    const updated = await db
      .update(improvedHtmlFiles)
      .set({ status: 'error', improvementNotes: notes })
      .where(and(eq(improvedHtmlFiles.id, id), sql`NOT (${improvedHtmlFiles.status} = 'error' AND ${improvedHtmlFiles.improvementNotes} IS NOT DISTINCT FROM ${stoppedMessage})`))
      .returning({ id: improvedHtmlFiles.id });
    return updated.length > 0;
  }

  async updateImprovedHtmlFileStatus(
    id: string, 
    status: string, 
    appliedBy?: string, 
    notes?: string
  ): Promise<ImprovedHtmlFile | null> {
    const updates: Partial<typeof improvedHtmlFiles.$inferInsert> = { status };
    if (notes !== undefined) {
      updates.improvementNotes = notes;
    }
    if (status === 'applied' && appliedBy) {
      updates.appliedAt = new Date();
      updates.appliedBy = appliedBy;
    }

    const [updated] = await db
      .update(improvedHtmlFiles)
      .set(updates)
      .where(eq(improvedHtmlFiles.id, id))
      .returning();
    
    return updated || null;
  }

  async updateImprovedHtmlFileContent(id: string, content: string): Promise<void> {
    await db
      .update(improvedHtmlFiles)
      .set({ content })
      .where(eq(improvedHtmlFiles.id, id));
  }

  async updateImprovedHtmlFileContentAndStatus(id: string, content: string, status: string): Promise<void> {
    // CRITICAL: Single atomic UPDATE to prevent race condition
    // If content and status were updated separately, a user could "Apply"
    // the file between the two updates, copying placeholder content!
    // Review #366 (spec 2026-10-22-elmaradt-feladatok, S3): alkalmazható („pending”) jelölt CSAK a még futó („processing”) sorból lesz —
    // a tulajdonos által leállított (vagy más okból lezárt) sor nem éled újra egy későn befejeződő háttérmunkától.
    const [updated] = await db
      .update(improvedHtmlFiles)
      .set({ content, status })
      .where(status === 'pending' ? and(eq(improvedHtmlFiles.id, id), eq(improvedHtmlFiles.status, 'processing')) : eq(improvedHtmlFiles.id, id))
      .returning();
    
    if (!updated) {
      throw new Error(status === 'pending'
        ? `[DB] Improved file ${id}: a jelölt nem menthető — a sor már nem fut (leállítva, lezárva vagy törölve).`
        : `[DB] Failed to update improved file ${id}: no rows affected. Record may have been deleted.`);
    }
    
    // VERIFY: confirm content was actually saved
    if (updated.content?.length !== content.length) {
      throw new Error(`[DB] Content verification failed for ${id}: expected ${content.length} bytes, got ${updated.content?.length || 0} bytes`);
    }
    logger.info(`[DB] ✅ Improved file ${id} updated: status=${status}, contentLength=${updated.content?.length}`);
  }

  async deleteImprovedHtmlFile(id: string): Promise<boolean> {
    const [deleted] = await db
      .delete(improvedHtmlFiles)
      .where(eq(improvedHtmlFiles.id, id))
      .returning();
    return !!deleted;
  }

  async applyImprovedFileToOriginal(
    improvedFileId: string,
    userId: string,
    createBackup: boolean,
    notes?: string
  ): Promise<{ success: boolean; originalFile: HtmlFile; backupId?: string }> {
    const { workflowPhase, workflowMode, workflowFence } = await import('./workflows/engine');
    const candidate = await this.getImprovedHtmlFile(improvedFileId);
    if (candidate?.contentType === 'lesson') {
      const { applyStructuredImprovement } = await import('./studio/structured-improvement');
      return applyStructuredImprovement(improvedFileId, userId, notes);
    }
    if (workflowMode() === 'apply') await workflowPhase('gate');
    // CRITICAL: Use transaction for atomic operation
    return await db.transaction(async (tx) => {
      // 1. Get improved file
      const [improved] = await tx
        .select()
          .from(improvedHtmlFiles)
          .where(eq(improvedHtmlFiles.id, improvedFileId)).for('update');
      
      if (!improved) {
        throw new Error('Improved file not found');
      }

      // 2. Validate status
      if (!['pending', 'approved', 'applied'].includes(improved.status)) {
        throw new Error(`Cannot apply improved file with status: ${improved.status}. Only 'pending', 'approved' or 'applied' files can be applied.`);
      }

      // 3. Validate content is NOT a placeholder or empty
      const contentLength = improved.content?.length || 0;
      const isPlaceholder = improved.content?.includes('Feldolgozás alatt') || 
                           improved.content?.includes('Processing') ||
                           contentLength < 200;
      const hasHtmlStructure = improved.content?.includes('<html') || 
                              improved.content?.includes('<!DOCTYPE');
      if (isPlaceholder || !hasHtmlStructure) {
        throw new Error(`A javított fájl tartalma üres vagy hiányos (${contentLength} byte). Az AI feldolgozás valószínűleg nem fejeződött be. Töröld és próbáld újra!`);
      }
      const { hasHtmlLessonData, readHtmlLessonData } = await import('../shared/lesson-html-data');
      const fusionHtml = hasHtmlLessonData(improved.content);
      // Removing the bank marker must not bypass the publication contract.
      const { verifyLessonMethodHtml } = await import('./improve/verify-lesson-method');
      const result = verifyLessonMethodHtml(improved.content);
      if (!result.ok) throw new Error(result.problems.join('; '));
      const inferredClassroom = readHtmlLessonData(improved.content).classroom;

      // 4. Validate age (max 30 days)
      const ageInDays = (Date.now() - new Date(improved.createdAt).getTime()) / (1000 * 60 * 60 * 24);
      if (ageInDays > 30) {
        throw new Error('Improved file is too old (max 30 days). Please create a new improvement.');
      }

      // 5. Get original file
      const [original] = await tx
        .select()
          .from(htmlFiles)
          .where(eq(htmlFiles.id, improved.originalFileId)).for('update');
      
      if (!original) {
        throw new Error('Original file not found');
      }

      if (workflowMode() === 'apply') await workflowPhase('apply');
      await workflowFence(tx);
      if (improved.status === 'applied') {
        if (original.content !== improved.content) throw new Error('A korábban alkalmazott anyag azóta megváltozott. Készíts új javítást.');
        return { success: true, originalFile: original };
      }
      const { htmlBaselineHash } = await import('./improve/html-baseline');
      if (improved.baselineHash && htmlBaselineHash(original) !== improved.baselineHash) {
        throw new Error('Az eredeti tananyag a javítás készítése óta megváltozott. Készíts új javítójelöltet.');
      }
      // 5. Create backup if requested
      let backupId: string | undefined;
      if (createBackup || fusionHtml) {
        const [backup] = await tx
          .insert(materialImprovementBackups)
          .values({
            originalFileId: original.id,
            improvedFileId: improved.id,
            backupData: {
              id: original.id,
              title: original.title,
              content: original.content,
              description: original.description,
              classroom: original.classroom,
              contentType: original.contentType,
              displayOrder: original.displayOrder,
              userId: original.userId,
              createdAt: original.createdAt,
            },
            createdBy: userId,
            notes: notes || `Backup before applying improvement ${improved.id}`,
          })
          .returning();
        backupId = backup.id;
      }

      // 6. Update original file content (CRITICAL: Direct SQL update for content)
      logger.info(`[APPLY] Updating htmlFiles.id=${original.id}: improved.content.length=${improved.content?.length}, original.content.length=${original.content?.length}`);
      
      const [updated] = await tx
        .update(htmlFiles)
        .set({
          content: improved.content,
          ...(inferredClassroom !== undefined ? { classroom: inferredClassroom } : {}),
          title: improved.title, // Update title if changed
          description: improved.description || original.description, // Update description if provided
        })
        .where(eq(htmlFiles.id, original.id))
        .returning();

      if (!updated) {
        throw new Error('Failed to update original file: no rows returned from UPDATE');
      }

      // VERIFY: Confirm the content was actually written
      if (updated.content !== improved.content) {
        throw new Error(`Content verification failed: expected ${improved.content?.length} bytes in htmlFiles, got ${updated.content?.length} bytes`);
      }
      logger.info(`[APPLY] ✅ htmlFiles.id=${original.id} updated: new content=${updated.content?.length} bytes, title=${updated.title}`);

      // 7. Update improved file status
      await tx
        .update(improvedHtmlFiles)
        .set({
          status: 'applied',
          appliedAt: new Date(),
          appliedBy: userId,
          improvementNotes: notes || improved.improvementNotes,
        })
        .where(eq(improvedHtmlFiles.id, improvedFileId));

      await workflowFence(tx);
      return {
        success: true,
        originalFile: updated,
        backupId,
      };
    });
  }

  /**
   * docs/specs/2026-12-07-html-szovegcsere-eszkoz.md — the narrow write path for legacy HTML materials whose content cannot pass
   * verifyLessonMethodHtml for structural reasons. It does NOT take a new HTML: it takes find/replace pairs, re-plans them under the
   * row lock with planHtmlTextFixes (every find exactly once; only text nodes / attribute values / script string literals may
   * change; identical DOM structure), refuses lesson-backed and bank-carrying (fusion) materials, refuses a content that changed
   * since the dry run, keeps a full backup row and verifies the write. General HTML writes keep going through
   * applyImprovedFileToOriginal and its gate.
   */
  async applyHtmlTextFix(
    fileId: string,
    userId: string,
    input: { fixes: Array<{ find: string; replace: string; label?: string }>; expectedContentSha256: string; notes?: string }
  ): Promise<{ success: true; originalFile: HtmlFile; backupId: string; content: string }> {
    const { planHtmlTextFixes, sha256Hex } = await import('./improve/html-text-fix');
    const { hasHtmlLessonData } = await import('../shared/lesson-html-data');
    return await db.transaction(async (tx) => {
      const [original] = await tx.select().from(htmlFiles).where(eq(htmlFiles.id, fileId)).for('update');
      if (!original) throw new Error('Original file not found');
      const [lesson] = await tx.select({ id: lessons.id }).from(lessons).where(eq(lessons.htmlFileId, fileId)).limit(1);
      if (lesson) throw new Error('Ehhez az anyaghoz Stúdió-lecke tartozik: a szövegét a lecke-javító út írja, nem ez.');
      if (hasHtmlLessonData(original.content)) throw new Error('Az anyag lecke-bankot hordoz: a régi-HTML szövegcsere erre nem használható.');
      if (sha256Hex(original.content) !== input.expectedContentSha256) {
        throw new Error('Az anyag tartalma a száraz futás óta megváltozott — futtasd újra a --dry lépést.');
      }
      const plan = planHtmlTextFixes(original.content, input.fixes);
      const [backup] = await tx
        .insert(materialImprovementBackups)
        .values({
          originalFileId: original.id,
          backupData: {
            id: original.id,
            title: original.title,
            content: original.content,
            description: original.description,
            classroom: original.classroom,
            contentType: original.contentType,
            displayOrder: original.displayOrder,
            userId: original.userId,
            createdAt: original.createdAt,
          },
          createdBy: userId,
          notes: (input.notes || `Régi HTML szövegcsere (${plan.changes.length} csere, determinisztikus)`).slice(0, 4000),
        })
        .returning();
      const [updated] = await tx.update(htmlFiles).set({ content: plan.html }).where(eq(htmlFiles.id, original.id)).returning();
      if (!updated || updated.content !== plan.html) throw new Error('Content verification failed after the text fix write.');
      logger.info(`[HTML-TEXT-FIX] htmlFiles.id=${original.id}: ${plan.changes.length} text-literal fix(es), backup=${backup.id}`);
      return { success: true as const, originalFile: updated, backupId: backup.id, content: updated.content };
    });
  }

  // ==================== Material Improvement Backup Operations ====================

  async createMaterialImprovementBackup(backup: InsertMaterialImprovementBackup): Promise<MaterialImprovementBackup> {
    const [created] = await db
      .insert(materialImprovementBackups)
      .values(backup)
      .returning();
    return created;
  }

  async getMaterialImprovementBackup(id: string): Promise<MaterialImprovementBackup | undefined> {
    const [backup] = await db
      .select()
      .from(materialImprovementBackups)
      .where(eq(materialImprovementBackups.id, id));
    return backup;
  }

  async getAllMaterialImprovementBackups(originalFileId?: string): Promise<MaterialImprovementBackup[]> {
    if (originalFileId) {
      return await db
        .select()
        .from(materialImprovementBackups)
        .where(eq(materialImprovementBackups.originalFileId, originalFileId))
        .orderBy(desc(materialImprovementBackups.createdAt));
    }
    return await db
      .select()
      .from(materialImprovementBackups)
      .orderBy(desc(materialImprovementBackups.createdAt));
  }

  async deleteMaterialImprovementBackup(id: string): Promise<boolean> {
    const [deleted] = await db
      .delete(materialImprovementBackups)
      .where(eq(materialImprovementBackups.id, id))
      .returning();
    return !!deleted;
  }

  async restoreFromMaterialImprovementBackup(
    backupId: string,
    _userId: string
  ): Promise<{ success: boolean; restoredFile: HtmlFile }> {
    const saved = await this.getMaterialImprovementBackup(backupId);
    if (saved?.backupData && typeof saved.backupData === 'object' && 'structuredLesson' in saved.backupData) {
      const { restoreStructuredImprovement } = await import('./studio/structured-improvement');
      return restoreStructuredImprovement(backupId, _userId);
    }
    return await db.transaction(async (tx) => {
      // 1. Get backup
      const [backup] = await tx
        .select()
        .from(materialImprovementBackups)
        .where(eq(materialImprovementBackups.id, backupId));
      
      if (!backup) {
        throw new Error('Backup not found');
      }

      // 2. Validate backup data structure
      const backupData = backup.backupData as { id: string; content: string; title?: string; description?: string | null; classroom?: number; contentType?: string };
      if (!backupData || !backupData.id || !backupData.content) {
        throw new Error('Invalid backup data structure');
      }

      // 3. Restore original file
      const [restored] = await tx
        .update(htmlFiles)
        .set({
          content: backupData.content,
          title: backupData.title || 'Restored',
          description: backupData.description || null,
          ...(backupData.classroom !== undefined ? { classroom: backupData.classroom } : {}),
          // Spec 2026-10-20-regi-anyag-studio-atalakitas (review #349): a Stúdió-leckévé alakított régi anyag a típusát is visszakapja.
          ...(backupData.contentType ? { contentType: backupData.contentType } : {}),
        })
        .where(eq(htmlFiles.id, backup.originalFileId))
        .returning();

      if (!restored) {
        throw new Error('Failed to restore file');
      }
      // Review #349: a Stúdió-leckévé alakított régi anyag visszaállításakor a lecke leválik (nem publikált, nem ehhez az anyaghoz kötött).
      if (backupData.contentType && backupData.contentType !== 'lesson') {
        await tx.update(lessons).set({ htmlFileId: null, publishedAt: null }).where(eq(lessons.htmlFileId, backup.originalFileId));
      }

      return {
        success: true,
        restoredFile: restored,
      };
    });
  }

  // ==================== Cleanup Operations ====================

  async cleanupOldAppliedImprovedFiles(): Promise<number> {
    // Delete applied files older than 7 days
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const deleted = await db
      .delete(improvedHtmlFiles)
      .where(
        and(
          eq(improvedHtmlFiles.status, 'applied'),
          lt(improvedHtmlFiles.appliedAt, sevenDaysAgo)
        )
      )
      .returning();
    
    return deleted.length || 0;
  }
}

export const storage = new DatabaseStorage();
