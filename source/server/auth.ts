import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import express, { Express, RequestHandler } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { storage } from "./storage";
import { dbPool } from "./db";
import { User } from "@shared/schema";
import { enforceOriginAllowlist } from "./lib/origin-guard";
import { sanitizeReturnTo, resolvePostLoginRedirect } from "./lib/return-to";
import { logger } from "./lib/logger";
import { maskEmail } from "./lib/mask-email";
import { verifyPassword } from "./lib/password-check";

import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { isPlayerState, registerPlayerGoogle } from "./player/google";
import { createPlayerAccountStore } from "./player/account-store";
import { adminPolicy, configureAdminAccess, isAdminUser, normalizeAdminEmail, prepareAdminAccess, reportAdminAccessStatus } from "./lib/admin-access";
import { AdminStateStore } from "./lib/admin-oauth-state";

type GoogleProfileLike = {
    id: string;
    emails?: { value: string; verified?: boolean | string }[];
    name?: { givenName?: string; familyName?: string };
    photos?: { value: string }[];
};
type GoogleVerifyDone = (err: Error | null, user?: Express.User | false) => void;
type GoogleUserStore = Pick<typeof storage, "getUserByEmail" | "upsertUser">;

/**
 * JM7a (G11 / D12): a Google-profil e-mailje csak akkor köthető meglévő fiókhoz (e-mail-egyezés — storage.upsertUser), és
 * csak akkor hozhat létre új `users` sort, ha a Google MEGERŐSÍTETTNEK jelöli (`email_verified` → `profile.emails[0].verified`).
 * Megerősítetlen címmel egy idegen Google-fiók átvehetné a meglévő (akár admin) fiókot — ezért ilyenkor nincs belépés.
 * JM7c-1 (terv 10.4a): új sor `is_admin` jelzőt CSAK az admin-engedélylistán lévő címmel kap (`adminEmails`, alapból az
 * `adminPolicy()` listája: ADMIN_ALLOWLIST → ADMIN_EMAIL). A tényleges admin-jogot ettől függetlenül minden kérésnél az
 * `isAdminUser` képlet dönti el (jelző ÉS lista ÉS nem tiltott).
 */
export function createGoogleVerify(
    store: GoogleUserStore,
    adminEmails: () => string | readonly string[] | undefined = () => [...adminPolicy().emails],
) {
    return async (profile: GoogleProfileLike, done: GoogleVerifyDone): Promise<void> => {
        try {
            const primary = profile.emails?.[0];
            const email = primary?.value;
            logger.info(`[AUTH] Google login attempt for ${maskEmail(email)}`);

            if (!email) {
                return done(new Error("No email found in Google profile"));
            }
            if (primary?.verified !== true && primary?.verified !== "true") {
                logger.warn(`[AUTH] Google login refused: unverified e-mail ${maskEmail(email)}`);
                return done(null, false);
            }

            // Check if user already exists to preserve their admin status
            const existingUser = await store.getUserByEmail(email);
            const allowlist = adminEmails();
            // Review #462 A1: a közös normalizálás (nem ASCII / hibás cím → null, soha nem egyezik).
            const normalized = normalizeAdminEmail(email);
            const listed = normalized !== null && (typeof allowlist === "string" ? [allowlist] : allowlist ?? [])
                .some((a) => normalizeAdminEmail(a) === normalized);

            // Upsert user with Google ID
            const user = await store.upsertUser({
                googleId: profile.id,
                email: email,
                firstName: profile.name?.givenName || '',
                lastName: profile.name?.familyName || '',
                profileImageUrl: profile.photos?.[0]?.value,
                // A meglévő sor jelzője változatlan (a jogot az isAdminUser képlet dönti el); új sor csak listás címmel kap jelzőt.
                isAdmin: existingUser ? existingUser.isAdmin : listed
            });

            return done(null, user);
        } catch (err) {
            logger.error(`[AUTH] Error during Google authentication:`, err);
            return done(err as Error);
        }
    };
}

const googleVerify = createGoogleVerify(storage);

