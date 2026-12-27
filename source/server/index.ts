// Must stay the first import: it decides whether source/.env is loaded before ./db reads DATABASE_URL.
import "./lib/load-env";
// Közvetlenül a .env után, az adatbázis-pool és minden mellékhatásos modul előtt: helyi indítás éles adatbázissal nem lehetséges.
import "./lib/dev-database-guard-enforce";
import { randomBytes } from "node:crypto";
import express, { type Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { mountTtsRateLimits } from "./tts/rate-limits";
import { clientIpKeyGenerator } from "./lib/client-ip";
import { sanitizeServerErrorMessage } from "./lib/error-response";
import { createArbiterLimiters } from "./arbiter/limits";
import compression from "compression";
import helmet from "helmet";
import cors, { type CorsOptionsDelegate } from "cors";
import { flushPendingMaterialResults } from "./routes";
import { runShutdownFlushes } from "./shutdown-flush";
import { bodyParsers, mountAppRoutes } from "./app-routes";
import { beginRealtimeShutdown, drainWindowMsFromEnv, getRealtime } from "./realtime";
import { mpMode } from "./realtime/config";
import { ticketSecret } from "./realtime/ticket";
import { startPlayerCodeSweeper } from "./player/sweeper";
import { createPlayerStore } from "./player/store";
import { banMaintenanceEnabled } from "./player/account-store";
import { startAdventSweeper } from "./advent/sweeper";
import { createAdventStore } from "./advent/store";
import { adventEnabled } from "./advent/clock";
import { deliverAdventMail } from "./advent/result-email";
import { adventNow } from "../shared/advent/calendar";
import { setupVite, serveStatic, log } from "./vite";
import { dbPool } from "./db";
import { setupScheduledPublishing } from "./scheduledPublishing";
import { setupDailyViewSummary } from "./dailyViewSummary";
import { setupDailyReminders } from "./daily-reminder";
import { setupNewsletters } from "./newsletter";
import { syncLearners } from "./learners";
import { setupLearnerReports } from "./learner-reports";
import { mountResendWebhook } from "./email/resend-webhook";
import { stripeConfig } from "./billing/config";
import { drainBillingEvents, saveStripeEvent, startBillingJobs } from "./billing/runtime";
import { startOwnMaterialJobs } from "./own-materials/runtime";
import { mountStripeWebhook } from "./billing/stripe-webhook";
// import { initializeDatabase } from "./initDb"; // Not needed for Neon PostgreSQL
import { startAutoBackupJob } from "./autoBackup";
import { setupLogRetention } from "./log-retention";
import { setupCleanupImprovedFiles } from "./cleanupImprovedFiles";
import { GAME_SCORE_IP_MAX, GAME_SCORE_LIMIT_MESSAGE, GAME_SCORE_WINDOW_MS } from "./lib/game-score-limits";
import { lessonsWriteGate } from "./lesson-result-limits";
import { runMigrations } from "./migrate";
import { startSkillLearningAudit } from "./workflows/learning-worker";
import { requestIdMiddleware } from "./middleware/request-id";
import { getAllowedOrigins, isOriginAllowed, isSameOriginRequest } from "./lib/allowed-origins";
import { logger } from "./lib/logger";
import { isLessonRoute, lessonCspDirectives } from "./lib/csp-profiles";
import { describeE2eDatabase, isE2eMode } from "./lib/e2e-mode";

// Hibavadászat B1: végső védőháló — egy kezeletlen elutasított ígéret ne állítsa le a szervert (naplóz, nem lép ki).
process.on("unhandledRejection", (reason) => {
  logger.error("[UNHANDLED REJECTION]", reason);
});

const app = express();

// SECURITY: Helmet middleware for security headers
const isDevelopment = process.env.NODE_ENV !== "production";

// CORS: Allow requests from trusted frontends.
// SECURITY: single source of truth — the same list backs the Origin/Referer allowlist
// that protects login/logout and the AI endpoints (see server/lib/allowed-origins.ts).
const ALLOWED_ORIGINS = getAllowedOrigins();

// CORS configuration object
const corsBaseOptions = {
  credentials: true, // Allow cookies and authentication headers
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-CSRF-Token"],
  exposedHeaders: ["Content-Length", "X-Request-Id"],
  maxAge: 86400, // Preflight cache for 24 hours
};

/**
 * Per-request CORS options. The delegate form is required because the same-origin check
 * needs the request itself (its protocol and Host), not just the Origin header.
 */
const corsOptions: CorsOptionsDelegate<Request> = (req, callback) => {
  callback(null, {
    ...corsBaseOptions,
    origin: (
      origin: string | undefined,
      originCallback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Allow requests with no origin (mobile apps, curl, Postman, plain navigations)
      if (!origin) {
        return originCallback(null, true);
      }

      // A request from the very origin serving it is not cross-origin. Vite marks its
      // bundles `crossorigin`, so the browser sends an Origin header even for the app's
      // own assets; rejecting those bricks the whole page instead of protecting anything.
      if (isSameOriginRequest(origin, req.protocol, req.headers.host)) {
        return originCallback(null, true);
      }

      // Allowlist: production domains + deployment env vars; localhost in development only
      if (isOriginAllowed(origin)) {
        return originCallback(null, true);
      }

      // SECURITY: Production - NEVER use wildcards with credentials
      // Block ALL unauthorized origins to prevent CSRF attacks
      // AUDIT 2026-09-02: tiltás, nem szerverhiba — status 403, hogy MINDEN hibakezelő
      // (routes.ts egységes handler, index.ts fallback) 403-at adjon 500 helyett.
      const corsError = new Error(`CORS policy blocked: ${origin}`) as Error & { status: number };
      corsError.status = 403;
      return originCallback(corsError);
    },
  });
};

// X-Request-ID middleware — FIRST
app.use(requestIdMiddleware);

// Apply CORS middleware
app.use(cors(corsOptions));

// P-054 J3: the signed Resend webhook reads the RAW body (signature), so it is mounted before the JSON parsers.
mountResendWebhook(app);
// Előfizetés F3: az aláírt Stripe-webhook is a nyers törzset olvassa; kulcs nélkül zárva.
mountStripeWebhook(app, { config: () => stripeConfig(), save: saveStripeEvent, wake: drainBillingEvents });

// Handle OPTIONS preflight requests with SAME strict policy
// SECURITY: Use corsOptions to prevent preflight bypass
app.options("*", cors(corsOptions));

// Helmet middleware with CSP configuration
const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'",
        "https://fonts.googleapis.com",
        "'unsafe-inline'",
        "'unsafe-eval'",
      ],
      // CRITICAL: Allow inline event handlers (onclick, oninput, etc.) for user-uploaded HTML
      // This is REQUIRED for interactive materials (quizzes, exercises, send buttons)
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: [
        "'self'",
        "'unsafe-inline'", // Needed for styled components and Tailwind
        "https://fonts.googleapis.com",
      ],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: [
        "'self'",
        "data:",
        "blob:",
        "https:", // Allow all HTTPS images (for user-generated content)
      ],
      connectSrc: [
        "'self'",
        ...ALLOWED_ORIGINS, // Allow API calls from trusted frontends
        "https://fonts.googleapis.com", // Allow Google Fonts API
        "https://fonts.gstatic.com", // Allow Google Fonts static files
        // SECURITY: ws/wss for Vite HMR in dev + future WebSocket support
        ...(isDevelopment ? ["ws:", "wss:"] : ["wss:"]),
      ],
      frameSrc: ["'self'"],
      frameAncestors: [
        "'self'",
        ...(process.env.CUSTOM_DOMAIN
          ? [`https://${process.env.CUSTOM_DOMAIN}`]
          : []),
      ],
      objectSrc: ["'none'"],
      upgradeInsecureRequests:
        process.env.NODE_ENV === "production" ? [] : null,
    },
  },
  // Additional security headers
  hsts: {
    maxAge: 31536000, // 1 year
    includeSubDomains: true,
    preload: true,
  },
  noSniff: true, // X-Content-Type-Options: nosniff
  // PRODUCTION: Enable SAMEORIGIN for security
  frameguard: { action: "sameorigin" },
  xssFilter: true, // X-XSS-Protection: 1; mode=block
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
});

