import express, { type Request, type Response } from "express";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "../db";
import { lessons, htmlFiles } from "../../shared/schema";
import { lessonSchema } from "../../shared/lesson-schema";
import { SCORING_HEADER, scoringGate } from "../../shared/answer-value";
import { logger } from "../lib/logger";
import { asyncRoute } from "../lib/async-route";
import { normalizeFingerprint } from "../lib/public-input";
import { gradeProba } from "../rewards/grade";
import { remainingSeconds, shouldIssueCoupon } from "../rewards/coupons";
import { answerCouponQuiz, startCouponQuiz, CouponQuizError } from "../rewards/coupon-quiz";
import {
  activeCoupon,
  currentStreak,
  issueCoupon,
  loadPublishedLesson,
  loadRewardPolicy,
  recentSectionCoupons,
  saveConceptResults,
  type Learner,
} from "../rewards/store";
import { computeCoupon } from "../../shared/reward-policy";
import { practiceRouter } from "../rewards/practice-router";
import { reviewRouter } from "../rewards/review-router";
import { clipsMode, lessonClipsResponse } from "../lesson-clips";
import { dbClipStore } from "../lesson-clips-db";
import { requireLessonAccess } from "../billing/gate";

/**
 * Public read side of the Lesson Studio (LS-2).
 *
 * Separate from studio/routes.ts because the audience is different: those endpoints are
 * admin-only and spend money, these are what a pupil's browser fetches. Only published
 * lessons are served, and the stored JSON is re-validated before it leaves the server —
 * a lesson row that no longer matches the schema is an incident, not something to stream
 * to a child half-rendered.
 */

export const lessonPublicRouter = express.Router();
lessonPublicRouter.use("/practice", practiceRouter);
// Websuli Design §7: memóriakártya-ismétlés (docs/specs/2026-10-16-websuli-ismetles.md).
lessonPublicRouter.use("/review", reviewRouter);

/** GET /api/lessons/by-file/:htmlFileId — the lesson behind a `contentType:'lesson'` material. */
lessonPublicRouter.get("/by-file/:htmlFileId", requireLessonAccess("htmlFileId", "file"), asyncRoute(async (req: Request, res: Response) => {
  const [row] = await db
    .select({
      id: lessons.id,
      json: lessons.json,
      version: lessons.version,
    })
    .from(lessons)
    .where(and(eq(lessons.htmlFileId, req.params.htmlFileId), isNotNull(lessons.publishedAt)))
    .orderBy(desc(lessons.version), desc(lessons.publishedAt), desc(lessons.id))
    .limit(1);

  if (!row) return res.status(404).json({ message: "Ehhez a tananyaghoz nincs lecke." });

  const parsed = lessonSchema.safeParse(row.json);
  if (!parsed.success) {
    // Loud on the server, vague to the client: the pupil cannot act on a schema error.
    logger.error(
      `[LESSON] A tárolt lecke nem érvényes: ${row.id} — ${parsed.error.issues.length} hibás mező.`,
    );
    return res.status(500).json({ message: "A lecke sérült, szólj az adminnak." });
  }

  // Spec 2026-09-30 (U1, §C-V/1, 11): a régi (a pontozó-verziót nem ismerő) megnyitott oldal nem kaphat típusos leckét némán —
  // a hibás pontozás helyett frissítést kér. A fejlécet nem küldő kliens a legrégebbi támogatott verzió.
  const gate = scoringGate(parsed.data.experience?.scoringVersion, req.header(SCORING_HEADER));
  if (!gate.ok) return res.status(gate.status).json({ message: gate.message, requiredScoringVersion: gate.requiredScoringVersion });

  res.json({ lessonId: row.id, version: row.version, lesson: parsed.data });
}));

/** GET /api/lessons — published lessons, for listings. */
lessonPublicRouter.get("/", asyncRoute(async (_req: Request, res: Response) => {
  const rows = await db
    .select({
      id: lessons.id,
      htmlFileId: lessons.htmlFileId,
      publishedAt: lessons.publishedAt,
      title: htmlFiles.title,
      classroom: htmlFiles.classroom,
    })
    .from(lessons)
    .leftJoin(htmlFiles, eq(lessons.htmlFileId, htmlFiles.id))
    .where(and(isNotNull(lessons.publishedAt), isNull(htmlFiles.familyId))) // F8: a családi lecke nem nyilvános
    .orderBy(desc(lessons.publishedAt))
    .limit(200);

  res.json({ lessons: rows });
}));

