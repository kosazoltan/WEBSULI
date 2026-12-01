import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from "@shared/schema";
import { logger } from "./lib/logger";
import { attachPoolErrorHandler } from "./lib/pool-error-handler";
import { assertE2eDatabaseUrl, isE2eMode } from "./lib/e2e-mode";

const { Pool } = pg;

// Select database URL based on environment with fallback
const isDevelopment = process.env.NODE_ENV === 'development';

let DATABASE_URL: string;

// Determine which database URL to use
if (isDevelopment && process.env.DEV_DATABASE_URL) {
  DATABASE_URL = process.env.DEV_DATABASE_URL;
} else if (process.env.DATABASE_URL) {
  DATABASE_URL = process.env.DATABASE_URL;
} else {
  // Warn but don't crash immediately, let the pool try to connect
  logger.warn('DATABASE_URL environment variable is not set. Database connection will fail.');
  DATABASE_URL = "postgres://postgres:postgres@localhost:5432/websuli"; // Default fallback
}

// docs/specs/2026-10-17-e2e-eldobhato-adatbazis.md: in e2e mode refuse to start before any pool exists unless the
// database is a literal loopback address (the disposable test container), never production.
if (isE2eMode()) {
  assertE2eDatabaseUrl(DATABASE_URL);
  // Review #296: a migrációs futtató a process.env.DATABASE_URL-t használja (fejlesztői módban a DEV_DATABASE_URL mellett is) —
  // e2e-ben az is csak loopback lehet, különben egy örökölt éles URL-en migrálna.
  if (process.env.DATABASE_URL) assertE2eDatabaseUrl(process.env.DATABASE_URL);
}

// Create PG Pool with proper configuration
// SSL: Auto-detect Neon/Render/Supabase URLs OR sslmode= param in connection string
const requiresSSL = DATABASE_URL.includes('neon.tech') || DATABASE_URL.includes('render.com') || DATABASE_URL.includes('supabase') || DATABASE_URL.includes('sslmode=');

/** A kapcsolat SSL-beállítása (a kisfilm-zár külön, közvetlen kapcsolata is ezt használja — K5c). */
export function dbSslOptions(): pg.ClientConfig {
  return requiresSSL ? { ssl: { rejectUnauthorized: process.env.NODE_ENV === 'production', ...(process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT } : {}) } } : {};
}
/** A használt adatbázis-cím (a kisfilm-zár közvetlen címének alapja). */
export const dbUrl = (): string => DATABASE_URL;

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10, // Reduced for Neon free tier (max ~100 connections shared across all clients)
  idleTimeoutMillis: 30000, // Close idle connections after 30 seconds
  connectionTimeoutMillis: 10000, // 10s timeout — Neon cold start can take 3-5s
  // B3: SSL certificate validation — enabled in production, relaxed in dev (self-signed certs)
  ...(requiresSSL && {
    ssl: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
      ...(process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT } : {}),
    }
  }),
});

// Spec 2026-11-01-db-pool-error-crash: an idle client's dropped connection must not crash the server (exit 1).
attachPoolErrorHandler(pool, (msg) => logger.error(msg));

// Test connection on startup with retry for Neon cold starts
async function testConnectionWithRetry(maxRetries = 3, delayMs = 2000): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const client = await pool.connect();
      logger.info(`[DB] ✅ Database connected successfully (${isDevelopment ? 'DEV' : 'PRODUCTION'})`);
      client.release();
      return;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isLastAttempt = attempt === maxRetries;
      if (isLastAttempt) {
        logger.error(`[DB] ❌ Database connection failed after ${maxRetries} attempts:`, errMsg);
        logger.error(`[DB] 🔧 Ellenőrizd: DATABASE_URL helyesen van-e beállítva a Render environment variables-ban`);
        logger.error(`[DB] 🔧 Neon console: https://console.neon.tech — endpoint aktív-e?`);
      } else {
        logger.warn(`[DB] ⚠️ Connection attempt ${attempt}/${maxRetries} failed: ${errMsg} — retrying in ${delayMs}ms...`);
        await new Promise(resolve => setTimeout(resolve, delayMs));
        delayMs *= 2; // Exponential backoff
      }
    }
  }
}

testConnectionWithRetry();

// Create Drizzle instance
export const db = drizzle(pool, { schema });

// Export helper for other modules if they need the pool
export const dbPool = pool;