// Apply Helmet security headers with conditional CSP: strict for /lesson/*,
// relaxed for /dev/ (legacy uploaded HTML), standard everywhere else.
app.use((req, res, next) => {
  if (isLessonRoute(req.path)) {
    // LS-4: the lesson page is DATA rendered by our own audited bundle — the
    // dev bootstrap needs a per-response nonce, never a blanket inline grant.
    if (isDevelopment) res.locals.lessonCspNonce = randomBytes(24).toString("base64");
    helmet({
      contentSecurityPolicy: {
        directives: lessonCspDirectives({
          allowedOrigins: ALLOWED_ORIGINS,
          isDevelopment,
          customDomain: process.env.CUSTOM_DOMAIN,
          devScriptNonce: res.locals.lessonCspNonce,
        }),
      },
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
      },
      noSniff: true,
      frameguard: { action: "sameorigin" },
      xssFilter: true,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    })(req, res, next);
    return;
  }
  if (req.path.startsWith("/dev/")) {
    // For /dev/ routes: Apply Helmet with relaxed CSP but keep other security headers
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "data:",
            "'unsafe-inline'",
            "'unsafe-eval'",
            "https://cdnjs.cloudflare.com", // PDF.js CDN for PDF rendering
          ], // Permissive for user HTML
          scriptSrcAttr: ["'unsafe-inline'"], // CRITICAL: Allow inline event handlers
          styleSrc: ["'self'", "data:", "'unsafe-inline'"],
          fontSrc: [
            "'self'",
            "data:",
            "https://fonts.gstatic.com",
            "https://cdnjs.cloudflare.com",
          ], // PDF.js fonts
          imgSrc: ["'self'", "data:", "blob:", "https:"], // Allow all HTTPS images
          connectSrc: [
            "'self'",
            "https://cdnjs.cloudflare.com",
            ...ALLOWED_ORIGINS,
          ], // PDF.js CMap/font files + trusted frontends
          frameSrc: ["'self'"],
          // BACKLOG T4: a /dev/:id tananyag a Render saját originjéről töltődik az app
          // (websuli.vip) iframe-jébe → beágyazó originek: 'self' + CUSTOM_DOMAIN + allowlist
          // (ALLOWED_ORIGINS tartalmazza a prod domaineket akkor is, ha CUSTOM_DOMAIN nincs beállítva).
          frameAncestors: [
            "'self'",
            ...(process.env.CUSTOM_DOMAIN
              ? [`https://${process.env.CUSTOM_DOMAIN}`]
              : []),
            ...ALLOWED_ORIGINS,
          ],
          objectSrc: ["'self'", "data:"], // CRITICAL: Allow <embed> tag for native PDF viewer
          workerSrc: ["'self'", "blob:", "https://cdnjs.cloudflare.com"], // PDF.js worker
        },
      },
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
      },
      noSniff: true,
      // BACKLOG T4: X-Frame-Options SAMEORIGIN blokkolná a cross-origin beágyazást; a
      // beágyazhatóságot a fenti CSP frame-ancestors irányítja (explicit allowlist).
      frameguard: false,
      xssFilter: true,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      crossOriginResourcePolicy: { policy: "cross-origin" }, // Allow iframe embedding
      crossOriginOpenerPolicy: false, // Disable for iframe compatibility
    })(req, res, next);
  } else {
    // Apply standard Helmet middleware for all other routes
    helmetMiddleware(req, res, next);
  }
});