export function setupAuth(app: Express) {
    const sessionSecret = process.env.SESSION_SECRET;
    const googleClientId = process.env.GOOGLE_CLIENT_ID;
    const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
    // Determine the base URL dynamically or fallback to localhost
    const baseUrl = process.env.BASE_URL || 'http://localhost:5000';


    if (!sessionSecret) {
        throw new Error("SESSION_SECRET must be set");
    }

    // Determine if we're in production (HTTPS) environment
    const isProduction = process.env.NODE_ENV === 'production';

    // NOTE: trust proxy is already set in index.ts (line 223)

    // ✅ GYÖKÉROK JAVÍTÁS: PostgreSQL session store
    // Régi: MemoryStore → Render restart = MINDEN session törlődik → user kijelentkezik
    // Új: connect-pg-simple → session az adatbázisban marad → Render restart után is bejelentkezve
    const PgSession = connectPgSimple(session);

    app.use(session({
        store: new PgSession({
            pool: dbPool,
            tableName: 'session',
            createTableIfMissing: true, // Auto-create session table
            // Spec 2026-10-19-eroforras-s1: 6 óránként (korábban 15 percenként — 82 ezer teljes táblaolvasás a `session`-ön).
            pruneSessionInterval: 60 * 60 * 6,
        }),
        secret: sessionSecret,
        resave: false,
        saveUninitialized: false,
        // CRITICAL: Proper cookie settings for Google OAuth
        cookie: {
            // SECURITY: secure=true in production (HTTPS now configured on Nginx)
            // Nginx redirects HTTP->HTTPS so all production traffic is HTTPS
            secure: isProduction,
            // Session duration: 24 hours
            maxAge: 1000 * 60 * 60 * 24,
            // CRITICAL for Google OAuth: 'lax' allows cookie to be sent on redirect from Google
            // 'strict' would block the cookie on the OAuth callback redirect
            sameSite: 'lax',
            // SECURITY: httpOnly prevents JavaScript access to session cookie
            httpOnly: true,
        },
        // CRITICAL: Required when behind a reverse proxy (Nginx, Hostinger)
        // This ensures session works correctly with X-Forwarded-Proto header
        proxy: isProduction,
    }));

    app.use(passport.initialize());
    app.use(passport.session());

    // JM7c-1: a kizárás elleni őr a meglévő adminokat innen kérdezi le; induláskor maszkolt állapotjelentés a naplóba.
    configureAdminAccess(dbPool);
    void reportAdminAccessStatus();

    passport.use(new LocalStrategy({ usernameField: 'email', passwordField: 'password' }, async (email, password, done) => {
        try {
            logger.info(`[AUTH] Login attempt for ${maskEmail(email)}`);
            const user = await storage.getUserByEmail(email);

            // SEC-07: the same bcrypt work for an unknown e-mail / password-less account (no timing enumeration).
            const isValid = await verifyPassword(password, user?.password);
            if (!user || !user.password) {
                logger.info(`[AUTH] User not found or no password`);
                return done(null, false, { message: "Hibás email vagy jelszó" });
            }
            if (!isValid) {
                logger.info(`[AUTH] Invalid password`);
                return done(null, false, { message: "Hibás email vagy jelszó" });
            }

            logger.info(`[AUTH] Login success for ${maskEmail(email)}`);
            return done(null, user);
        } catch (err) {
            logger.error(`[AUTH] Error during authentication:`, err);
            return done(err);
        }
    }));

    if (googleClientId && googleClientSecret) {
        logger.info('[AUTH] Setting up Google OAuth Strategy...');
        logger.info(`[AUTH] Callback URL: ${baseUrl}/auth/google/callback`);

        // JM7c-1 (review #449 K3): login-CSRF ellen `state` + PKCE, a játékos-út mintájára (`a.` előtag, munkamenethez kötött,
        // egyszer használható, lejáró rekord — server/lib/admin-oauth-state.ts).
        passport.use(new GoogleStrategy({
            clientID: googleClientId,
            clientSecret: googleClientSecret,
            callbackURL: `${baseUrl}/auth/google/callback`,
            scope: ['profile', 'email'],
            state: true,
            pkce: true,
            store: new AdminStateStore() as never,
        }, (accessToken, refreshToken, profile, done) => googleVerify(profile, done)));

        // Google Auth Routes
        // LS-0a: the caller may ask to be returned to a specific page after login
        // (a pupil starting from /games or a lesson). Only same-origin relative paths
        // are stored; anything else is dropped and the default destination applies.
        // JM7b (G11 / D12): a játékos KÜLÖN Google-útja — saját stratégianév, `state` + PKCE, csak player_accounts;
        // ugyanaz a callback URL (a Google-konzolban nincs teendő). A visszahívás a `state` szerint ágazik el (review #449 A1):
        // a játékos-ág csak `p.` előtagú state-et fogad, és azt a munkamenetben state-enként tárolt rekorddal veti össze.
        const playerGoogleCallback = registerPlayerGoogle(app, {
            clientID: googleClientId,
            clientSecret: googleClientSecret,
            callbackURL: `${baseUrl}/auth/google/callback`,
            store: createPlayerAccountStore(dbPool),
        });

        app.get('/auth/google', (req, res, next) => {
            const requested = sanitizeReturnTo(req.query.returnTo);
            if (requested) req.session.oauthReturnTo = requested;
            else delete req.session.oauthReturnTo;
            passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
        });

        // AUDIT 2026-09-01: session-fixation védelem a Google-belépésen is (a lokális login
        // már regenerál): egy előre beültetett session-id ne maradjon érvényes belépés után.
        app.get('/auth/google/callback', (req, res, next) => {
            // JM7b: a játékos-út visszahívása — csak játékos-munkamenet, req.login nélkül (server/player/google.ts).
            if (isPlayerState(req.query.state)) return playerGoogleCallback(req, res, next);
            // JM7c-1: minden más az admin-ágra megy, ahol az AdminStateStore csak a munkamenetben tárolt `a.` rekordot fogadja el;
            // hiányzó (pl. a telepítéskor folyamatban lévő belépés) / hamis / idegen `state` → belépés nélkül, érthető üzenettel.
            passport.authenticate('google',(err: Error | null, user: Express.User | false) => {
                // Google-oldali hiba (pl. tokencsere: újratöltött / lejárt kód) → ne hibaoldal, hanem újrapróba.
                if (err) {
                    // Csak a hiba fajtája kerül a naplóba (az üzenet adatbázis-hibánál személyes adatot is tartalmazhatna).
                    // Review #462 A2: a `code` a visszahívás `?error=` paraméteréből jöhet — csak rövid, szűrt azonosító kerül ki.
                    const rawCode = String((err as { code?: unknown }).code ?? "");
                    const code = /^[A-Za-z0-9_]{1,40}$/.test(rawCode) ? rawCode : rawCode ? "egyeb" : "";
                    logger.warn(`[AUTH] Google callback error: ${/^[A-Za-z0-9_]{1,40}$/.test(err.name) ? err.name : "Error"}${code ? ` (${code})` : ""}`);
                    return res.redirect('/login?hiba=google');
                }
                if (!user) return res.redirect('/login?hiba=google');
                // LS-0a: read the stored path BEFORE regenerate() — regenerating the session
                // discards its contents, so reading it afterwards always yields undefined.
                const storedReturnTo = sanitizeReturnTo(req.session.oauthReturnTo);
                req.session.regenerate((regenErr) => {
                    if (regenErr) return next(regenErr);
                    req.login(user, (loginErr) => {
                        if (loginErr) return next(loginErr);
                        logger.info('[AUTH] Google auth successful, redirecting...');
                        prepareAdminAccess(user).then(() => res.redirect(resolvePostLoginRedirect({
                            isAdmin: isAdminUser(user),
                            stored: storedReturnTo,
                        })), next);
                    });
                });
            })(req, res, next);
        });
    } else {
        logger.warn('[AUTH] GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET missing. Google Auth disabled.');
    }

    passport.serializeUser((user: Express.User, done) => {
        done(null, user.id);
    });

    passport.deserializeUser(async (id: string, done) => {
        try {
            const user = await storage.getUser(id);
            // B1: Ban enforcement — reject banned users on every request
            if (user && (user as unknown as { isBanned?: boolean }).isBanned) {
                return done(null, false);
            }
            if (user) {
                // JM7c-1: az admin-jog minden kérésnél újraszámolva (jelző ÉS engedélylista ÉS nem tiltott). A `req.user.isAdmin`
                // mező a SZÁMOLT értéket kapja (mélységi védelem: egy közvetlen olvasás sem láthatja a nyers jelzőt).
                await prepareAdminAccess(user);
                user.isAdmin = isAdminUser(user);
            }
            done(null, user);
        } catch (err) {
            done(err);
        }
    });

    // Login route handling text/plain for robustness
    // AUDIT 2026-09-01: az Origin/Referer allowlist-őr közvetlenül a route-on. A routes.ts
    // globális app.use()-őre KÉSŐBB regisztrálódik, mint ezek a handlerek, ezért oda a
    // login/logout kérés soha nem jutott el (login-CSRF / kényszerített kijelentkezés).
    app.post("/api/login", enforceOriginAllowlist, express.text(), (req, res, next) => {
        // Manual parsing if body is string (text/plain workaround)
        if (typeof req.body === 'string') {
            try {
                req.body = JSON.parse(req.body);
            } catch (e) {
                logger.error("[AUTH] JSON parse error:", e);
            }
        }

        if (!req.body.email || !req.body.password) {
            return res.status(400).json({ message: "Email és jelszó kötelező" });
        }

        // Sanitize null bytes that cause PostgreSQL errors
        if (typeof req.body.email === 'string') {
            req.body.email = req.body.email.replace(/\0/g, '');
        }
        if (typeof req.body.password === 'string') {
            req.body.password = req.body.password.replace(/\0/g, '');
        }

        passport.authenticate("local", (err: Error | null, user: User, info: { message?: string }) => {
            if (err) return next(err);
            if (!user) return res.status(401).json({ message: info?.message || "Authentication failed" });
            // B1: Ban enforcement — reject banned users at login
            if ((user as unknown as { isBanned?: boolean }).isBanned) {
                return res.status(403).json({ message: "Account banned" });
            }
            // B2: Session-fixation fix — regenerate session ID before login
            req.session.regenerate((regenErr) => {
                if (regenErr) return next(regenErr);
                req.login(user, (err) => {
                    if (err) return next(err);
                    // SECURITY: Strip password hash before sending to client
                    const { password: _, ...safeUser } = user;
                    // JM7c-1: a válasz `isAdmin` mezője a számolt jog (a kliens ebből választ célt: /admin vagy /games).
                    prepareAdminAccess(user).then(() => res.json({ ...safeUser, isAdmin: isAdminUser(user) }), next);
                });
            });
        })(req, res, next);
    });

    app.post("/api/logout", enforceOriginAllowlist, (req, res, next) => {
        req.logout((err) => {
            if (err) return next(err);
            // SECURITY: req.logout() only clears req.user — the session row and its cookie
            // survive, so a stolen or fixated session id stays usable after "logging out".
            // Destroy the server-side session and drop the cookie as well.
            req.session.destroy((destroyErr) => {
                if (destroyErr) return next(destroyErr);
                res.clearCookie("connect.sid", {
                    httpOnly: true,
                    secure: isProduction,
                    sameSite: "lax",
                });
                res.sendStatus(200);
            });
        });
    });

    // NOTE: /api/auth/user is now handled in routes.ts to ensure
    // isAdmin is always fetched fresh from database (not stale session data)
}

// Middleware: Require authentication
export const isAuthenticated: RequestHandler = (req, res, next) => {
    if (req.isAuthenticated()) {
        return next();
    }
    res.status(401).json({ message: "Unauthorized" });
};

// Middleware: Require admin authentication
export const isAuthenticatedAdmin: RequestHandler = (req, res, next) => {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ message: "Unauthorized" });
    }
    // JM7c-1: az egyetlen admin-képlet (jelző ÉS engedélylista ÉS nem tiltott) — server/lib/admin-access.ts.
    if (!isAdminUser(req.user)) {
        return res.status(403).json({ message: "Forbidden - Admin access required" });
    }
    next();
};