/**
 * GET /api/lessons/:id/clips — a fejezetek rajzfilmes kisfilmjei (spec 2026-11-10-fejezet-kisfilmek, 4.4). Csak publikált lecke; a kész,
 * a fejezet mostani címéhez és szövegéhez illő kisfilmek mennek ki. `pending`: készül még kisfilm, a kliens újra kérdezhet. Nincs mellékhatás.
 */
lessonPublicRouter.get("/:id/clips", requireLessonAccess("id"), asyncRoute(async (req: Request, res: Response) => {
  const mode = clipsMode();
  // Vészfék (LESSON_CLIPS=0): adatbázis-olvasás nélkül üres válasz.
  if (mode === "off") return res.json({ clips: [], pending: false });
  const body = await lessonClipsResponse(dbClipStore, req.params.id, mode);
  if (!body) return res.status(404).json({ message: "Nincs ilyen publikált lecke." });
  res.json(body);
}));

/**
 * GET /api/lessons/:id/material — audit 2026-09-05 (A): resolve a lesson id to the material
 * (html_files) id the SPA renders at /preview/:id. Published lessons only; used by the
 * /lesson/:id route the coupon HUD links back to.
 */
lessonPublicRouter.get("/:id/material", asyncRoute(async (req: Request, res: Response) => {
  const [row] = await db
    .select({ htmlFileId: lessons.htmlFileId, publishedAt: lessons.publishedAt })
    .from(lessons)
    .where(eq(lessons.id, req.params.id))
    .limit(1);
  if (!row || !row.publishedAt || !row.htmlFileId) {
    return res.status(404).json({ message: "Ez a lecke nem érhető el." });
  }
  res.json({ htmlFileId: row.htmlFileId });
}));

/* ------------------------------------------------------------------ *
 * LS-3a — Próba, kupon, bónusz.
 *
 * Public and unauthenticated, because a child may be playing without a Google
 * account. What is NOT trusted from that client: the score (graded here from the
 * stored lesson), the clock (derived from the server's own timestamps) and the
 * quiz item behind a bonus (must be one this server handed out).
 * ------------------------------------------------------------------ */

const probaBody = z.object({
  sectionIdx: z.number().int().min(0).max(200),
  answers: z
    .array(
      z.object({
        blockIndex: z.number().int().min(0).max(500),
        pickedIndex: z.number().int().min(0).max(50),
      }),
    )
    .max(200)
    .default([]),
  fingerprint: z.string().max(128).optional(),
});

const bonusBody = z.object({
  quizItemId: z.string().min(1).max(64),
  pickedIndex: z.number().int().min(-1).max(3),
  fingerprint: z.string().max(128).optional(),
}).strict();

/** Which child this is: the session when logged in, otherwise the browser fingerprint. */
function learnerOf(req: Request, fingerprint?: string): Learner | null {
  const userId = (req.user as { id?: string } | undefined)?.id ?? null;
  if (userId) return { userId, fingerprint: null };

  const fp = normalizeFingerprint(fingerprint);
  if (!fp) return null;
  return { userId: null, fingerprint: fp };
}