// Performance: Enable gzip/brotli compression for all responses
// This reduces bandwidth usage by 70-90% for text-based responses
app.use(
  compression({
    // Compression level (0-9): 6 is a good balance between speed and compression ratio
    level: 6,
    // Only compress responses larger than 1KB
    threshold: 1024,
    // Compress all MIME types by default
    filter: (req, res) => {
      // Don't compress if the client explicitly says no
      if (req.headers["x-no-compression"]) {
        return false;
      }
      // AUDIT 2026-09-01: SSE stream (text/event-stream) NEM tömöríthető — a gzip-puffer
      // ~1 KB-ig visszatartotta a res.write() darabokat, a "streaming" válasz megállt.
      const contentType = String(res.getHeader("Content-Type") ?? "");
      if (contentType.includes("text/event-stream")) {
        return false;
      }
      // Use compression's default filter (compresses text/* and application/json)
      return compression.filter(req, res);
    },
  }),
);

// CRITICAL: Trust proxy is required for secure cookies behind Nginx/Load Balancer
// This ensures req.protocol is 'https' when accessed via HTTPS
app.set("trust proxy", 1);

// SECURITY: Body size limits are scoped by route (#162, lib/body-limits.ts). SEC-02 (docs/specs/2026-12-02-sec-02-nagy-body-auth.md):
// this EARLY stage runs before the session, so it never picks the 150 MB parser — upload/AI candidates stay unparsed here and
// get their parser after setupAuth (app-routes.ts `bodyParsers.afterAuth`): large only for an authenticated admin.
app.use(bodyParsers.early);

// Smart caching strategy: Cache static assets, allow conditional GET for API
app.use((req, res, next) => {
  const path = req.path;

  // CRITICAL: Service worker and manifest must always revalidate for updates
  if (
    path === "/service-worker.js" ||
    path === "/lesson-interactions.js" ||
    path === "/manifest.json" ||
    path === "/offline.html"
  ) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
  }
  // CRITICAL: HTML files - NO CACHE for SVG background update
  else if (path === "/" || path.endsWith(".html")) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
  }
  // Cache static assets (JS, CSS, images, fonts) with long expiry
  // Only if they have content hashes (Vite adds hashes to built assets)
  else if (
    path.match(/\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot)$/)
  ) {
    res.set("Cache-Control", "public, max-age=31536000, immutable"); // 1 year
  }
  // Don't cache API responses but allow conditional GET (ETags)
  else if (path.startsWith("/api/")) {
    res.set("Cache-Control", "no-cache, must-revalidate"); // Allow ETags
  }
  // Don't cache other files but allow conditional GET
  else {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
  }

  next();
});

// Strict rate limiter for public email subscriptions (spam protection)
const subscriptionLimiter = rateLimit({
  keyGenerator: clientIpKeyGenerator,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Maximum 5 subscription attempts per IP per 15 minutes
  message: "Túl sok feliratkozási kísérlet. Próbáld újra 15 perc múlva!",
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false, // Count all attempts, even successful ones
});

// Rate limiter for login endpoint (brute force protection)
const loginLimiter = rateLimit({
  keyGenerator: clientIpKeyGenerator,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Maximum 10 login attempts per IP per 15 minutes
  message: "Túl sok bejelentkezési kísérlet. Próbáld újra 15 perc múlva!",
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // Only count failed attempts
});

// Rate limiter for public write endpoints (comments, likes, push subscriptions).
// These are unauthenticated and write to the database — throttle spam/flooding.
const publicWriteLimiter = rateLimit({
  keyGenerator: clientIpKeyGenerator,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: "Túl sok kérés. Próbáld újra később!",
  standardHeaders: true,
  legacyHeaders: false,
});

// JM0: a pontbeküldés laza IP-plafonja az elárasztás ellen (valódi kliens-IP). Az elsődleges, felhasználónkénti korlát a
// routes.ts-ben van (a munkamenet itt még nincs betöltve); közös IP mögött így mindenki külön keretet kap.
const gameScoreIpLimiter = rateLimit({
  keyGenerator: clientIpKeyGenerator,
  windowMs: GAME_SCORE_WINDOW_MS,
  max: GAME_SCORE_IP_MAX,
  message: GAME_SCORE_LIMIT_MESSAGE,
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply rate limiting only to specific endpoints
app.use("/api/games/score", gameScoreIpLimiter); // JM0
app.use("/api/subscribe-email", subscriptionLimiter);
app.use("/api/login", loginLimiter); // Brute force protection
mountTtsRateLimits(app); // A felolvasás három független korlátja: általános proxy, szerveres tartalék, hangtár (server/tts/rate-limits.ts)
app.use("/api/push/subscribe", publicWriteLimiter);
app.use("/api/push/unsubscribe", publicWriteLimiter);
app.use("/api/email/unsubscribe", publicWriteLimiter);

// LS-3a: a Próba-beküldés és a kupon-műveletek publikus írások, és valódi jutalmat
// (képernyőidőt) osztanak — a szórásos újrapróbálkozást itt is fojtjuk. A GET
// /coupons/active minden HUD-frissítéskor lefut, ezért az kimarad.
// Tételgyár T7.1 + SEC-03: a döntőbíró IP-nkénti 15 perces és napi korlátja (server/arbiter/limits.ts).
app.use("/api/lessons/arbiter", ...createArbiterLimiters());
// Review #268 (ismétlés: saját keret) és eredmény-e-mail B2 / #510 R46 (eredmény-POST: saját két keret) — a kivételek a közös kapuban:
// server/lesson-result-limits.ts.
app.use("/api/lessons", lessonsWriteGate(publicWriteLimiter));

// Public comment/like writes live under /api/materials/*. Only real writes are throttled:
// safe methods and the two read-only POST lookups (likes/check and likes/batch, used on
// every landing-page load) stay unthrottled so shared school IPs behind NAT aren't locked out.
const READ_ONLY_MATERIAL_POSTS = /^\/(likes\/batch|[^/]+\/likes\/check)$/;
app.use("/api/materials", (req, res, next) => {
  const isSafeMethod =
    req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
  if (isSafeMethod || READ_ONLY_MATERIAL_POSTS.test(req.path)) {
    return next();
  }
  return publicWriteLimiter(req, res, next);
});

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, unknown> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    // Sanitize 500 error messages in production to prevent SQL/internal detail leakage
    if (res.statusCode >= 500 && process.env.NODE_ENV !== 'development' && bodyJson?.message) {
      // SEC-08: the pattern list lives in lib/error-response.ts (DB, network, JS internals, paths / stack traces).
      const msg = String(bodyJson.message);
      const safe = sanitizeServerErrorMessage(msg);
      if (safe !== msg) bodyJson = { ...bodyJson, message: safe };
    }
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      // SECURITY: Don't log full response bodies to avoid leaking PII (emails, names, etc.)
      // Only log metadata for debugging
      if (capturedJsonResponse) {
        const safeMetadata: Record<string, unknown> = {};
        if ("id" in capturedJsonResponse)
          safeMetadata.id = capturedJsonResponse.id;
        if ("message" in capturedJsonResponse)
          safeMetadata.message = capturedJsonResponse.message;
        if (Array.isArray(capturedJsonResponse)) {
          safeMetadata.count = capturedJsonResponse.length;
        }
        if (Object.keys(safeMetadata).length > 0) {
          logLine += ` :: ${JSON.stringify(safeMetadata)}`;
        }
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  try {
    // Log startup environment
    const isDev = process.env.NODE_ENV === "development";
    log(`Starting server in ${app.get("env")} mode`);
    log(`Port: ${process.env.PORT || "5000"}`);
    log(`Database: Neon PostgreSQL (${isDev ? "DEV" : "PRODUCTION"})`);
    // docs/specs/2026-10-17-e2e-eldobhato-adatbazis.md: db.ts already refused any non-loopback URL in e2e mode.
    const e2e = isE2eMode();
    if (e2e) log(`[E2E] eldobható adatbázis: ${describeE2eDatabase(process.env.DATABASE_URL)}; induláskori írások és háttérjobok kihagyva`);

    // Run pending database migrations before starting the server
    // This ensures all tables exist (e.g. improved_html_files, material_improvement_backups)
    // NOTE: Full file-based migration runs during build (npm run db:migrate)
    // At runtime we do a lightweight check to verify critical tables exist
    try {
      const testClient = await dbPool.connect();
      try {
        const tablesResult = await testClient.query(`
          SELECT tablename FROM pg_tables 
          WHERE schemaname = 'public' 
            AND tablename IN ('improved_html_files', 'material_improvement_backups')
        `);
        const tables = tablesResult.rows.map((r: { tablename: string }) => r.tablename);
        if (tables.length < 2) {
          log(`[MIGRATE] ⚠️ Missing tables detected: expected 2, found ${tables.length} (${tables.join(', ')})`);
          log(`[MIGRATE] Running emergency migration...`);
          await runMigrations();
        } else {
          log(`[MIGRATE] ✅ All critical tables present`);
        }
      } finally {
        testClient.release();
      }
    } catch (migrationError) {
      logger.error('[STARTUP] ⚠️ Migration check warning:', migrationError);
      // Don't crash - the server can still run if tables already exist
    }

    // E2E: no startup writes (design-asset sync, orphan closing, sweeper) — see e2e-mode.ts.
    if (!e2e) {
      startOwnMaterialJobs(); // Előfizetés F8: havi keret és a feltöltött lapok takarítása
      startBillingJobs(); // Előfizetés F3: elmaradt fizetési események és óránkénti egyeztetés; kulcs nélkül tétlen
      // Ikonkészlet (2026-10-17-websuli-ikonkeszlet): a jóváhagyott képek az adatbázisba. Háttérben fut, nem késlelteti az indulást;
      // hiba esetén a lejátszó a statikus katalógusképeket használja tovább.
      void import("./design-assets").then(({ startDesignAssetSync }) => startDesignAssetSync()).then(
        (r) => log(`[design-assets] ${r.written} kép írva, ${r.unchanged} változatlan, ${r.missing.length} hiányzó fájl`),
        (error) => logger.error("[STARTUP] A képkészlet szinkronja nem sikerült:", error),
      );
      // Spec 2026-11-03-leckeborito-auto: az új, publikált leckék automatikus borítója — csak élesben, kulccsal, napi plafonnal
      // (LESSON_COVER_DAILY_LIMIT, alap 20), LESSON_COVERS=0 vészfékkel.
      if (process.env.NODE_ENV === "production" && !isE2eMode()) void import("./lesson-covers").then(({ startLessonCoverWorker }) => {
        if (startLessonCoverWorker()) log("[lesson-covers] a leckeborító-háttérfolyamat elindult");
      }, (error) => logger.error("[STARTUP] A leckeborító-háttérfolyamat nem indult:", error));
      // Spec 2026-11-10-fejezet-kisfilmek-v2: a fejezetek kisfilmjeinek háttérgyártása — csak LESSON_CLIPS_AUTO=on és OpenRouter-kulcs
      // mellett (napi plafon: LESSON_CLIP_DAILY_LIMIT, tárkeret: LESSON_CLIP_MEDIA_MAX_MB). Vészfék: LESSON_CLIPS=0.
      if (process.env.NODE_ENV === "production" && !isE2eMode()) void Promise.all([import("./lesson-clips"), import("./lesson-clips-db"), import("./lesson-clips-providers"), import("./lesson-clips-tts")]).then(([{ startLessonClipWorker }, { dbClipStore }, { clipKeys, clipProviders, sweepStaleClipDirs, CLIP_VIDEO_MODEL_DEFAULT, CLIP_TEXT_MODEL }, { clipTtsOrder }]) => {
        const keys = clipKeys();
        if (!keys) return;
        // 2. vak kör L3: a félbemaradt munkamappák söprése csak gyártó módban, minden kör előtt (kikapcsolva nincs fájlrendszer-munka).
        const mode = startLessonClipWorker(dbClipStore, () => ({ deps: clipProviders(keys), model: keys.videoModel ?? CLIP_VIDEO_MODEL_DEFAULT, textModel: CLIP_TEXT_MODEL, maintenance: () => {
          const swept = sweepStaleClipDirs();
          if (swept) log(`[lesson-clips] ${swept} félbemaradt munkamappa törölve`);
        } }));
        if (mode === "auto") log(`[lesson-clips] a kisfilm-háttérgyártás elindult (hang: ${clipTtsOrder(keys.tts?.primary, { gemini: !!keys.gemini, openai: !!keys.openAi, elevenlabs: !!keys.elevenLabs }).join(" → ") || "tartalék"}, kép: ${keys.openAi ? "OpenAI" : "OpenRouter"})`);
      }, (error) => logger.error("[STARTUP] A kisfilm-háttérfolyamat nem indult:", error));

      // #168 — az előző folyamat halálakor árván maradt one-step futások hibára
      // zárása, hogy a kliens állapotjelzője ne ragadjon be némán.
      // #183 — ugyanez a studio_jobs sorokra: a JobMonitor a 'running' státuszt
      // 2 másodpercenként pollozza, így egy árva sor örök pollt hajtott.
      try {
        const { closeOrphanedOneStepRuns, closeOrphanedStudioJobs, startStudioJobSweeper } = await import(
          "./studio/lesson-pipeline-routes"
        );
        await closeOrphanedOneStepRuns();
        await closeOrphanedStudioJobs();
        // Spec 2026-10-05-s10: deploykor a régi példány még tartja a lízinget — annak lejárta után a futás magától folytatódik.
        startStudioJobSweeper();
        // Spec 2026-10-19-okositas-fazisjelzo: az okosítás / javítás elárvult `processing` rekordjai is (indításkor és 2 percenként).
        const { startImproveOrphanSweeper } = await import("./improve-orphans");
        startImproveOrphanSweeper();
        // Spec 2026-10-20-regi-anyag-studio-atalakitas: a régi anyagok Stúdió-leckévé alakítása (a kapcsoló a kódban).
        const { startLegacyMigration } = await import("./studio/legacy-migration");
        startLegacyMigration();
      } catch (sweepError) {
        logger.error("[STARTUP] Az árva futások/jobok zárása nem sikerült:", sweepError);
        // Nem végzetes: a poll 404-et ad az ismeretlen futásra.
      }
    }

    // PDF.js worker + standard fonts (/pdfjs/...): build assets in dist/public (served by serveStatic / Vercel) and served by
    // the Vite plugin in dev — docs/specs/2026-11-29-pdf-worker.md (the old static handler pointed at a non-existent dir).

    // Munkamenet (Passport) + minden útvonal — JM7a: egy helyen, a jogosultsági őr-tesztek ugyanezt járják be.
    const server = await mountAppRoutes(app);
    // JM2 (terv 10.3; review #452 ALACSONY-2, -7): a Socket.IO a /api/rt/io úton CSAK bekapcsolt módban csatolódik fel
    // (MP_MODE=off — az alap — mellett a szerver a mostanival azonos: nincs figyelő, a kérdésbank nincs a memóriában), és
    // SESSION_SECRET nélkül nem indul. Az inicializálás hibája nem akaszthatja meg a szerver indulását (napló, a réteg ki).
    // Fejlesztésben a Vite HMR is ezen a szerveren upgrade-el: az idegen upgrade-et a Socket.IO ott nem bonthatja.
    if (mpMode() !== "off") {
      if (!ticketSecret()) {
        logger.error("[RT] MP_MODE be van kapcsolva, de SESSION_SECRET nélkül a valós idejű réteg nem indul (kikapcsolva marad)");
      } else {
        try {
          const realtime = getRealtime();
          await realtime.attach(server, { destroyUpgrade: app.get("env") !== "development" });
          // A gyártás alatti szoba-plafonhoz a workflow-motor élő számlálója.
          void import("./workflows/engine").then(({ activeWorkflowRuns }) => realtime.setActiveRunCount(activeWorkflowRuns)).catch((err: unknown) => logger.warn("[RT] a gyártási számláló nem köthető be", err));
          log(`[RT] valós idejű réteg: ${mpMode()}`);
        } catch (err) {
          logger.error("[RT] a valós idejű réteg nem indult el (kikapcsolva marad)", err);
        }
      }
    }
    // E2E: no background jobs (they write, send e-mail or make backups).
    let stopMpLog: (() => Promise<number>) | undefined;
    const stopSkillLearningAudit = e2e ? () => {} : startSkillLearningAudit();

    if (!e2e) {
      // Phase 8: Start scheduled publishing cron job
      setupScheduledPublishing();

      // Phase 9: Start daily view summary email (runs at 20:00 daily)
      setupDailyViewSummary();
      // Napi tananyag-emlékeztető a regisztrált tanulóknak (docs/specs/2026-10-18-napi-emlekezteto.md) — E2E-ben nem (levél!)
      setupDailyReminders();
      // „Mai felfedezés” hírlevél (docs/specs/2026-10-19-mai-felfedezes-hirlevel.md) — naponta 16:00, E2E-ben nem (levél!)
      setupNewsletters();
      // Tanulói profil (docs/specs/2026-10-18-tanuloi-profil.md): a nevesített címekből tanulók (idempotens, sosem dob).
      void syncLearners();
      // S4: heti összefoglaló, inaktivitás-riasztás, 365 napos megőrzés (csak élesben)
      setupLearnerReports();

      // Phase 10: Start automatic backup system (daily + event-driven)
      startAutoBackupJob();

      // Phase 11: Start cleanup job for old applied improved files (daily at midnight)
      setupCleanupImprovedFiles();
      // P-054-J10B: a 90 napnál régebbi naplósorok; LOG_RETENTION=on nélkül csak számol (csak élesben).
      setupLogRetention(dbPool);

      // JM7a (review #445, A3): a játékos-belépőkódok takarítása (lejárt → cím törölve, 24 óra után a sor) — flagtől függetlenül.
      // K1b: a tiltás-karbantartás (kulcsrotáció-egyeztetés, megőrzés) csak élesben / PLAYER_BAN_MAINTENANCE=on mellett.
      const playerStore = createPlayerStore(dbPool);
      startPlayerCodeSweeper(() => playerStore.purgeOldCodes(), globalThis, banMaintenanceEnabled() ? playerStore.banMaintenance : null);
      // U4c: az összevont eredménylevél söprője (lejárt rész jelölt levele, kézbesítetlen pótlása) — kapcsolótól függetlenül, E2E-ben nem.
      const { startLessonResultSweeper } = await import("./lesson-result-sweeper");
      startLessonResultSweeper();
      // P-018: a többjátékos hibanapló percenként egy UPSERT-tel ír az error_logs táblába (E2E-ben nem; megőrzés: P-054 J10B).
      const { mpErrorLog, pgMpErrorWriter } = await import("./realtime/mp-error-log");
      mpErrorLog.setWriter(pgMpErrorWriter(dbPool));
      const mpTimer = setInterval(() => void mpErrorLog.flush(), 60_000);
      mpTimer.unref();
      stopMpLog = () => {
        clearInterval(mpTimer);
        return mpErrorLog.flushOrThrow();
      };
      // EMAIL-FELBESZAKADT-DEPLOY: adopt the abandoned-quiz snapshots handed off by a stopping instance (RESULT_PARTIAL_EMAIL=on only).
      const { resultPartialEmailEnabled, startPartialHandoffPoller } = await import("./lesson-result-email");
      if (resultPartialEmailEnabled()) startPartialHandoffPoller();
      // Adventi naptár (terv E23, 16.6; végrehajtás S6): a régi névtelen / előnézeti sorok és a korábbi évadok értesítő-foglalásainak
      // takarítása induláskor és 24 óránként — a kapcsolótól függetlenül, E2E-ben nem.
      const adventStore = createAdventStore(dbPool);
      startAdventSweeper({
        sweep: (now, season) => adventStore.sweep(now, season),
        // S5 (terv 18.1; S5/S6 1. vak L1): a szülői levelek tartós pótlása (leállás / részleges siker után; lezárt évadban a levél
        // nélküli, megkezdett tanulói sorok) — csak bekapcsolt naptárnál.
        resumeMail: async (now) => (adventEnabled() ? deliverAdventMail(adventStore, adventNow(now)) : 0),
      });
      if (banMaintenanceEnabled() && !process.env.PLAYER_BAN_KEY) {
        logger.info("[PLAYER] PLAYER_BAN_KEY nincs beállítva — a törölt fiókok tiltás-ujjlenyomata a SESSION_SECRET-ből levezetett kulccsal készül (rotációja ezeket érvényteleníti)");
      }
    }

    // Express error handler (4 params required for Express to identify it as error middleware)
    app.use((err: Error & { status?: number; statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => {
      const status = err.status || err.statusCode || 500;
      const message = err.message || "Internal Server Error";

      // Log error details for debugging
      logger.error("Error handler:", {
        status,
        message: err.message,
        stack: err.stack,
        url: _req.url,
        method: _req.method,
        timestamp: new Date().toISOString(),
      });

      // Send response but DO NOT throw error after responding
      res.status(status).json({ message });
    });

    // importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    if (app.get("env") === "development") {
      await setupVite(app, server);
    } else {
      serveStatic(app);
    }

    // ALWAYS serve the app on the port specified in the environment variable PORT
    // Other ports are firewalled. Default to 5000 if not specified.
    // this serves both the API and the client.
    // It is the only port that is not firewalled.
    const port = parseInt(process.env.PORT || "5000", 10);

    // Configure server options - bind to all interfaces for Autoscale
    // NOTE: Do NOT use reusePort - it's not compatible with Autoscale deployments
    server.listen(port, "0.0.0.0", () => {
      log(`serving on port ${port}`);
    });

    // Graceful shutdown handler — Spec 2026-10-19-eroforras-s1 + review #324: a futó gyártás / javítás / okosítás kivárása AZONNAL indul
    // (nem a nyitott kérések lezárása után), az ütemezett feladatok leállnak, és a 295 s-os keretből marad idő a mentésre és a pool zárására.
    // A Render maxShutdownDelaySeconds = 300 (beállítva 2026-10-19).
    let shuttingDown = false;
    const gracefulShutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      stopSkillLearningAudit();
      log(`${signal} received. Starting graceful shutdown...`);
      const shutdownStartedAt = Date.now();
      const force = setTimeout(() => {
        logger.error("Could not close connections in time, forcefully shutting down");
        process.exit(1);
      }, 295_000);
      force.unref();
      try {
        const cron = (await import("node-cron")).default;
        for (const task of cron.getTasks().values()) task.stop();
      } catch (err) { logger.warn("Scheduled jobs could not be stopped", err); }
      // Spec 2026-10-20-regi-anyag-studio-atalakitas (review #349): a régi anyagok sora sem indít új gyártást a leálló példányon.
      try { (await import("./studio/legacy-migration")).stopLegacyMigration(); } catch (err) { logger.warn("A régi anyagok sora nem állítható le", err); }
      // Vak kör L5: a kisfilmworker sem indít új kört / fejezetet; a futó kört a pool lezárása előtt korlátos ideig kivárjuk (lent).
      const clipsStopped = import("./lesson-clips").then(({ stopLessonClipWorker }) => stopLessonClipWorker(60_000)).catch((err: unknown) => logger.warn("A kisfilmworker nem állítható le", err));
      // JM2 (terv 10.8; orkesztrátori döntés, review #452): a valós idejű réteg RÖVID, rendezett lezárása — új szoba /
      // belépés azonnal tiltva, a futó meccsek azonnal lezárulnak a pillanatnyi állással (részeredmény, „a szerver frissül”);
      // ha volt szoba, a server.close() a legfeljebb MP_DRAIN_WINDOW_MS (alap 2,5 s) üzenet-ablak után jön, különben
      // (MP_MODE=off — az alap — / nincs szoba) azonnal, a mostani sorrendben. Új kapcsolatot nem fogadunk; a nyitott
      // kérések közben lefuthatnak.
      const { drained: realtimeDrained } = beginRealtimeShutdown(getRealtime(), server, {
        windowMs: drainWindowMsFromEnv(),
        onHttpClosed: () => log("HTTP server closed"),
      });
      try {
        const { activeWorkflowRuns, waitForActiveRuns } = await import("./workflows/engine");
        if (activeWorkflowRuns() > 0) {
          log(`Waiting for ${activeWorkflowRuns()} active workflow run(s) before shutdown (max 270 s)...`);
          const left = await waitForActiveRuns(270_000);
          log(left ? `${left} run(s) still active after 270 s — shutting down` : "All workflow runs finished");
          // A futás utáni hívói takarítás (hibaállapot mentése, claim felengedése) még a poolt használja.
          await new Promise((resolve) => setTimeout(resolve, 3_000));
        }
        await realtimeDrained;
        // B6 / R33 (docs/specs/2026-11-25-eredmeny-email-b6.md): a pool lezárása előtti ürítések PÁRHUZAMOSAN, mindegyik a saját
        // korlátja és a kényszerleállításig hátralévő idő (10 s tartalékkal) közül a kisebbikig: a régi anyagok összevont eredményei
        // (spec 2026-10-18-regi-anyag-eredmeny-azonnal, max 10 s), a függő új-lecke értesítők (review #365, max 15 s) és az
        // eredménylevelek — várakozó / halasztott / küldés alatt álló, B6 R14 + R41 — (max 15 s). Egyik hibája sem akasztja meg a többit.
        const flushBudgetMs = shutdownStartedAt + 295_000 - 10_000 - Date.now();
        await runShutdownFlushes([
          ...(stopMpLog ? [{ name: "mp-errors", maxMs: 5_000, run: stopMpLog }] : []),
          { name: "material-results", maxMs: 10_000, run: () => flushPendingMaterialResults() },
          { name: "new-lesson-notifications", maxMs: 15_000, run: async () => (await import("./daily-reminder")).pendingNewLessonNotifications() },
          { name: "lesson-results", maxMs: 15_000, run: async () => (await import("./lesson-result-email")).flushLessonResults(Math.min(15_000, flushBudgetMs)) },
        ], flushBudgetMs, (name, err) => logger.warn(`Shutdown flush failed: ${name}`, err));
        // Vak kör L5 + 2. vak kör L2: a futó kisfilmkör (legfeljebb 60 s, a fenti várakozással párhuzamosan telt); ami ezután is fut,
        // annak MINDEN szolgáltatói várakozása, letöltése és ffmpeg-gyereke megszakad (a fejezet nem kap hibás sort), majd a kör — és
        // vele az advisory lock DB-kapcsolata — lezárulására rövid várakozás, még a pool lezárása előtt.
        await clipsStopped;
        try {
          (await import("./lesson-clips-providers")).abortClipTranscodes();
          await (await import("./lesson-clips")).stopLessonClipWorker(10_000);
        } catch (err) { logger.warn("A kisfilm-átkódolások nem állíthatók le", err); }
        await dbPool.end();
        log("Database pool closed");
        log("Graceful shutdown completed");
        process.exit(0);
      } catch (err) {
        logger.error("Error during shutdown:", err);
        process.exit(1);
      }
    };

    // Listen for shutdown signals
    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  } catch (error) {
    logger.error("FATAL: Failed to start server");
    logger.error("Error details:", error);
    if (error instanceof Error) {
      logger.error("Stack trace:", error.stack);
    }

    // Log environment info for debugging
    logger.error("Environment check:");
    logger.error("- NODE_ENV:", process.env.NODE_ENV);
    logger.error("- PORT:", process.env.PORT);
    logger.error("- DATABASE_URL exists:", !!process.env.DATABASE_URL);
    logger.error("- SESSION_SECRET exists:", !!process.env.SESSION_SECRET);
    logger.error("- ADMIN_EMAIL exists:", !!process.env.ADMIN_EMAIL);

    process.exit(1);
  }
})();