/** POST /api/lessons/:id/proba — the server marks the section and decides the reward. */
lessonPublicRouter.post("/:id/proba", requireLessonAccess("id"), asyncRoute(async (req: Request, res: Response) => {
  const parsed = probaBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: "Hibás beküldés." });
  }

  const learner = learnerOf(req, parsed.data.fingerprint);
  if (!learner) {
    return res.status(400).json({ message: "Hiányzó azonosító." });
  }

  const row = await loadPublishedLesson(req.params.id);
  if (!row) return res.status(404).json({ message: "Ez a lecke nem érhető el." });

  const lesson = lessonSchema.safeParse(row.json);
  if (!lesson.success) {
    logger.error(`[PROBA] A tárolt lecke nem érvényes: ${row.id}`);
    return res.status(500).json({ message: "A lecke sérült, szólj az adminnak." });
  }

  const grade = gradeProba(lesson.data, parsed.data.sectionIdx, parsed.data.answers);
  const policy = await loadRewardPolicy();
  const streak = await currentStreak(learner, row.id);
  const grant = computeCoupon(
    policy,
    { streak },
    // M-4: a helyes válaszok SZÁMA is számít, nem csak a százalék — egyetlen jó válasz
    // nem nyit játékidőt.
    { score: grade.score, isLessonFinal: grade.isLessonFinal, correctCount: grade.correctCount },
  );

  await saveConceptResults(learner, row.id, parsed.data.sectionIdx, grade);

  // Audit 2026-09-05 (B): one reward per section per day — replaying a perfect Próba
  // no longer farms coupons. The learning record above is still saved.
  const now = new Date();
  const alreadyRewarded = !shouldIssueCoupon(
    await recentSectionCoupons(learner, row.id, now),
    parsed.data.sectionIdx,
    now,
  );

  let coupon = null;
  if (grant.minutes !== null && grade.total > 0 && !alreadyRewarded) {
    const reason =
      grade.score >= policy.thresholds.perfect
        ? grade.isLessonFinal
          ? "lesson_perfect"
          : "section_perfect"
        : "section_good";

    const issued = await issueCoupon(
      learner,
      row.id,
      parsed.data.sectionIdx,
      grant.minutes,
      reason,
      policy,
      now,
    );
    coupon = { id: issued.id, minutes: issued.minutes, expiresAt: issued.expiresAt };
  }

  res.json({
    score: grade.score,
    correctCount: grade.correctCount,
    total: grade.total,
    weakConceptIds: grade.weakConceptIds,
    isLessonFinal: grade.isLessonFinal,
    coupon,
    alreadyRewarded,
    // M-4: a küszöb megy a lappal, hogy a gyerek KONKRÉT számot lásson ahelyett, hogy
    // a hibátlan Próbája után egy üres „nézd át ezeket" listát kapna.
    minCorrectForCoupon: policy.minCorrectForCoupon,
  });
}));

/** POST /api/lessons/coupons/:id/start — the clock starts here, and only once. */
lessonPublicRouter.post("/coupons/:id/start", async (req: Request, res: Response) => {
  const learner = learnerOf(req, req.body?.fingerprint);
  if (!learner) return res.status(400).json({ message: "Hiányzó azonosító." });

  try {
    res.json(await startCouponQuiz(learner, req.params.id));
  } catch (error) {
    if (error instanceof CouponQuizError) return res.status(error.status).json({ message: error.message, reason: error.reason });
    logger.error("[COUPON] Start failed", error);
    res.status(500).json({ message: "A játékidő indítása nem sikerült. Próbáld újra." });
  }
});

/** GET /api/lessons/coupons/active — what the game HUD counts down. */
lessonPublicRouter.get("/coupons/active", asyncRoute(async (req: Request, res: Response) => {
  const learner = learnerOf(req, typeof req.query.fingerprint === "string" ? req.query.fingerprint : undefined);
  if (!learner) return res.json({ coupon: null });

  const now = new Date();
  const coupon = await activeCoupon(learner, now);
  if (!coupon) return res.json({ coupon: null });

  res.json({
    coupon: {
      id: coupon.id,
      lessonId: coupon.lessonId,
      sectionIdx: coupon.sectionIdx,
      minutes: coupon.minutes,
      started: coupon.serverStartedAt !== null,
      remainingSeconds: remainingSeconds(coupon, now),
    },
  });
}));

/** POST /api/lessons/coupons/:id/bonus — extra seconds for a verified correct answer. */
lessonPublicRouter.post("/coupons/:id/bonus", async (req: Request, res: Response) => {
  const parsed = bonusBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Hibás kérés." });

  const learner = learnerOf(req, parsed.data.fingerprint);
  if (!learner) return res.status(400).json({ message: "Hiányzó azonosító." });

  try {
    const policy = await loadRewardPolicy();
    res.json(await answerCouponQuiz(learner, req.params.id, parsed.data.quizItemId, parsed.data.pickedIndex, policy.bonusSeconds));
  } catch (error) {
    if (error instanceof CouponQuizError) return res.status(error.status).json({ message: error.message, reason: error.reason });
    logger.error("[COUPON] Answer failed", error);
    res.status(500).json({ message: "A válasz mentése nem sikerült." });
  }
});
