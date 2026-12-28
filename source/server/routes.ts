import { withLessonTypography } from "../shared/lesson-typography";
import { TAP_CONTENT_TYPE } from "../shared/tap-lesson";
import { isAutomatedUserAgent } from "./lib/automated-agent";
import { registerLessonFontAssets } from "./lesson-font-assets";
import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { gunzipSync } from "node:zlib";
import express from "express";
import { csrfSync } from "csrf-sync";
import { publicMaterial, storage } from "./storage";
import { registerAdminUserRoutes } from "./admin-users";
import { buildDatabaseInfo } from "./admin-db-info";
import { insertHtmlFileSchema, insertMaterialCommentSchema, type User, type HtmlFile } from "@shared/schema";
import { fromError } from "zod-validation-error";
import { z } from "zod";
import { sendNewMaterialNotification, isResendConfigured, sendAdminNotification, sendPrivateEmail, resolveAppBaseUrl } from "./resend";
import { learnerLinkSecret } from "./lib/learner-token";
import { adventNow } from "../shared/advent/calendar";
import { sendNewMaterialNotification as sendPushNewMaterial } from "./pushNotifications";
import { getAllAudioBase64 } from "google-tts-api";
import { parseAudioRange, parseTtsAudioQuery, TtsAudioCache, TTS_AUDIO_CACHE_CONTROL, TTS_AUDIO_CDN_CACHE_CONTROL } from "../shared/speech-fallback";

import { eq, sql, and, or, ilike, desc, inArray } from "drizzle-orm";
import { htmlFiles, users, materialComments, learners } from "@shared/schema";
import { NEWSLETTER_LIMITS, normalizeInterests } from "@shared/newsletter";
import { sanitizeText, sanitizeEmail } from "./utils/sanitize";
// Admin authentication with hardcoded admin emails
import { isAuthenticated, isAuthenticatedAdmin } from "./auth";
import { isAdminUser, prepareAdminAccess } from "./lib/admin-access";
import * as gameScoreService from "./gameScoreService";
import * as gameQuizBankService from "./gameQuizBankService";
import { etagMatches, QUIZ_BANK_CLASSROOM_RE } from "./lib/conditional-get";
import { generateMaterialQuiz, QuizMaterialNotFound } from "./gameQuizGeneratorService";
// checkIsAdmin import removed

import { db, dbPool } from "./db";
import { acquireSessionLock } from "./db-advisory-lock";
import { getMaterialPreviewUrl, getBaseUrl } from "./utils/config";
import { triggerEventBackup } from "./autoBackup";
import { getHtmlFilesCache } from "./cache/HtmlFilesCache";
import { MATERIAL_ID_PATTERN, MaterialClassroomError, setMaterialClassroom, setMaterialClassroomTx } from "./material-classroom";
import { setMaterialSubjectOverride } from "./material-subject";
import { registerMaterialSubjectRoutes } from "./material-subject-routes";
import { enforceOriginAllowlist } from "./lib/origin-guard";
import { logger } from "./lib/logger";
import rateLimit from "express-rate-limit";
import { clientIpKey, clientIpKeyGenerator } from "./lib/client-ip";
import { asyncRoute } from "./lib/async-route";
import { normalizeMaterialResult, buildMaterialResultEmail, materialResultDedupKey, deliverToRecipients, ResultCoalescer, percentOf, withLearnerSubject, type MaterialResultPayload } from "./lib/material-result";
import { FAMILY_LOG_RECIPIENT, familyMailFooter, resultRecipientsFor } from "./result-recipients";
import { learnerStreak, learnerTokenFor, recordLearnerActivity, resolveLearner, rotateLearnerToken, syncLearners, type ResolvedLearner } from "./learners";
import { buildLearnerReports, runWeeklySummary, sendPairingGuides } from "./learner-reports";
import { withCurriculum } from "./curriculum";
import { loadCurriculumContent, loadStoredSubjects } from "./curriculum/load";
import { MATERIAL_CAPTURE_SCRIPT, rewriteLocationAssignments, withLearnerScript } from "./lib/material-capture";
import { SPEECH_BRIDGE_SCRIPT } from "./lib/speech-bridge";
import { lessonResultsRouter, resultPartialEmailEnabled } from "./lesson-result-email";
import { resultCombinedEmailEnabled } from "./lesson-result-combine";
import { createAdventRouter } from "./advent/routes";
import { createAdventStore } from "./advent/store";
import { createAdventPreviewRouter } from "./advent/preview";
import { createAdventMailReportRouter } from "./advent/mail-report";
import { announceAdvent, type AnnounceDeps } from "./advent/announce";
import { adventAnnounceSender } from "./advent/announce-sender";
import { sendAdventResult } from "./advent/result-email";
import { adventClock, adventEnabled } from "./advent/clock";
import { defaultAdventIdentityDeps, resolveAdventSubject } from "./advent/identity";
import { SERVER_GRADE_BANK } from "./realtime/question-provider";
import { CHRISTMAS_ITEMS } from "../shared/advent/christmasBank/index";

import { isOpenRouterConfigured } from "./ai/OpenRouterProvider";
import { studioRouter } from "./studio/routes";
import { lessonPipelineRouter, startOneStepRun } from "./studio/lesson-pipeline-routes";
import { webResearchRouter } from "./studio/web-research-routes";
import { workflowRouter } from "./workflows/routes";
import { applyTrackedImprovement } from "./workflows/apply";
import { lessonPublicRouter } from "./studio/lesson-routes";
import { registerLessonClipMedia } from "./lesson-clip-media";
import { loadClipMedia } from "./lesson-clips-db";
import { registerLessonTtsAudio } from "./tts/audio-routes";
import { ttsAudioStore } from "./tts/audio-store";
import { createArbiterRouter } from "./arbiter/routes";
import { catalogAdminRouter } from "./catalog/admin-routes";
import { subjectMemoryAdminRouter } from "./memory/admin-routes";
import { createPlayerRouter, defaultPlayerMailer } from "./player/auth-routes";
import { createPlayerStore } from "./player/store";
import { createPlayerAccountStore } from "./player/account-store";
import { createPlayerAccountRouter } from "./player/account-routes";
import { createChildPairRouter, createFamilyRouter } from "./player/family-routes";
import { createFamilyStore } from "./player/family-store";
import { createPlayerAdminRouter } from "./player/admin-routes";
import { playerLinkBaseUrl } from "./player/email-template";
import { playerAccountsEnabled } from "./player/require-player";
import { getPlayerSessionId } from "./player/session";
import { registerTrackRoutes } from "./tracks-routes";
import { trackOption } from "@shared/tracks";
import { getRealtime } from "./realtime";
import { mpSummaryHandler } from "./routes/mp-error";
import { mpErrorLog, mpErrorSummary } from "./realtime/mp-error-log";
import { createRtRouter } from "./routes/rt";
import { ViewDedup } from "./lib/view-dedup";
import { maskEmail } from "./lib/mask-email";
import { createSubscribeEmailHandler } from "./subscribe-email";
import { createSubscribeConfirm, subscribeConfirmEnabled } from "./subscribe-confirm";
import { createGameScoreUserLimiter } from "./lib/game-score-limits";
import { ScoreRunDedup } from "./lib/score-run-dedup";
import { getMaterialOrigin } from "./utils/config";
import { prependWebLessonQualityNotice, qualityNoticeFor } from "./lib/web-lesson-quality-notice";

// BACKLOG T2: /dev/:id megtekintés-dedup (ip|materialId, 1 óra)
const materialViewDedup = new ViewDedup();
// Tanulói profil (S2): tanuló + anyag megtekintése óránként egyszer, minden útvonalon (/dev/:id, Stúdió-lecke, PDF) közösen.
const learnerViewDedup = new ViewDedup();
import { validatePushEndpoint, validatePushKeys } from "./lib/push-endpoint";
import { vapidSubject } from "./lib/vapid-subject";
import { normalizeFingerprint, normalizeMaterialIdBatch } from "./lib/public-input";
import { hasHtmlLessonData } from "../shared/lesson-html-data";
import { extractClassroomFromTitle } from "@shared/classrooms";
import { allowViewportZoom } from "./material-viewport";
import { deliverPush } from "./push-delivery";
import { contentPaywallEnabled, freeContentOnly, mayOpenPaid } from "./billing/gate";
import { LEGAL_DOCUMENTS } from "@shared/legal";
import { mailSwitchedOff, noticeMail, registerUnsubscribe } from "./email/unsubscribe";
import { registerOwnMaterialAdmin } from "./own-materials/admin";
import { createLearnerOwnMaterialRouter, createOwnMaterialRouter } from "./own-materials/routes";
import { mailClosed, notifySubmitted, ownMaterialStore } from "./own-materials/runtime";
import { FAMILY_GUARDED_PATHS, FAMILY_TICKET_PATHS, familyMaterialGuard, familyTicketGuard, mayReadLesson } from "./own-materials/visibility";
import { issueTicket, verifyTicket } from "./billing/ticket";
import { billingEnabled } from "./billing/config";
import { registerDocumentAdmin } from "./billing/document-admin";
import { registerMaterialAccess } from "./billing/material-access";
import { registerReadinessAdmin } from "./billing/readiness";
import { registerWithdrawalAdmin } from "./billing/withdrawal-admin";
import { createBillingRouter } from "./billing/routes";
import { billingService, billingStore, cancelOrphanBilling, documentRunner, documentStore, invoicingReady, stripeReader, withdrawalStore } from "./billing/runtime";

// ========== AI Configuration Validation ==========
function validateAIConfig() {
  // Only API keys are required - BASE_URLs are optional (SDKs have defaults)
  const requiredEnvVars = [
    'AI_INTEGRATIONS_OPENAI_API_KEY',
    'AI_INTEGRATIONS_ANTHROPIC_API_KEY',
  ];
  const optionalEnvVars = [
    'AI_INTEGRATIONS_OPENAI_BASE_URL',
    'AI_INTEGRATIONS_ANTHROPIC_BASE_URL',
  ];

  const missing = requiredEnvVars.filter(key => !process.env[key]);
  const missingOptional = optionalEnvVars.filter(key => !process.env[key]);

  if (missing.length > 0) {
    logger.error('❌ Missing required AI API keys:', missing.join(', '));
    throw new Error(
      `Hiányzó AI API kulcsok: ${missing.join(', ')}. ` +
      `Kérlek állítsd be az environment variable-öket.`
    );
  }

  if (missingOptional.length > 0) {
    logger.warn('⚠️ Optional AI BASE_URLs not set (using SDK defaults):', missingOptional.join(', '));
  }

  logger.info('✅ AI konfiguráció ellenőrizve');
}

// ========== Error Handler Types ==========
interface APIError extends Error {
  status?: number;
  code?: string;
}

// ========== Validation Schemas ==========

// File size validation constants
// 50MB in bytes = 52,428,800 bytes
// Base64 encoding increases size by ~33% (4/3 ratio)
// 100MB PDF → ~133MB base64 → ~140M characters (with safety margin)
const MAX_FILE_SIZE_MB = 100;
const MAX_FILE_SIZE_BYTES = 104_857_600; // 100MB in bytes

// Bulk operations validation schemas
const bulkDeleteSchema = z.object({
  materialIds: z.array(z.string().uuid()).min(1, "Legalább egy material ID kötelező"),
});

const bulkEmailSchema = z.object({
  materialIds: z.array(z.string().uuid()).min(1, "Legalább egy material ID kötelező"),
  email: z.string().email("Érvényes email cím szükséges"),
});

const bulkMoveSchema = z.object({
  // A régi (nem UUID) anyag-azonosító is áthelyezhető (docs/specs/2026-11-16-tananyag-evfolyam-modositas.md).
  materialIds: z.array(z.string().regex(MATERIAL_ID_PATTERN, "Érvénytelen tananyag-azonosító")).min(1, "Legalább egy material ID kötelező"),
  classroom: z.number().int().min(0).max(12, "Osztály 0 (Programozási alapismeretek) és 12 között kell legyen"),
});

// ========================================

// Utility function to wrap user HTML with responsive container
// Ensures all uploaded HTML materials work across all screen sizes (280px - 1920px+)
// Cross-browser compatible: Opera, Edge (Chromium), Safari (WebKit)
// IMPORTANT: Detects full HTML documents and only injects helper scripts without wrapper duplication
function wrapHtmlWithResponsiveContainer(storedHtml: string): string {
  // Régi anyagok eredménye (docs/specs/2026-10-17-regi-anyag-eredmeny.md): a location-értékadás az elfogón át megy
  // MOBIL-KOZMETIKAI-KOR (C3b): an uploaded page's own viewport meta must not forbid pinch-zoom on a phone.
  const userHtml = allowViewportZoom(rewriteLocationAssignments(storedHtml).html);
  // Check if user HTML is already a complete HTML document
  // More robust detection: DOCTYPE OR (<html> AND <body> tags both present)
  const hasDoctype = /<!DOCTYPE\s+html/i.test(userHtml);
  const hasHtmlTag = /<html[\s>]/i.test(userHtml);
  const hasBodyTag = /<body[\s>]/i.test(userHtml);
  const isFullHtmlDocument = hasDoctype || (hasHtmlTag && hasBodyTag);

  // Sandbox localStorage fix - Prevents DOMException in sandboxed iframes without allow-same-origin
  // CRITICAL: User HTML materials use localStorage for themes, settings, quiz state
  // Without this fix, localStorage.getItem() throws DOMException and STOPS all script execution
  // including DOMContentLoaded listeners that initialize quizzes/exercises
  const sandboxLocalStorageFix = `
    <script>
    // SANDBOX LOCALSTORAGE FIX - Prevents DOMException from blocking quiz/exercise initialization
    // DEFENSIVE: Wrap ENTIRE script in try-catch because window.localStorage GETTER throws in sandboxed iframe
    (function() {
      try {
        var storageCache = {};
        var isLocalStorageBlocked = false;
        
        // Test if localStorage is accessible (property access may throw DOMException)
        try {
          var testAccess = window.localStorage;
          testAccess.getItem('__sandbox_test__');
          // If we get here, localStorage works - no fix needed
          console.info('[SANDBOX FIX] localStorage accessible - no fix needed');
          window.__sandboxLocalStorageFixApplied = false;
          return;
        } catch (e) {
          // Sandboxed iframe detected - localStorage property getter threw DOMException
          isLocalStorageBlocked = true;
          console.warn('[SANDBOX FIX] localStorage blocked - installing in-memory fallback');
        }
        
        if (isLocalStorageBlocked) {
          // Create safe in-memory localStorage shim
          var safeLocalStorage = {
            getItem: function(key) {
              return storageCache[key] || null;
            },
            setItem: function(key, value) {
              storageCache[key] = String(value);
            },
            removeItem: function(key) {
              delete storageCache[key];
            },
            clear: function() {
              storageCache = {};
            },
            get length() {
              return Object.keys(storageCache).length;
            },
            key: function(index) {
              var keys = Object.keys(storageCache);
              return keys[index] || null;
            }
          };
          
          // Override window.localStorage with safe shim (configurable for coexistence with other polyfills)
          try {
            Object.defineProperty(window, 'localStorage', {
              get: function() { return safeLocalStorage; },
              configurable: true
            });
            console.info('[SANDBOX FIX] localStorage override successful');
            window.__sandboxLocalStorageFixApplied = true;
          } catch (e) {
            // Fallback: direct assignment (less reliable but better than nothing)
            console.warn('[SANDBOX FIX] defineProperty failed, using direct assignment');
            window.localStorage = safeLocalStorage;
            window.__sandboxLocalStorageFixApplied = true;
          }
        }
      } catch (e) {
        console.error('[SANDBOX FIX] Critical error - localStorage fix failed:', e);
        window.__sandboxLocalStorageFixApplied = false;
      }
    })();
    </script>`;

  // Global sendResultEmail() function script to inject
  const globalEmailScript = `
    <script>
    /**
     * GLOBÁLIS EMAIL KÜLDŐ FÜGGVÉNY - Tananyagok használhatják!
     * 
     * Megnyitja a tanuló saját email programját (Gmail, Outlook, stb.)
     * a megadott tárggyal és üzenettel, címzettek: minden admin
     * 
     * Használat a tananyagban:
     *   <button onclick="sendResultEmail('Teszt eredmény', 'Pontszám: 95%')">
     *     Eredmény küldése
     *   </button>
     * 
     * @param {string} subject - Email tárgya (pl. "Teszt eredmény")
     * @param {string} body - Email törzse (pl. "Név: János\\nPontszám: 95%")
     */
    if (typeof window.sendResultEmail === 'undefined') {
      // BACKLOG T1 (2026-09-02): az admin címek NEM kerülnek a publikus HTML-be — az
      // eredményt a szerver küldi el (POST /api/material-result, same-origin fetch).
      // A tananyag mindig a /dev/:id útvonalon szolgálódik ki → az azonosító az URL-ből jön
      var __websuliMaterialId = (window.location.pathname.match(/\\/dev\\/([A-Za-z0-9_-]+)/) || [])[1] || '';

      function __websuliShowNotice(text, isError) {
        try {
          var el = document.createElement('div');
          el.setAttribute('role', 'status');
          el.textContent = text;
          el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;' +
            'padding:12px 18px;border-radius:10px;font:600 14px/1.3 Arial,sans-serif;color:#fff;' +
            'box-shadow:0 6px 24px rgba(0,0,0,.3);max-width:90vw;text-align:center;' +
            'background:' + (isError ? '#c0392b' : '#1e8449') + ';';
          document.body.appendChild(el);
          setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4500);
        } catch (e) { /* no-op */ }
      }

      window.sendResultEmail = function(subject, body) {
        // a tananyag maga küld → az automatikus beolvasás (material-capture) nem küld mellé másodikat
        window.__websuliExplicitResult = true;
        var payload = {
          materialId: __websuliMaterialId,
          clientId: window.__websuliClientId || undefined,
          // Tanulói profil (S2): a párosított eszköz tanulójának tokenje (a /dev/:id injektálja), ha van
          learner: window.__websuliLearner || (function () { try { return sessionStorage.getItem('websuli.lt') || undefined; } catch (e) { return undefined; } })(),
          subject: String(subject || 'Tananyag eredmény'),
          body: String(body || '')
        };
        return fetch('/api/material-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'omit',
          body: JSON.stringify(payload)
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (data) {
            if (r.ok) {
              __websuliShowNotice('✅ Az eredményt elküldtük a tanárnak.', false);
              return true;
            }
            window.__websuliExplicitResult = false; // sikertelen → az automatikus beolvasás maradjon tartalék
            __websuliShowNotice('⚠️ ' + (data && data.message ? data.message : 'Az eredményt nem sikerült elküldeni.'), true);
            return false;
          });
        }).catch(function () {
          window.__websuliExplicitResult = false;
          __websuliShowNotice('⚠️ Nincs hálózat — az eredményt nem sikerült elküldeni.', true);
          return false;
        });
      };

      // Explicit címzettnél (a tananyag maga adja meg) marad a mailto; cím nélkül a szerveres út.
      window.sendResultEmailTo = function(to, subject, body) {
        if (!to) { return window.sendResultEmail(subject, body); }
        var encodedSubject = encodeURIComponent(subject || 'Tananyag eredmény');
        var encodedBody = encodeURIComponent(body || '');
        window.location.href = 'mailto:' + encodeURIComponent(String(to)) + '?subject=' + encodedSubject + '&body=' + encodedBody;
      };
    }
    </script>`;

  // GLOBÁLIS DIKTÁLÁS (SPEECH-TO-TEXT) SEGÉD - keretrendszer szintű
  // A tananyagok iframe-en belül futnak; az engedélyt (allow="microphone" + allow-same-origin)
  // a kliens iframe adja meg. Ez a script a Web Speech API-t használva minden szöveges
  // mezőhöz (input[type=text...], textarea, [contenteditable]) automatikusan elhelyez egy
  // 🎤 gombot, így a tanulók diktálással is kitölthetik a feladatokat - akkor is, ha az
  // adott tananyag eredetileg nem tartalmazott diktáló funkciót.
  // Materials a window.websuliDictation API-n keresztül expliciten is használhatják.
  const speechToTextScript = `
    <script>
    (function() {
      try {
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
          // A böngésző nem támogatja a Web Speech API-t - csendben kilépünk.
          window.websuliDictation = { supported: false, attach: function() {}, start: function() {} };
          return;
        }

        var STYLE_ID = '__websuli_dictation_style__';
        if (!document.getElementById(STYLE_ID)) {
          var style = document.createElement('style');
          style.id = STYLE_ID;
          style.textContent = [
            '.websuli-mic-btn{display:inline-flex;align-items:center;justify-content:center;',
            'width:2em;height:2em;margin:2px 4px;padding:0;border:1px solid currentColor;',
            'border-radius:50%;background:transparent;color:inherit;cursor:pointer;',
            'font-size:1em;line-height:1;vertical-align:middle;opacity:0.75;',
            'transition:opacity .15s,background .15s;-webkit-appearance:none;appearance:none;}',
            '.websuli-mic-btn:hover{opacity:1;}',
            '.websuli-mic-btn[aria-pressed="true"]{background:#e23;color:#fff;border-color:#e23;',
            'animation:websuli-mic-pulse 1s ease-in-out infinite;}',
            '@keyframes websuli-mic-pulse{0%,100%{box-shadow:0 0 0 0 rgba(238,34,51,.5);}50%{box-shadow:0 0 0 6px rgba(238,34,51,0);}}'
          ].join('');
          (document.head || document.documentElement).appendChild(style);
        }

        var activeBtn = null;
        var recognition = null;

        function stopActive() {
          if (recognition) { try { recognition.stop(); } catch (e) {} }
        }

        function insertText(field, text) {
          if (!text) return;
          if (field.isContentEditable) {
            field.focus();
            try { document.execCommand('insertText', false, text); }
            catch (e) { field.textContent = (field.textContent || '') + text; }
          } else {
            var start = typeof field.selectionStart === 'number' ? field.selectionStart : field.value.length;
            var end = typeof field.selectionEnd === 'number' ? field.selectionEnd : field.value.length;
            var before = field.value.slice(0, start);
            // Szóköz beszúrása, ha kell, hogy a szavak ne folyjanak össze.
            if (before && !/\\s$/.test(before) && !/^\\s/.test(text)) text = ' ' + text;
            field.value = before + text + field.value.slice(end);
            var caret = start + text.length;
            try { field.setSelectionRange(caret, caret); } catch (e) {}
            field.dispatchEvent(new Event('input', { bubbles: true }));
            field.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }

        function startDictation(field, btn) {
          if (activeBtn) {
            // Ugyanarra a gombra kattintva: leállítás. Másikra: váltás.
            var wasSame = activeBtn === btn;
            stopActive();
            if (wasSame) return;
          }
          // Review #360: új próbálkozáskor a korábbi hibaüzenet eltűnik.
          if (btn.__websuliNote) btn.__websuliNote.textContent = '';
          recognition = new SR();
          recognition.lang = document.documentElement.lang || 'hu-HU';
          recognition.interimResults = false;
          recognition.continuous = false;
          recognition.maxAlternatives = 1;

          activeBtn = btn;
          btn.setAttribute('aria-pressed', 'true');
          btn.title = 'Diktálás leállítása';

          recognition.onresult = function(ev) {
            for (var i = ev.resultIndex; i < ev.results.length; i++) {
              if (ev.results[i].isFinal) {
                insertText(field, ev.results[i][0].transcript.trim());
                if (btn.__websuliNote) btn.__websuliNote.textContent = '';
              }
            }
          };
          recognition.onerror = function(ev) {
            var code = ev && ev.error;
            try { field.setAttribute('data-dictation-error', code || 'error'); } catch (e) {}
            // Diagnosztika a konzolon (a látható üzenet MELLETT — review #360).
            if (code === 'not-allowed' || code === 'service-not-allowed') console.warn('[WEBSULI DIKTÁLÁS] Mikrofon engedély megtagadva:', code);
            // Spec 2026-10-21-diktalas-hid: a hiba nem lehet néma (korábban csak a konzolba írt — a tanuló semmit sem látott).
            var msg = code === 'not-allowed' || code === 'service-not-allowed' ? 'A mikrofon nincs engedélyezve. Engedélyezd a címsor melletti lakatnál, vagy használd a billentyűzet 🎤 gombját.'
              : code === 'no-speech' ? 'Nem hallottam semmit — nyomd meg újra, és beszélj.'
              : code === 'not-supported' ? 'Ezen a böngészőn a diktálás nem érhető el — használd a billentyűzet 🎤 gombját.'
              : 'A diktálás most nem sikerült — próbáld újra, vagy használd a billentyűzet 🎤 gombját.';
            showNote(btn, msg);
          };
          recognition.onend = function() {
            if (activeBtn) { activeBtn.setAttribute('aria-pressed', 'false'); activeBtn.title = 'Diktálás'; }
            activeBtn = null;
            recognition = null;
          };

          try { recognition.start(); }
          catch (e) { recognition = null; activeBtn = null; btn.setAttribute('aria-pressed', 'false'); }
        }

        function showNote(btn, msg) {
          var note = btn.__websuliNote;
          if (!note) {
            note = document.createElement('span');
            note.setAttribute('role', 'status');
            note.style.cssText = 'display:block;font-size:.85em;margin:2px 0 6px;opacity:.85;';
            btn.parentNode.insertBefore(note, btn.nextSibling);
            btn.__websuliNote = note;
          }
          note.textContent = msg;
        }

        function makeButton(field) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'websuli-mic-btn';
          btn.textContent = '🎤';
          btn.title = 'Diktálás';
          btn.setAttribute('aria-label', 'Diktálás (beszéd szöveggé)');
          btn.setAttribute('aria-pressed', 'false');
          btn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            startDictation(field, btn);
          });
          return btn;
        }

        var TEXT_INPUT_TYPES = ['text', 'search', 'email', 'url', 'tel', ''];
        function isEligible(el) {
          if (el.getAttribute('data-no-dictation') !== null) return false;
          if (el.disabled || el.readOnly) return false;
          if (el.tagName === 'TEXTAREA') return true;
          if (el.tagName === 'INPUT') {
            var t = (el.getAttribute('type') || 'text').toLowerCase();
            return TEXT_INPUT_TYPES.indexOf(t) !== -1;
          }
          if (el.isContentEditable) return true;
          return false;
        }

        function attach(root) {
          root = root || document;
          var fields = root.querySelectorAll('textarea, input, [contenteditable=""], [contenteditable="true"]');
          Array.prototype.forEach.call(fields, function(field) {
            if (field.getAttribute('data-dictation-ready') !== null) return;
            if (!isEligible(field)) return;
            field.setAttribute('data-dictation-ready', '1');
            var btn = makeButton(field);
            if (field.nextSibling) field.parentNode.insertBefore(btn, field.nextSibling);
            else field.parentNode.appendChild(btn);
          });
        }

        // Publikus API a tananyagok számára.
        window.websuliDictation = {
          supported: true,
          attach: attach,
          start: function(field) {
            if (typeof field === 'string') field = document.querySelector(field);
            if (field) startDictation(field, field.__websuliMicBtn || makeButton(field));
          },
          stop: stopActive
        };

        function init() {
          attach(document);
          // Dinamikusan beszúrt mezők figyelése (pl. kvíz lépések, AJAX tartalom).
          if (window.MutationObserver) {
            var mo = new MutationObserver(function(muts) {
              for (var i = 0; i < muts.length; i++) {
                if (muts[i].addedNodes && muts[i].addedNodes.length) { attach(document); break; }
              }
            });
            mo.observe(document.body, { childList: true, subtree: true });
          }
        }

        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', init);
        } else {
          init();
        }
      } catch (e) {
        console.error('[WEBSULI DIKTÁLÁS] Inicializálási hiba:', e);
      }
    })();
    </script>`;

  // If user uploaded a complete HTML document, inject scripts strategically
  // This prevents HTML structure duplication (no more double <html>, <body>, etc.)
  if (isFullHtmlDocument) {
    // CRITICAL: sandboxLocalStorageFix MUST run EARLY (before ANY user scripts)
    // Inject it RIGHT AFTER <head> opening tag to prevent DOMException
    // Review #360: attribútumos nyitó head-tag (<head lang="en">) is — különben a diktálás-híd kimaradna.
    const headOpenMatch = /<head(?:\s[^>]*)?>/i.exec(userHtml);
    const headOpenIndex = headOpenMatch ? headOpenMatch.index : -1;
    let htmlWithFix = userHtml;

    if (headOpenMatch) {
      const insertPosition = headOpenIndex + headOpenMatch[0].length;
      htmlWithFix = userHtml.slice(0, insertPosition) + sandboxLocalStorageFix + SPEECH_BRIDGE_SCRIPT + MATERIAL_CAPTURE_SCRIPT + userHtml.slice(insertPosition);
    } else {
      // No <head> found - create one and inject fix
      const htmlTagIndex = userHtml.toLowerCase().indexOf('<html');
      if (htmlTagIndex !== -1) {
        const htmlTagEnd = userHtml.indexOf('>', htmlTagIndex) + 1;
        htmlWithFix = userHtml.slice(0, htmlTagEnd) + '<head>' + sandboxLocalStorageFix + SPEECH_BRIDGE_SCRIPT + MATERIAL_CAPTURE_SCRIPT + '</head>' + userHtml.slice(htmlTagEnd);
      }
    }

    // CSP meta tag to allow inline event handlers (onclick, oninput, etc.) in user HTML
    // CRITICAL: connect-src allows HTTPS APIs but blocks 'self' (no /api/* calls, prevents OAuth triggers)
    const cspMetaTag = `
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' data: 'unsafe-inline' 'unsafe-eval'; script-src-attr 'unsafe-inline'; style-src 'self' data: 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src https: data:; media-src 'self' data: blob:; object-src 'self';">`;

    // Inject CSP meta tag into <head> section (AFTER localStorage fix)
    const headCloseIndex = htmlWithFix.toLowerCase().indexOf('</head>');
    let htmlWithCSP = htmlWithFix;

    if (headCloseIndex !== -1) {
      // Insert CSP meta tag before </head>
      htmlWithCSP = htmlWithFix.slice(0, headCloseIndex) + cspMetaTag + htmlWithFix.slice(headCloseIndex);
    } else {
      // No </head> found - try to insert after localStorage fix
      const fixEndIndex = htmlWithFix.indexOf('</script>', htmlWithFix.indexOf('SANDBOX LOCALSTORAGE FIX'));
      if (fixEndIndex !== -1) {
        const insertPosition = fixEndIndex + '</script>'.length;
        htmlWithCSP = htmlWithFix.slice(0, insertPosition) + cspMetaTag + htmlWithFix.slice(insertPosition);
      }
    }

    // Inject globalEmailScript + dictation helper before </body>
    // (load order: fix → CSP → user scripts → email script → speech-to-text)
    const bodyCloseIndex = htmlWithCSP.toLowerCase().lastIndexOf('</body>');
    if (bodyCloseIndex !== -1) {
      return htmlWithCSP.slice(0, bodyCloseIndex) + globalEmailScript + MATERIAL_CAPTURE_SCRIPT + speechToTextScript + htmlWithCSP.slice(bodyCloseIndex);
    }
    // Fallback: if no </body> found, append at the end
    return htmlWithCSP + globalEmailScript + MATERIAL_CAPTURE_SCRIPT + speechToTextScript;
  }

  // If user HTML is just a fragment (no full HTML structure), wrap it
  return `<!DOCTYPE html>
<html lang="hu">
<head>
  <meta charset="UTF-8">
  ${SPEECH_BRIDGE_SCRIPT}
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes, viewport-fit=cover">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="format-detection" content="telephone=no">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' data: 'unsafe-inline' 'unsafe-eval'; script-src-attr 'unsafe-inline'; style-src 'self' data: 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src https: data:; media-src 'self' data: blob:; object-src 'self';">
  <style>
    /* Global responsive reset for all uploaded HTML content */
    /* Cross-browser compatibility: Opera, Edge, Safari, Samsung Z Fold */
    * {
      box-sizing: border-box;
      -webkit-box-sizing: border-box; /* Safari */
    }
    
    html {
      font-size: 16px; /* Safari fallback for clamp() */
      -webkit-text-size-adjust: 100%;
      -moz-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
      text-size-adjust: 100%;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      /* Support for foldable devices */
      height: 100%;
      width: 100%;
    }
    
    body {
      margin: 0;
      padding: 0;
      width: 100%;
      min-height: 100vh;
      overflow-x: hidden;
      line-height: 1.6;
      word-wrap: break-word;
      overflow-wrap: break-word;
      -webkit-overflow-scrolling: touch; /* Safari smooth scrolling */
      /* Support for foldable devices - use full viewport */
      min-height: -webkit-fill-available; /* iOS Safari */
    }
    
    /* Responsive images and media */
    img, video, iframe, embed, object {
      max-width: 100%;
      height: auto;
      display: block;
    }
    
    /* Responsive tables for Safari/WebKit/Opera/Edge */
    /* Preserves native table semantics for accessibility */
    table {
      max-width: 100%;
      border-collapse: collapse;
    }
    
    /* Table wrapper for horizontal scrolling (added by script) */
    .table-scroll-wrapper {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch; /* Safari smooth scrolling */
      margin: 1rem 0;
    }
    
    /* Prevent horizontal overflow */
    pre, code {
      max-width: 100%;
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-word;
    }
    
    /* Responsive container - optimized for all screen sizes */
    .responsive-container {
      width: 100%;
      max-width: 100%;
      padding: 0.5rem; /* Minimal padding to prevent edge overflow */
      margin: 0 auto;
      min-height: 100%;
    }
    
    /* Mobile: minimal padding */
    @media (max-width: 640px) {
      .responsive-container {
        padding: 0.25rem;
      }
    }
    
    /* Tablet: optimized padding */
    @media (min-width: 641px) and (max-width: 1024px) {
      .responsive-container {
        padding: 0.75rem;
      }
    }
    
    /* Samsung Z Fold inner display and large tablets: optimal viewing */
    @media (min-width: 1025px) and (max-width: 1600px) {
      .responsive-container {
        padding: 1rem;
        max-width: 100%;
      }
    }
    
    /* Desktop and ultra-wide: centered with max-width for readability */
    @media (min-width: 1601px) {
      .responsive-container {
        padding: 1.5rem;
        max-width: 1600px; /* Optimal reading width */
        margin: 0 auto;
      }
    }
    
    /* Samsung Z Fold specific optimizations */
    @media (min-width: 1200px) and (max-width: 1800px) and (min-height: 2000px) {
      /* Z Fold inner display: 1768x2208px */
      .responsive-container {
        padding: 1.25rem;
        max-width: 100%;
      }
      
      /* Optimize font sizes for foldable */
      html {
        font-size: clamp(16px, 1.2vw, 18px);
      }
    }
  </style>
  ${MATERIAL_CAPTURE_SCRIPT}
</head>
<body>
  <div class="responsive-container">
    ${userHtml}
  </div>
  
  <!-- Responsive enhancements (non-intrusive, only when user CSS doesn't override) -->
  <style>
    /* Minimal responsive fixes - only apply if user hasn't set custom styles */
    /* Removed !important to allow user HTML to work properly with quizzes/exercises */
    
    /* Only prevent horizontal overflow - critical for mobile */
    body {
      overflow-x: hidden;
    }
    
    /* Ensure images don't break layout - only if not already styled */
    img:not([style*="width"]):not([style*="max-width"]), 
    video:not([style*="width"]):not([style*="max-width"]) {
      max-width: 100%;
      height: auto;
    }
  </style>
  
  <!-- Cross-browser table wrapper script (Safari/Opera/Edge compatible) -->
  <script>
    (function() {
      // Wait for DOM to be ready
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', wrapTables);
      } else {
        wrapTables();
      }
      
      function wrapTables() {
        // Find all tables in the responsive container
        var tables = document.querySelectorAll('.responsive-container table');
        
        tables.forEach(function(table) {
          // Skip if already wrapped
          if (table.parentElement.classList.contains('table-scroll-wrapper')) {
            return;
          }
          
          // Create wrapper div
          var wrapper = document.createElement('div');
          wrapper.className = 'table-scroll-wrapper';
          
          // Insert wrapper before table and move table into wrapper
          table.parentNode.insertBefore(wrapper, table);
          wrapper.appendChild(table);
        });
      }
    })();
  </script>
  ${sandboxLocalStorageFix}
  ${globalEmailScript}
  ${speechToTextScript}
</body>
</html>`;
}

// AUDIT 2026-09-01: getRequestOrigin / enforceOriginAllowlist → server/lib/origin-guard.ts
// (az auth.ts login/logout route-jai is ugyanazt az őrt használják, közvetlenül).

let flushQueuedMaterialResults: () => Promise<void> = async () => {};
/** Spec 2026-10-18-regi-anyag-eredmeny-azonnal: leállításkor a még összevárt régi-anyag eredmények kimennek. */
export function flushPendingMaterialResults(): Promise<void> { return flushQueuedMaterialResults(); }

export async function registerRoutes(app: Express): Promise<Server> {
  registerLessonFontAssets(app);
  // Auth setup is now handled in index.ts to ensure correct order
  // await setupAuth(app);

  // SECURITY: CSRF Protection using modern csrf-sync library
  // Double Submit Cookie pattern with signed HMAC tokens
  const { generateToken, csrfSynchronisedProtection } = csrfSync({
    // Use a strong secret for HMAC signing (falls back to SESSION_SECRET if not provided)
    getTokenFromRequest: (req) => {
      // Check for CSRF token in custom header (X-CSRF-Token)
      return req.headers['x-csrf-token'] as string;
    },
  });

  // Apply CSRF protection to ALL mutating requests (POST/PUT/PATCH/DELETE)
  // GET/HEAD/OPTIONS are safe (read-only) and don't need CSRF protection
  app.use((req, res, next) => {
    const method = req.method;
    const path = req.path;

    // Skip CSRF for safe methods (GET, HEAD, OPTIONS)
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return next();
    }

    // SECURITY: login/logout cannot carry a CSRF synchroniser token (there is no session
    // yet), so they are guarded by the Origin/Referer allowlist instead. Previously they
    // were skipped outright, which let any third-party page force a victim's browser into
    // an attacker-controlled session (login CSRF) or silently log them out.
    // NOTE: /api/auth/* is GET-only (see /api/auth/user) and the Google OAuth callback
    // lives on /auth/google/callback, so neither needs a blanket skip any more.
    if (path === '/api/login' || path === '/api/logout') {
      return enforceOriginAllowlist(req, res, next);
    }

    // Read-only public lookups for material-like status. They are fingerprint-based and
    // intentionally non-mutating, so they must not be blocked by the synchroniser-token
    // gate or by a stale/invalid browser token. The page loads these checks on every
    // material card, and a 403 here breaks the normal list render. The Origin/Referer
    // allowlist still applies (spec 2026-09-19): a foreign site gets no lookup either.
    if (path === '/api/materials/likes/batch' || /^\/api\/materials\/[^/]+\/likes\/check$/.test(path)) {
      return enforceOriginAllowlist(req, res, next);
    }

    // The improvement endpoints are called directly (no CSRF token); the Origin/Referer allowlist still applies.
    // Spec 2026-10-18-legacy-maradvanyok: the /api/ai/ exemption is gone with its last endpoint.
    if (path.startsWith('/api/admin/improve-material/') || path.startsWith('/api/admin/improved-files/')) {
      return enforceOriginAllowlist(req, res, next);
    }
    // BACKLOG T1: a tananyag-iframe-ből hívott eredményküldés — nincs CSRF-tokenje,
    // az Origin/Referer allowlist (+ same-origin) őrzi.
    if (path === '/api/material-result') {
      return enforceOriginAllowlist(req, res, next);
    }
    // Tételgyár T7.1: a döntőbíró nyilvános, munkamenet-jogosultságot nem használ (a HTML-lecke iframe-je token nélkül hívja) —
    // CSRF helyett az Origin/Referer allowlist (+ same-origin) és a saját IP-korlát őrzi.
    if (path === '/api/lessons/arbiter') {
      return enforceOriginAllowlist(req, res, next);
    }
    // JM7a: a játékos e-mailes belépése (kódkérés, beváltás, kijelentkezés) — munkamenet előtt nincs CSRF-token, ezért,
    // mint a /api/login, Origin/Referer allowlist őrzi; a többi /api/player/* írás CSRF-tokenes.
    if (path.startsWith('/api/player/auth/')) {
      return enforceOriginAllowlist(req, res, next);
    }
    // Leiratkozás: a levelező program saját gombja (RFC 8058) munkamenet, token és Origin nélkül hívja; a titkosított link a jogosultság.
    if (path === '/api/email/unsubscribe') return next();
    // JM2: a valós idejű réteg belépőjegye — vendégnek (munkamenet nélkül) nincs CSRF-tokenje, ezért, mint a játékos-belépés,
    // Origin/Referer-engedélylista őrzi (+ IP-korlát a routerben). A jegy csak egy rövid életű, egyszeri belépést ad.
    if (path === '/api/rt/ticket') {
      return enforceOriginAllowlist(req, res, next);
    }

    // Apply CSRF protection to all other mutating requests
    csrfSynchronisedProtection(req, res, next);
  });

  // Validate AI configuration on startup
  try {
    validateAIConfig();
  } catch (error) {
    logger.error('Failed to validate AI configuration:', error);
    // Continue anyway but log warning
  }

  // docs/specs/2026-10-16-egy-futas.md (S4b): a tananyaggyártás egy beszélgetésben fut (GPT-6.3 Astra, tartalék Opus 5.5) — a régi szerző/lektor családőr megszűnt.
  if (!isOpenRouterConfigured()) {
    logger.warn(
      '[AI] OPENROUTER_API_KEY nincs beállítva — az OpenAI-kvóta kimerülésekor nincs OpenRouter-tartalékút a GPT-6.3 Astrához.',
    );
  }

  // LS-1: Lesson Studio — Tudás-térkép végpontok. Külön routerben (a routes.ts már
  // 5,6 ezer sor); a router maga rakja fel az isAuthenticatedAdmin őrt.
  app.use("/api/studio", studioRouter);

  // LS-2c: a lecke-pipeline admin végpontjai (szintén admin-őrzött, saját routerben).
  app.use("/api/studio", lessonPipelineRouter);

  // 2026-09-09: internetes tananyag-ügynök (Claude Opus 5, effort low, web_search).
  app.use("/api/studio", webResearchRouter);
  app.use("/api/studio", workflowRouter);

  // LS-2: a lecke olvasó oldala PUBLIKUS (ezt tölti a gyerek böngészője), és csak
  // publikált, sémára újraellenőrzött leckét ad ki.
  // Előfizetés F8: a családi anyag csak a saját családnak létezik — minden azonosítós útvonal ELŐTT, a tartalomzártól függetlenül.
  app.use(FAMILY_GUARDED_PATHS, familyMaterialGuard);
  app.use(FAMILY_TICKET_PATHS, familyTicketGuard);
  app.use("/api/lessons", createArbiterRouter());
  // Tanulói eredmény e-mailben az adminoknak (docs/specs/2026-10-17-eredmeny-email.md) — CSRF-fel, mint a Próba (vendég is).
  app.use("/api/lessons", lessonResultsRouter);
  // Adventi naptár (docs/specs/2026-11-18-adventi-naptar.md R8): az ADVENT_CALENDAR flag mögött (alapból KI → a végpontok 404-et
  // adnak, a /status `{ enabled: false }`). Az író utak CSRF-tokenesek — a fenti kivétellistába szándékosan nem kerültek be.
  const adventIdentity = defaultAdventIdentityDeps(dbPool);
  const adventStore = createAdventStore(dbPool);
  app.use("/api/advent", createAdventRouter({
    store: adventStore,
    bank: SERVER_GRADE_BANK,
    christmas: CHRISTMAS_ITEMS,
    enabled: () => adventEnabled(),
    clock: (req) => adventClock(req),
    resolve: (req, input) => resolveAdventSubject(req, input, adventIdentity),
    // S5 (terv 18.1): a végleges eredménykor egyetlen levél az ADMIN_EMAILS listára — csak tanulói sorról, csak a bekapcsolt naptár
    // útján (ez a router a kapcsoló mögött él); a küldés nem akasztja meg a választ.
    onResult: ({ row, subject, phase }) => { void sendAdventResult({ store: adventStore, row, phase, firstName: subject.firstName }); },
  }));
  // Adventi naptár — admin-előnézet (terv 16.5, A16; végrehajtás S6): az admin-őr mögött, a kapcsolótól FÜGGETLENÜL (a bekapcsolás
  // előtti tulajdonosi próbára — D-11); `?date=ÉÉÉÉ-HH-NN`, a saját előnézeti sor, levél nélkül; `DELETE` a saját sort törli (CSRF).
  app.use("/api/admin/advent/preview", isAuthenticatedAdmin, createAdventPreviewRouter({
    store: createAdventStore(dbPool),
    bank: SERVER_GRADE_BANK,
    christmas: CHRISTMAS_ITEMS,
  }));
  // Adventi naptár — a szülői levelek száraz összesítője (tulajdonosi P-056): az admin-őr mögött, a kapcsolótól függetlenül; csak olvas,
  // címet nem ad ki. A valódi küldés alapból KI (`ADVENT_RESULT_EMAIL_MODE=send` nélkül a végleges eredmény sem küld és nem foglal).
  app.use("/api/admin/advent/mail-report", isAuthenticatedAdmin, createAdventMailReportRouter({ store: adventStore }));
  // S8 — adventi értesítő levél (tulajdonosi döntés 2026-11-28): száraz futás = darabszám + levél (cím nélkül); az éles küldést a
  // tulajdonos indítja a panelről, a száraz futás darabszámával (`confirmCount`). A naplóba csak darabszám kerül. CSRF: globális.
  app.post("/api/admin/advent/announce", isAuthenticatedAdmin, asyncRoute(async (req: Request, res) => {
    const dryRun = req.body?.dryRun !== false;
    const confirmCount = Number.isInteger(req.body?.confirmCount) ? Number(req.body.confirmCount) : undefined;
    const deps: AnnounceDeps = {
      db: dbPool,
      recipients: async () => ({
        subscriptions: (await storage.getActiveEmailSubscriptions()).map((s) => s.email),
        extras: (await storage.getActiveExtraEmails()).map((e) => e.email),
      }),
      send: adventAnnounceSender(),
      secret: () => learnerLinkSecret(),
      season: adventNow(new Date()).season,
      baseUrl: resolveAppBaseUrl(),
    };
    const result = await announceAdvent(deps, { dryRun, confirmCount });
    if (!("dryRun" in result && result.dryRun)) logger.info(`[ADVENT] értesítő: ${JSON.stringify({ ...result, html: undefined, subject: undefined })}`);
    res.setHeader("Cache-Control", "no-store");
    res.status(result.status).json(result);
  }));
  app.use("/api/lessons", lessonPublicRouter);
  // Spec 2026-11-10-fejezet-kisfilmek-v2 (6.): a kisfilmek tartalomcímzett médiája (kép, hang, mozgókép) — azonos eredet, korlátlanul gyorsítótárazható.
  registerLessonClipMedia(app, loadClipMedia);
  // Terv 2026-11-18-tananyag-gyartas-minoseg (S8b): a nyelvleckék előre gyártott felolvasó hangja — csak olvasás, tartalomcímzett, cserélhető tároló.
  registerLessonTtsAudio(app, ttsAudioStore());

  // Spec 2026-10-05-s3-katalogus-bank: a tantárgyi katalógus-bankok csak olvasó admin-nézete.
  app.use("/api/admin/catalog", catalogAdminRouter);
  // Spec 2026-10-06-s5-tantargyi-memoria: a tantárgyi memória-kártyák csak olvasó admin API-ja.
  app.use("/api/admin/subject-memory", subjectMemoryAdminRouter);

  // JM7a (docs/specs/2026-11-16-jatekok-jatekelmeny.md 10.4): játékos-fiók — külön tábla, külön munkamenet-kulcs, admin-jog
  // semmilyen úton; a PLAYER_ACCOUNTS flag (alapból KI) mellett a végpontok 404-et adnak (a /status kivételével).
  const playerStore = createPlayerStore(dbPool);
  const playerAccounts = createPlayerAccountStore(dbPool);
  app.use("/api/player", createPlayerRouter({ store: playerStore, mailer: defaultPlayerMailer, baseUrl: () => playerLinkBaseUrl() }));
  // JM7b: „kis fiók” (becenév, avatar, tanulói összekapcsolás, adatletöltés, törlés) — flag + requirePlayer mögött.
  app.use("/api/player", createPlayerAccountRouter({
    store: playerStore,
    mailer: defaultPlayerMailer,
    accounts: playerAccounts,
    resolveLearnerId: async (token) => (await resolveLearner(token))?.id ?? null,
    onDeleted: cancelOrphanBilling,
  }));

  // Előfizetés S2a: családi fiók (szülő → gyerekprofilok) — FAMILY_ACCOUNTS mögött, alapból KI.
  const families = createFamilyStore(dbPool);
  app.use("/api/player", createFamilyRouter({ store: playerStore, families }));
  registerMaterialAccess(app, isAuthenticatedAdmin, dbPool); // F9a: az ingyenes tananyagok kijelölése
  registerWithdrawalAdmin(app, isAuthenticatedAdmin, { store: withdrawalStore, service: billingService }); // F7: elállások, visszatérítés jóváhagyása
  registerReadinessAdmin(app, isAuthenticatedAdmin, { pool: dbPool, stripe: stripeReader, mailReady: () => isResendConfigured().ok }); // F14: élesítési ellenőrzőlista
  registerDocumentAdmin(app, isAuthenticatedAdmin, { store: documentStore, ready: invoicingReady, run: () => documentRunner.runDue() }); // F6: számlák, sztornók
  // Előfizetés F3: fizetés — BILLING_ENABLED mögött, alapból KI; a lemondás és a lekérdezés a kapcsolótól függetlenül megy.
  app.use("/api/player", createBillingRouter({
    store: playerStore, families, billing: billingStore, withdrawals: withdrawalStore, emailOf: (id) => playerAccounts.playerEmailById(id), service: billingService, enabled: () => billingEnabled(),
  }));
  app.use("/api/learner", createChildPairRouter({ families, tokenFor: learnerTokenFor }));
  // Előfizetés F8: saját tananyag — a szülő kérései, a gyerek listája, az admin várólistája.
  app.use("/api/player", createOwnMaterialRouter({ store: playerStore, materials: ownMaterialStore, onSubmitted: notifySubmitted }));
  app.use("/api/learner", createLearnerOwnMaterialRouter({ materials: ownMaterialStore, learnerIdOf: async (token) => (await resolveLearner(token))?.id ?? null }));
  registerOwnMaterialAdmin(app, isAuthenticatedAdmin, {
    pool: dbPool, materials: ownMaterialStore, onClosed: mailClosed, start: (request, adminId, target, runId) => { startOneStepRun(request, adminId, target, runId); },
  });

  // JM2 (terv 10.3, 10.8): a valós idejű réteg jegy- és státusz-végpontja; a Socket.IO-t az index.ts csatolja fel a
  // HTTP-szerverre. MP_MODE=off (alap) → a jegy-végpont 404, a státusz { enabled: false }.
  const rtPlayerStore = createPlayerStore(dbPool);
  // Review #452 ALACSONY-8: a részletes valós idejű státusz (szobák, kapcsolatok, gyártási elsőbbség, kapacitás) csak adminnak.
  app.get("/api/admin/rt/status", isAuthenticatedAdmin, (_req: Request, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(getRealtime().adminStatus());
  });
  // P-018: a többjátékos hibanapló összesítője (oldal × típus × kód × darab × első / utolsó előfordulás).
  app.get("/api/admin/mp-errors", isAuthenticatedAdmin, mpSummaryHandler(
    mpErrorLog, () => mpErrorSummary(dbPool), () => logger.error("[RT] mp-errors summary failed"),
  ));
  app.use("/api/rt", createRtRouter(getRealtime(), {
    resolveLearner: (token) => resolveLearner(token),
    getPlayer: async (req) => {
      if (!playerAccountsEnabled()) return null;
      const id = getPlayerSessionId(req);
      return id ? rtPlayerStore.getPlayer(id) : null;
    },
  }));

  // Create admin router with authentication middleware
  const adminRouter = express.Router();
  // JM7b: admin „Játékosok” (lista maszkolt címmel, tiltás / feloldás) — az adminRouter isAuthenticatedAdmin-őre alatt.
  adminRouter.use("/game-accounts", createPlayerAdminRouter(playerAccounts));
  // Spec 2026-10-18-admin-korszerusites: a Felhasználók fül végpontjai (a kliens régóta hívta, a szerveren hiányoztak).
  // Review #287: az ellenőrzés és az írás egy adatbázis-zár alatt fut (több példány esetén is sorosít).
  registerAdminUserRoutes(adminRouter, storage, async () => {
    // K5d: session-level lock on its own direct (non-pooler) connection; release unlocks and closes it (never throws).
    const held = await acquireSessionLock("admin-users", { wait: true });
    if (!held) throw new Error("admin-users lock not acquired");
    return { release: () => held.release(), signal: held.signal };
  });

  // Auth endpoint - Get current user session
  // PUBLIC endpoint - Returns user data if authenticated, null if not
  app.get('/api/auth/user', async (req: Request, res) => {
    try {
      if (!req.isAuthenticated() || !req.user) {
        return res.json(null);
      }

      // Try to find user by email (primary lookup) since upsertUser may update
      // existing users by email without changing their ID
      const userEmail = req.user.email;
      let user = userEmail ? await storage.getUserByEmail(userEmail) : null;

      // Fallback to ID lookup if email lookup fails
      if (!user) {
        const userId = req.user!.id;
        user = await storage.getUser(userId) || null;
      }

      if (!user) {
        logger.warn('[AUTH] User not found after OIDC login:', maskEmail(userEmail));
        return res.json(null);
      }

      // Return user with admin status (convert undefined to null for type safety)
      // SECURITY: Strip password hash before sending to client
      const { password: _, ...safeUser } = user;
      // JM7c-1: a számolt admin-jog (jelző ÉS engedélylista ÉS nem tiltott) — nem a nyers adatbázis-jelző.
      await prepareAdminAccess(user);
      res.json({
        ...safeUser,
        isAdmin: isAdminUser(user),
      });
    } catch (error) {
      logger.error("[AUTH] Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  // SECURITY: CSRF Token Endpoint
  // Frontend fetches this token and includes it in all mutating requests (POST/PUT/DELETE)
  app.get('/api/csrf-token', (req: Request, res) => {
    const csrfToken = generateToken(req);
    // Eredmény-e-mail B4b: a kör-kilét kötését (a kliens csak a rögzített párosítással egyező tokent küldi) a B4 kapcsolója hirdeti.
    // Review #586: az összevont levél (U4b) is kikényszeríti a kötést — azt is hirdetni kell.
    // B5b (docs/specs/2026-11-25-eredmeny-email-b5b.md, 1. pont): a „félbehagyva” pillanatkép képessége CSAK a kapcsolóval — a kliens
    // nélküle nem küld pillanatképet (régi szerver / KI kapcsoló: nem fogy a keret). A teljes V2 eredmény-API-t ez nem hirdeti.
    res.json({ csrfToken, ...(resultPartialEmailEnabled() || resultCombinedEmailEnabled() ? { resultOwnerBinding: true } : {}), ...(resultPartialEmailEnabled() ? { resultPartial: true } : {}), resultRoundAlias: true });
  });

  // HEALTH CHECK endpoint - Fast response for Autoscale deployment health checks
  // No database or heavy operations - just confirms server is running
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      revision: /^[a-f0-9]{40}$/i.test(process.env.RENDER_GIT_COMMIT ?? '') ? process.env.RENDER_GIT_COMMIT : null,
      timestamp: Date.now(),
      uptime: process.uptime()
    });
  });

  // Also respond to root health check (some load balancers use this)
  app.get('/health', (_req, res) => {
    res.status(200).send('OK');
  });

  // PUBLIC endpoint - Get base URL configuration
  // Frontend needs this to construct correct URLs
  app.get('/api/config', (_req, res) => {
    res.json({
      baseUrl: getBaseUrl(),
      // BACKLOG T4: a tananyag-iframe elszigetelt originje ('' = same-origin)
      materialOrigin: getMaterialOrigin(),
      environment: process.env.NODE_ENV || 'development',
    });
  });

  // BACKLOG T1 (2026-09-02): tananyag-eredmény beküldés — a címzetteket a szerver oldja fel,
  // a publikus HTML-ben nincs e-mail cím. Publikus, Origin-allowlist őr + saját rate-limit.
  // Régi anyagok (docs/specs/2026-10-17-regi-anyag-eredmeny.md): egy iskolai hálózat sok tanulója egy IP-n van → 60 / 15 perc,
  // az azonos eredményt pedig az ismétlésvédelem szűri (10 perc).
  const materialResultDedup = new ViewDedup(10 * 60 * 1000, 5000);
  type QueuedMaterialResult = { value: MaterialResultPayload; ip: string; title: string | null; fileId: string; recipients: string[]; family: boolean; learner: ResolvedLearner | null };
  // Tanulói profil (S2): a kézbesített eredmény a párosított tanuló tevékenységnaplójába is bekerül. Review #302: saját, tanuló +
  // anyag + eredmény kulcsú ismétlésvédelem (10 perc) — egy címzett pótlása vagy egy ismételt beküldés nem ír második sort.
  const learnerResultDedup = new ViewDedup(10 * 60 * 1000, 5000);
  const recordMaterialResult = (q: QueuedMaterialResult) => q.learner && learnerResultDedup.shouldRecord(`${q.learner.id}|${q.fileId}|${materialResultDedupKey(q.value, '')}`)
    ? recordLearnerActivity({ learnerId: q.learner.id, materialId: q.fileId, kind: 'result', percent: percentOf(q.value.body), summary: q.title ?? q.value.subject })
    : Promise.resolve();
  // Ismétlésvédelem CÍMZETTENKÉNT (review #281): a már értesített admin nem kap újra, a kimaradt pótolható.
  const deliverMaterialResult = (q: QueuedMaterialResult) => {
    const mail = buildMaterialResultEmail(withLearnerSubject(q.value, q.learner?.firstName), q.title, getMaterialPreviewUrl(q.fileId), { guest: !q.learner });
    return deliverToRecipients({
      recipients: q.recipients,
      baseKey: materialResultDedupKey(q.value, q.ip),
      dedup: materialResultDedup,
      // Átfogó review: a tárgy a tanuló keresztnevét tartalmazhatja — csendes küldés, a név és a cím nem kerül a naplóba.
      send: async (to) => ((await sendAdminNotification(mail.subject, q.family ? mail.html + familyMailFooter() : mail.html, to, { quiet: true, ...(q.family ? { logRecipient: FAMILY_LOG_RECIPIENT, notice: true } : {}) })) as { success?: boolean } | undefined)?.success !== false,
      scheduleRetry: (run) => { setTimeout(() => { void run().catch((e: unknown) => logger.warn('[MATERIAL-RESULT] pótlás hiba', { error: String(e) })); }, 60_000).unref(); },
      onRetryDone: (stillFailed) => logger.warn('[MATERIAL-RESULT] pótlás kész', { stillFailed }),
    });
  };
  const materialResultCoalescer = new ResultCoalescer<QueuedMaterialResult>({
    // Review #300: false → a coalescer korlátozottan újrapróbál (a frissebb állapotot nem írja felül).
    deliver: async (q) => {
      try {
        // Átfogó review: a tanuló naplója a levéltől függetlenül (a saját ismétlésvédelme miatt az újrapróba nem duplikál).
        await recordMaterialResult(q);
        if (q.family && q.recipients.length === 0) return true;
        const outcome = await deliverMaterialResult(q);
        if (!outcome.duplicate && outcome.delivered === 0) { logger.warn('[MATERIAL-RESULT] az összevárt eredményt nem sikerült elküldeni (újrapróba)'); return false; }
        return true;
      } catch (e: unknown) {
        logger.error('[MATERIAL-RESULT] összevárt küldés hiba:', e instanceof Error ? e.message : String(e));
        return false;
      }
    },
  });
  // Deploy / leállítás: a függő (még összevárt) eredmények azonnal kimennek (index.ts gracefulShutdown, az adatbázis lezárása előtt).
  flushQueuedMaterialResults = () => materialResultCoalescer.flushAll();
  // Review #300: az azonnali beküldés miatt a keret kliensenkénti (oldalbetöltés), egy iskolai NAT mögötti osztály így nem fogy ki;
  // a kliensazonosító a kliensé, ezért mellette egy tágabb IP-szintű keret véd a visszaélés ellen.
  const materialResultClientLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyGenerator: (req) => {
      const clientId = (req.body as { clientId?: unknown } | undefined)?.clientId;
      return typeof clientId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(clientId) ? `c:${clientId}` : `ip:${clientIpKey(req)}`;
    },
    message: { message: "Túl sok eredményküldés. Próbáld újra később!" },
    standardHeaders: true,
    legacyHeaders: false,
  });
  const materialResultIpLimiter = rateLimit({
    keyGenerator: clientIpKeyGenerator,
    windowMs: 15 * 60 * 1000,
    max: 900,
    message: { message: "Túl sok eredményküldés. Próbáld újra később!" },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.post('/api/material-result', materialResultIpLimiter, materialResultClientLimiter, async (req, res) => {
    try {
      const validated = normalizeMaterialResult(req.body);
      if (!validated.ok) {
        return res.status(400).json({ message: validated.error });
      }
      const { value } = validated;
      const file = await storage.getHtmlFile(value.materialId);
      if (!file) {
        return res.status(404).json({ message: "Tananyag nem található" });
      }
      const learner = value.learner ? await resolveLearner(value.learner).catch(() => null) : null;
      // Előfizetés S2d: a családi gyerek eredménye a szülőé; a feloldás hibája 500 (soha nem az admin a tartalék).
      const target = await resultRecipientsFor(learner?.id);
      const recipients = target.recipients.map((r) => r.to);
      const queued: QueuedMaterialResult = { value, ip: clientIpKey(req), title: file.title, fileId: file.id, recipients, family: target.family, learner };
      if (target.family && recipients.length === 0) {
        // A szülő nem kér levelet: az eredmény a gyerek naplójába kerül (automatikusnál összevárva), levél nem megy.
        if (value.auto) return res.status(202).json({ success: true, queued: materialResultCoalescer.submit(`${value.materialId}|${value.clientId ?? clientIpKey(req)}`, queued) });
        await recordMaterialResult(queued);
        return res.json({ success: true, delivered: 0 });
      }
      const resendStatus = isResendConfigured();
      if (!resendStatus.ok || recipients.length === 0) {
        logger.warn('[MATERIAL-RESULT] nincs konfigurált küldő/címzett', { resend: resendStatus.reason, recipients: recipients.length });
        // Átfogó review: e-mail-kiesésnél is a tanuló naplójába kerül az eredmény (riport, ismétlés).
        if (!value.auto) await recordMaterialResult(queued);
        return res.status(503).json({ message: "Az eredményküldés jelenleg nem elérhető." });
      }
      // Spec 2026-10-18-regi-anyag-eredmeny-azonnal: az automatikus beolvasás minden új állapotot azonnal küld; a levél
      // kulcsonként (anyag + kliens) összevárva megy, a legutolsó állapottal.
      if (value.auto) {
        return res.status(202).json({ success: true, queued: materialResultCoalescer.submit(`${value.materialId}|${value.clientId ?? clientIpKey(req)}`, queued) });
      }
      await recordMaterialResult(queued);
      const outcome = await deliverMaterialResult(queued);
      if (outcome.duplicate) {
        return res.json({ success: true, duplicate: true });
      }
      if (outcome.delivered === 0) {
        return res.status(502).json({ message: "Az eredményt nem sikerült elküldeni." });
      }
      // a tanuló maga küldte el (mailto) → az ugyanazon oldalbetöltés automatikus levele nem megy ki: a függő törlődik, és a
      // később beérkező automatikus beküldés sem kerül sorba (review #300)
      materialResultCoalescer.suppress(`${value.materialId}|${value.clientId ?? clientIpKey(req)}`);
      res.json({ success: true, delivered: outcome.delivered });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[MATERIAL-RESULT] hiba:', err.message);
      res.status(500).json({ message: "Hiba történt az eredmény küldésekor" });
    }
  });

  // Tanulói profil (docs/specs/2026-10-18-tanuloi-profil.md, S1): a párosított eszköz tanulója — csak keresztnév és évfolyam.
  // Átfogó review: egy iskolai NAT mögötti osztály tabletjei is beleférjenek (fókusz + 5 perces frissítés + megnyitások).
  const learnerMeLimiter = rateLimit({ keyGenerator: clientIpKeyGenerator, windowMs: 15 * 60 * 1000, max: 1500, standardHeaders: true, legacyHeaders: false });
  app.get('/api/learner/me', learnerMeLimiter, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let learner: ResolvedLearner | null;
    try {
      learner = await resolveLearner(req.get('x-learner-token'));
    } catch (error: unknown) {
      // Review #301: átmeneti adatbázishiba nem 401 — a kliens csak érvénytelen / visszavont tokennél felejti el a párosítást.
      logger.warn('[LEARNERS] profil-lekérdezési hiba', { error: error instanceof Error ? error.message : String(error) });
      return res.status(503).json({ message: "A tanulói profil átmenetileg nem érhető el." });
    }
    if (!learner) return res.status(401).json({ message: "A tanulói link érvénytelen vagy visszavonták." });
    // S3: a napi sorozat — hibánál nélküle (a profil a fontosabb)
    const streak = await learnerStreak(learner.id).catch(() => undefined);
    res.json({ firstName: learner.firstName, grade: learner.grade, ...(streak ? { streak } : {}) });
  });
  // Review #302: a Stúdió-lecke és a PDF-nézet nem a /dev/:id-n át nyílik — a kliens ezzel jelzi a megnyitást (ugyanaz a tanuló +
  // anyag kulcsú, óránkénti ismétlésvédelem, mint a /dev/:id-nél). Mellékhatás GET-en: csak ellenőrzött tokennel, korlátozva.
  app.get('/api/learner/view/:materialId', learnerMeLimiter, asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(req.params.materialId)) return res.status(400).json({ message: "Érvénytelen anyag." });
    const learner = await resolveLearner(req.get('x-learner-token')).catch(() => null);
    if (!learner) return res.status(401).json({ message: "A tanulói link érvénytelen vagy visszavonták." });
    const file = await storage.getHtmlFile(req.params.materialId);
    if (!file) return res.status(404).json({ message: "Tananyag nem található" });
    if (learnerViewDedup.shouldRecord(`${learner.id}|${file.id}`)) await recordLearnerActivity({ learnerId: learner.id, materialId: file.id, kind: 'view', summary: file.title });
    res.status(204).end();
  }));
  // Az e-mail-címek minden sikeres módosítása után a tanulók és a címek kapcsolata újraszinkronizálódik.
  app.use(['/api/extra-emails', '/api/admin/extra-emails'], (req, res, next) => {
    if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 300) void syncLearners(); });
    next();
  });

  // Játékok — katalógus és ranglista (nyilvános olvasás)
  const gamesCatalogFallback = [
    {
      id: "tsunami-english",
      title: "Szökőár szökés — Angol",
      description:
        "3–5. osztályos angol: válassz nehézséget indulás előtt. Hosszabb menetek, a körön belül egyre nehezebb kérdések és gyorsuló hullám.",
      sortOrder: 1,
      createdAt: new Date().toISOString(),
    },
    {
      id: "word-ladder-hu-en",
      title: "Szólétra (HU ↔ EN)",
      description:
        "3–5. osztályos szókincs és párosítás (HU ↔ EN). Minden jó válasz egy léc — a menet végére nehezebb feladatok.",
      sortOrder: 2,
      createdAt: new Date().toISOString(),
    },
    {
      id: "speed-quiz-math",
      title: "Gyors matek sprint",
      description: "Gyors matek kihívás: helyes válasz = pont + kombó szorzó.",
      sortOrder: 3,
      createdAt: new Date().toISOString(),
    },
    {
      id: "block-craft-quiz",
      title: "Kockavadász kvíz",
      description: "Minecraft hangulatú 2D világ: bányászat + angol kvíz.",
      sortOrder: 4,
      createdAt: new Date().toISOString(),
    },
  ];

  function isMissingGamesTableError(err: unknown): boolean {
    const code = (err as { code?: string })?.code;
    const msg = String((err as { message?: string })?.message ?? "");
    return code === "42P01" || /games_catalog|game_scores|relation .* does not exist/i.test(msg);
  }

  app.get("/api/games/catalog", async (_req, res) => {
    try {
      const rows = await gameScoreService.listGamesCatalog();
      res.json(rows);
    } catch (e) {
      if (isMissingGamesTableError(e)) {
        logger.warn("[GAMES] catalog fallback because DB table missing");
        return res.json(gamesCatalogFallback);
      }
      logger.error("[GAMES] catalog", e);
      res.status(500).json({ message: "Nem sikerült betölteni a játéklistát." });
    }
  });

  /** Nyilvános: játék kvíz-bank (Neon `game_quiz_items` + kliens statikus fallback) */
  app.get("/api/games/quiz-bank/:gameId", async (req, res) => {
    try {
      const gameId = typeof req.params.gameId === "string" ? req.params.gameId : "";
      // Kanban #101: opcionális évfolyam-változat. Hiányzó paraméter → a teljes bank (bájtra a régi válasz); bármi más, mint egy
      // 0–12 egész → 400, a szolgáltatás hívása nélkül (nincs gyorsítótár-bejegyzés érvénytelen kulccsal).
      const rawClassroom = req.query.classroom;
      let classroom: number | undefined;
      if (rawClassroom !== undefined) {
        if (typeof rawClassroom !== "string" || !QUIZ_BANK_CLASSROOM_RE.test(rawClassroom)) {
          // A hibaválasz nem újraérvényesíthető tartalom: no-store (review #101 A4; a Vercel a quiz-bank útvonalra no-cache-t tesz).
          res.setHeader("Cache-Control", "no-store");
          return res.status(400).json({ message: "Érvénytelen évfolyam (0–12)." });
        }
        classroom = Number(rawClassroom);
      }
      // #67: a kész válasz gyorsítótárból, előre tömörítve (a régi út kérésenként minden lecke teljes JSON-ját olvasta → OOM).
      const freeOnly = await freeContentOnly(req); // F1: jogosultság nélkül csak az ingyenes anyagok kérdései
      const cached = await gameQuizBankService.gameQuizBankResponse(gameId, classroom, freeOnly);
      if (!cached) { res.setHeader("Cache-Control", "no-store"); return res.json({ gameId, items: [] }); }
      // Kanban #101: feltételes kérés. A válasz nyilvános és felhasználótól független (nem olvas munkamenetet); `no-cache`:
      // minden használat előtt újraérvényesít (a bank naponta többször frissül), a változatlanra 304 megy test nélkül.
      res.vary("Accept-Encoding");
      res.setHeader("Cache-Control", contentPaywallEnabled() ? "private, no-cache" : "no-cache");
      res.setHeader("ETag", cached.etag);
      if (etagMatches(req.headers["if-none-match"], cached.etag)) return res.status(304).end();
      res.type("json");
      if (req.acceptsEncodings("gzip")) {
        // A compression réteg a már kódolt választ nem tömöríti újra.
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Content-Length", String(cached.gzip.length));
        return res.end(cached.gzip);
      }
      return res.send(gunzipSync(cached.gzip));
    } catch (e) {
      if (!res.headersSent) res.setHeader("Cache-Control", "no-store");
      // AUDIT 2026-09-01: csak a hiányzó tábla esetén fallback; más DB-hiba ne legyen néma 200
      if (isMissingGamesTableError(e)) {
        return res.json({ gameId: typeof req.params.gameId === "string" ? req.params.gameId : "", items: [] });
      }
      logger.error("[GAMES] quiz-bank", e);
      res.status(500).json({ message: "Nem sikerült betölteni a kvízbankot." });
    }
  });

  /**
   * Admin: AI-vel generál `count` db (alap: 10) kvíz-tételt egy tananyaghoz.
   * Forrás: `htmlFiles[id]` HTML-tartalma → Claude → strukturált JSON →
   * insert `gameQuizItems`-be (gameId="space-asteroid-quiz" alibi).
   * A material-quizzes endpoint utána automatikusan visszaadja az adott
   * osztály összes játékához.
   */
  app.post("/api/admin/materials/:id/generate-quiz", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) return res.status(400).json({ message: "Hiányzó tananyag ID." });
      // count: number ÉS numerikus string is elfogadott; minden más 400.
      const rawCount = req.body?.count;
      let countRaw = 10;
      if (rawCount !== undefined) {
        const n = typeof rawCount === "number" ? rawCount : typeof rawCount === "string" ? parseInt(rawCount, 10) : NaN;
        if (!Number.isFinite(n) || n < 3 || n > 20) {
          return res.status(400).json({ message: "A count 3 és 20 közötti szám legyen." });
        }
        countRaw = n;
      }
      const result = await generateMaterialQuiz(id, countRaw, req.user!.id);
      return res.json(result);
    } catch (e) {
      if (e instanceof QuizMaterialNotFound) return res.status(404).json({ message: e.message });
      logger.error("[GAMES] generate-quiz", e);
      const msg = e instanceof Error ? e.message : "Ismeretlen hiba.";
      return res.status(500).json({ message: msg });
    }
  });

  /**
   * Nyilvános: a megadott osztály legutóbbi N (alap: 3) tananyagához kapcsolt
   * kvíz-tételek. Játék-specifikus, "személyre szabott" kérdésekhez (Space
   * Asteroid Quiz, BlockCraft, Brain Rot, Tsunami stb.). Ha az osztálynak
   * nincs anyaga vagy nincs csatolt kvíz, `items: []` üres tömböt ad vissza,
   * és a kliens statikus fallbackre vált.
   *
   * NB: a lekérdezés gameId-tól FÜGGETLEN — minden játék közösen használja
   * ugyanazt a pool-t, és kliens-oldalon szűr `topic` alapján (pl. Speed
   * Quiz Math csak `topic === "math"`).
   */
  app.get("/api/games/material-quizzes", async (req, res) => {
    try {
      const classroomRaw =
        typeof req.query.classroom === "string" ? parseInt(req.query.classroom, 10) : NaN;
      const limitRaw = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 3;
      if (!Number.isFinite(classroomRaw) || classroomRaw < 0 || classroomRaw > 12) {
        return res.status(400).json({ message: "classroom 0–12 között legyen." });
      }
      const limit = Number.isFinite(limitRaw) ? limitRaw : 3;
      const lessonId = typeof req.query.lessonId === "string" && req.query.lessonId.length <= 128 ? req.query.lessonId : undefined;
      const visible = lessonId === undefined || await mayReadLesson(req, lessonId); // F8: más család leckéje nem létezik
      const result = visible ? await gameQuizBankService.listLatestMaterialQuizzes(classroomRaw, limit, lessonId, await freeContentOnly(req)) : { classroom: classroomRaw, materials: [], items: [] };
      if (contentPaywallEnabled()) res.setHeader("Cache-Control", "private, no-store");
      res.json({
        classroom: result.classroom,
        materials: result.materials,
        items: result.items.map((r) => ({
          id: r.id,
          tier: r.tier,
          topic: r.topic,
          prompt: r.prompt,
          options: r.options,
          correctIndex: r.correctIndex,
          // T-1: a magyarázat is menjen ki, különben a játék némán büntet.
          explanation: r.explanation,
          sourceMaterialId: r.sourceMaterialId,
          questionVersion: r.questionVersion,
          feedbackPerOption: r.feedbackPerOption,
          coversConceptIds: r.coversConceptIds,
          // Kanban #84: a forrás-lecke valódi tantárgya (opcionális; ismeretlennél a mező hiányzik).
          subject: r.subject,
        })),
      });
    } catch (e) {
      if (isMissingGamesTableError(e)) {
        return res.json({ classroom: 0, materials: [], items: [] });
      }
      logger.error("[GAMES] material-quizzes", e);
      res.status(500).json({ message: "Nem sikerült betölteni a tananyag-kvízeket." });
    }
  });

  app.get("/api/games/leaderboard", async (req, res) => {
    try {
      const gameId = typeof req.query.gameId === "string" ? req.query.gameId : "";
      const difficulty =
        typeof req.query.difficulty === "string" ? req.query.difficulty : "normal";
      const limitRaw = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 20;
      const limit = Number.isFinite(limitRaw) ? limitRaw : 20;
      if (!gameId || !["easy", "normal", "hard"].includes(difficulty)) {
        return res.status(400).json({ message: "Érvénytelen gameId vagy difficulty." });
      }
      const board = await gameScoreService.getLeaderboard(gameId, difficulty, limit);
      res.json(board);
    } catch (e) {
      if (isMissingGamesTableError(e)) {
        logger.warn("[GAMES] leaderboard fallback because DB table missing");
        return res.json([]);
      }
      logger.error("[GAMES] leaderboard", e);
      res.status(500).json({ message: "Ranglista hiba." });
    }
  });

  // Google + e-mail lista (feliratkozás vagy extra e-mail) — szinkron jogosultság
  app.get("/api/games/sync-eligibility", async (req: Request, res) => {
    try {
      if (!req.isAuthenticated() || !req.user) {
        return res.json({ eligible: false, reason: "not_logged_in" as const });
      }
      const sessionUser = req.user as User;
      const user = (await storage.getUser(sessionUser.id)) ?? sessionUser;
      const result = await gameScoreService.getGameSyncEligibility(user);
      res.json(result);
    } catch (e) {
      logger.error("[GAMES] sync-eligibility", e);
      res.status(500).json({ message: "Hiba." });
    }
  });

  const submitGameScoreSchema = z.object({
    gameId: z.string().min(1).max(64),
    difficulty: z.enum(["easy", "normal", "hard"]),
    runXp: z.number().int().min(0).max(200000),
    runStreak: z.number().int().min(0).max(10000),
    runSeconds: z.number().int().min(0).max(86400),
    // JM0: opcionális újraküldés-azonosító (régi kliens nélküle is működik); NEM csalásvédelem.
    runId: z.string().uuid().optional(),
  });
  const gameScoreUserLimiter = createGameScoreUserLimiter();
  const scoreRunDedup = new ScoreRunDedup<Awaited<ReturnType<typeof gameScoreService.submitGameScore>>>();

  app.post("/api/games/score", isAuthenticated, gameScoreUserLimiter, async (req: Request, res) => {
    try {
      const parsed = submitGameScoreSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: fromError(parsed.error).toString() });
      }
      const sessionUser = req.user as User;
      const user = (await storage.getUser(sessionUser.id)) ?? sessionUser;
      const el = await gameScoreService.getGameSyncEligibility(user);
      if (!el.eligible) {
        return res.status(403).json({
          message:
            "Csak Google bejelentkezéssel és értesítő e-mail listán szereplő címmel menthető a pont.",
          reason: el.reason,
        });
      }
      const { runId, ...scoreInput } = parsed.data;
      const write = () => gameScoreService.submitGameScore({ userId: user.id, ...scoreInput });
      if (!runId) {
        return res.json(await write());
      }
      // JM0: azonos runId + azonos tartalom → ugyanaz a válasz írás nélkül; eltérő tartalom → 409.
      const fingerprint = `${scoreInput.gameId}|${scoreInput.difficulty}|${scoreInput.runXp}|${scoreInput.runStreak}|${scoreInput.runSeconds}`;
      const outcome = await scoreRunDedup.run(`${user.id}|${runId}`, fingerprint, write);
      if (outcome.kind === "conflict") {
        return res.status(409).json({ message: "Ez a futás-azonosító már más tartalommal szerepel." });
      }
      if (outcome.kind === "duplicate") {
        return res.json({ ...outcome.value, ok: true, duplicate: true });
      }
      res.json(outcome.value);
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "invalid_difficulty") {
        return res.status(400).json({ message: "Érvénytelen nehézség." });
      }
      const code = (e as { code?: string })?.code;
      if (code === "23503") {
        return res.status(400).json({ message: "Ismeretlen játék azonosító." });
      }
      logger.error("[GAMES] score submit", e);
      res.status(500).json({ message: "Mentés sikertelen." });
    }
  });

  // PUBLIC endpoint - Get VAPID public key for push notifications
  app.get('/api/push/vapid-public-key', (req, res) => {
    const publicKey = process.env.PUBLIC_VAPID_KEY;
    if (!publicKey) {
      return res.status(503).json({
        message: 'Push notifications are not configured'
      });
    }
    res.json({ publicKey });
  });

  // Admin extra email management routes (NO AUTH - user management removed)
  // Tanulói profil (docs/specs/2026-10-18-tanuloi-profil.md, S4): tanulónkénti összesítő, párosító link, visszavonás, heti próba.
  const pairLinkOf = (id: string, version: number) => { const t = learnerTokenFor(id, version); return t ? `${getBaseUrl()}/?t=${t}` : null; };
  adminRouter.get("/learners", async (_req, res) => {
    try {
      const list = await buildLearnerReports();
      // „Mai felfedezés” hírlevél (S1): az érdeklődés és a kapcsoló a tanulónál.
      const prefs = new Map((await db.select({ id: learners.id, interests: learners.interests, newsletter: learners.newsletter }).from(learners)).map(p => [p.id, p]));
      res.setHeader('Cache-Control', 'no-store');
      res.json(list.map(o => ({ id: o.id, name: o.name, grade: o.grade, emails: o.emails, report: o.report, pairLink: pairLinkOf(o.id, o.tokenVersion),
        interests: prefs.get(o.id)?.interests ?? [], newsletter: prefs.get(o.id)?.newsletter ?? false })));
    } catch (error: unknown) {
      logger.error('[LEARNERS] összesítő hiba:', error instanceof Error ? error.message : String(error));
      res.status(500).json({ message: "A tanulói összesítő nem érhető el." });
    }
  });
  // „Mai felfedezés” hírlevél (docs/specs/2026-10-19-mai-felfedezes-hirlevel.md, S1): érdeklődés és kapcsoló — csak admin (adminRouter),
  // CSRF-fel. A naplóba sem név, sem címke nem kerül.
  adminRouter.patch("/learners/:id", async (req, res) => {
    try {
      const body = (req.body ?? {}) as { interests?: unknown; newsletter?: unknown };
      const patch: { interests?: string[]; newsletter?: boolean } = {};
      if (body.interests !== undefined) {
        const interests = normalizeInterests(body.interests);
        if (!interests) return res.status(400).json({ message: `Legfeljebb ${NEWSLETTER_LIMITS.tags} érdeklődési címke, egyenként legfeljebb ${NEWSLETTER_LIMITS.tagChars} karakter.` });
        patch.interests = interests;
      }
      if (body.newsletter !== undefined) {
        if (typeof body.newsletter !== "boolean") return res.status(400).json({ message: "A hírlevél-kapcsoló értéke igaz vagy hamis." });
        patch.newsletter = body.newsletter;
      }
      if (!Object.keys(patch).length) return res.status(400).json({ message: "Nincs módosítandó mező." });
      const [row] = await db.update(learners).set({ ...patch, updatedAt: new Date() }).where(eq(learners.id, req.params.id))
        .returning({ interests: learners.interests, newsletter: learners.newsletter });
      if (!row) return res.status(404).json({ message: "A tanuló nem található." });
      res.json(row);
    } catch (error: unknown) {
      // Review #312: a Drizzle-üzenet a lekérdezés paramétereit (a címkéket) is tartalmazhatja — csak a hiba fajtája és kódja.
      logger.error('[LEARNERS] hírlevél-beállítás hiba:', error instanceof Error ? `${error.name}${(error as { code?: unknown }).code ? ` (${String((error as { code?: unknown }).code)})` : ""}` : "ismeretlen");
      res.status(500).json({ message: "A mentés nem sikerült." });
    }
  });
  adminRouter.post("/learners/:id/rotate", async (req, res) => {
    try {
      await rotateLearnerToken(req.params.id);
      const [row] = await db.select({ id: learners.id, tokenVersion: learners.tokenVersion }).from(learners).where(eq(learners.id, req.params.id));
      if (!row) return res.status(404).json({ message: "A tanuló nem található." });
      res.json({ pairLink: pairLinkOf(row.id, row.tokenVersion) });
    } catch (error: unknown) {
      logger.error('[LEARNERS] visszavonás hiba:', error instanceof Error ? error.message : String(error));
      res.status(500).json({ message: "A visszavonás nem sikerült." });
    }
  });
  // Spec 2026-10-21-tanulo-parositas („Kiegészítés”): párosítási útmutató a gyerekeknek (saját link) és a szülőknek.
  adminRouter.post("/learners/pairing-guide", async (_req, res) => {
    try {
      res.json(await sendPairingGuides());
    } catch (error: unknown) {
      logger.error('[LEARNERS] párosítási útmutató hiba:', error instanceof Error ? error.name : "ismeretlen");
      res.status(500).json({ message: "Az útmutató küldése nem sikerült." });
    }
  });
  adminRouter.post("/learners/weekly-summary", async (_req, res) => {
    try {
      res.json(await runWeeklySummary());
    } catch (error: unknown) {
      logger.error('[LEARNERS] heti összefoglaló hiba:', error instanceof Error ? error.message : String(error));
      res.status(500).json({ message: "A heti összefoglaló nem ment el." });
    }
  });

  adminRouter.get("/extra-emails", async (_req, res) => {
    try {
      const extraEmails = await storage.getActiveExtraEmails();
      res.json(extraEmails);
    } catch (error: unknown) {
      logger.error("Error fetching extra emails:", error);
      res.status(500).json({ message: "Nem sikerült lekérni az extra email címeket" });
    }
  });

  adminRouter.post("/extra-emails", async (req, res) => {
    try {
      // NO AUTH - Removed authentication
      const { email, classrooms } = req.body;

      if (!email || typeof email !== 'string') {
        return res.status(400).json({ message: "Email cím megadása kötelező" });
      }

      if (!Array.isArray(classrooms) || classrooms.length === 0) {
        return res.status(400).json({ message: "Legalább egy osztály kiválasztása kötelező" });
      }

      // Validate all classrooms are valid numbers 0-12 (0=Programming, 1-12=Grades)
      if (!classrooms.every((c: unknown) => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 12)) {
        return res.status(400).json({ message: "Minden osztálynak 0 és 12 között kell lennie" });
      }

      // Email validáció
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        return res.status(400).json({ message: "Érvénytelen email cím formátum" });
      }

      if (await mailSwitchedOff(email)) return res.status(409).json({ message: "Ez a cím leiratkozott a levelekről, vagy a levelek nem értek célba, ezért nem adható hozzá." });
      // NO AUTH - No creator ID
      const extraEmail = await storage.addExtraEmail(email.trim(), classrooms, null);
      res.json(extraEmail);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error("Error adding extra email:", error);
      if (err.message?.includes('duplicate') || err.message?.includes('unique')) {
        return res.status(400).json({ message: "Ez az email cím már hozzá van adva" });
      }
      res.status(500).json({ message: "Nem sikerült hozzáadni az email címet" });
    }
  });

  adminRouter.delete("/extra-emails/:id", async (req, res) => {
    try {
      const success = await storage.deleteExtraEmail(req.params.id);
      if (!success) {
        return res.status(404).json({ message: "Email cím nem található" });
      }
      res.status(204).send();
    } catch (error: unknown) {
      logger.error("Error deleting extra email:", error);
      res.status(500).json({ message: "Nem sikerült törölni az email címet" });
    }
  });

  // PUBLIC email subscription route (no authentication required)
  // Anyone can subscribe to email notifications
  // SEC-06: no enumeration — a known address gets the same answer as a new one (server/subscribe-email.ts).
  // SEC-06b: SUBSCRIBE_CONFIRM=on mellett kétlépcsős — idegen cím nem iratkoztatható fel (alapból KI).
  const subscribeConfirm = createSubscribeConfirm({
    isSubscribed: async (email) => (await storage.getActiveExtraEmails()).some((e) => e.email.toLowerCase() === email.toLowerCase()),
    subscribe: ({ email, classrooms }) => storage.confirmExtraEmail(email, classrooms),
    send: (to, mail) => sendPrivateEmail(to, mail, "Feliratkozást megerősítő levél"),
    mailReady: () => isResendConfigured().ok,
  });
  app.post("/api/subscribe-email", createSubscribeEmailHandler({
    addExtraEmail: (email, classrooms, addedBy) => storage.addExtraEmail(email, classrooms, addedBy),
    confirmation: { enabled: () => subscribeConfirmEnabled(), request: subscribeConfirm.request },
  }));
  app.post("/api/subscribe-email/confirm", subscribeConfirm.confirm);
  registerUnsubscribe(app);

  // PUBLIC HTML file routes (viewing)
  // Anyone can view materials without authentication
  // Helper function to invalidate HTML files cache
  const invalidateHtmlFilesCache = async () => {
    try {
      const cache = getHtmlFilesCache();
      cache.invalidate();
    } catch (error) {
      // Cache module might not be available, ignore
      logger.warn("[CACHE] Failed to invalidate cache:", error);
    }
  };

  app.get("/api/html-files", async (_req, res) => {
    try {
      // Spec 2026-11-03-fooldal-sebesseg: elavult listánál azonnali válasz + egyetlen háttér-újraépítés; az egyidejű kérések egy építésen
      // osztoznak. Tanmenet-rendezés (docs/specs/2026-10-17-tanmenet-rendezes.md): anyagonként a NAT 2020 mintatanmenet szerinti pozíció.
      const files = await getHtmlFilesCache().getOrBuild(
        async () => withCurriculum(await storage.getAllHtmlFiles(), loadCurriculumContent, loadStoredSubjects),
        (error) => logger.warn("[html-files] A háttér-újraépítés nem sikerült, az előző lista marad:", error),
      );
      // Spec 2026-09-20: nincs max-age — a mobil böngésző 60 mp-ig a saját cache-éből mutatta a régi
      // listát; a no-cache + ETag (express) 304-gyel olcsó marad, de mindig a friss listát adja.
      res.set('Cache-Control', 'no-cache, must-revalidate');
      res.json(files);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Phase 7: Advanced Search - PostgreSQL ILIKE search (case-insensitive)
  app.get("/api/html-files/search", async (req, res) => {
    try {
      const query = req.query.q as string;
      if (!query || query.trim().length === 0) {
        return res.status(400).json({ message: "Search query is required" });
      }

      // Sanitize null bytes that cause PostgreSQL errors
      const sanitizedQuery = query.replace(/\0/g, '');

      // PostgreSQL ILIKE for case-insensitive pattern search.
      // SECURITY/PERF: cap the pattern length so an anonymous caller cannot turn a huge
      // query string into an expensive scan.
      const searchPattern = `%${sanitizedQuery.slice(0, 200)}%`;

      // PERF: never select `content` here — a material can hold a 100MB base64 PDF and this
      // public endpoint returns up to 50 rows. The list view only needs metadata, exactly
      // like storage.getAllHtmlFiles().
      const results = await db
        .select({
          id: htmlFiles.id,
          userId: htmlFiles.userId,
          title: htmlFiles.title,
          content: sql<string>`''`.as('content'),
          description: htmlFiles.description,
          classroom: htmlFiles.classroom,
          contentType: htmlFiles.contentType,
          displayOrder: htmlFiles.displayOrder,
          createdAt: htmlFiles.createdAt,
        })
        .from(htmlFiles)
        .where(and(publicMaterial, or(
          ilike(htmlFiles.title, searchPattern),
          ilike(htmlFiles.description, searchPattern)
        )))
        .orderBy(desc(htmlFiles.createdAt))
        .limit(50);

      res.json(results);
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      logger.error("Search error:", { error: errMsg });
      // SECURITY: don't echo the raw database error back to an anonymous caller
      res.status(500).json({ message: "A keresés jelenleg nem érhető el" });
    }
  });

  app.get("/api/html-files/:id", async (req, res) => {
    try {
      const file = await storage.getHtmlFile(req.params.id);
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }
      // ADMIN-TARGY-FELULIRAS: who set the subject override is admin audit data, not public.
      const { subjectOverrideBy: _overrideBy, accessLevel, familyId: _familyId, ...publicFile } = file;
      if (res.locals.familyMaterial) return res.json({ ...publicFile, ticket: issueTicket(file.id) }); // F8: a jogosultságot az őr ellenőrizte
      // Előfizetés F1: a zárt anyag címe és leírása nyilvános, a tartalma nem; a jogosult a kerethez / PDF-hez rövid életű jegyet kap.
      if (contentPaywallEnabled() && accessLevel === 'paid') {
        res.setHeader('Cache-Control', 'private, no-store');
        return res.json(await mayOpenPaid(req) ? { ...publicFile, ticket: issueTicket(file.id) } : { ...publicFile, content: '', locked: true });
      }
      res.json(publicFile);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY route - Create new material
  app.post("/api/html-files", isAuthenticatedAdmin, async (req: Request, res) => {
    logger.info('[UPLOAD] POST /api/html-files request received, body keys:', Object.keys(req.body || {}), 'content length:', req.body?.content?.length || 0);

    try {
      // Admin authentication required
      const userId = req.user!.id;
      logger.info('🔵 [UPLOAD] Admin user:', userId)

      logger.info('🔵 [UPLOAD] Starting validation...');
      logger.info('🔵 [UPLOAD] Content length BEFORE validation:', req.body?.content?.length);
      const result = insertHtmlFileSchema.safeParse(req.body);
      if (!result.success) {
        logger.info('❌ [UPLOAD] Validation failed:', fromError(result.error).toString());
        return res.status(400).json({
          message: fromError(result.error).toString(),
        });
      }
      logger.info('✅ [UPLOAD] Validation passed!');
      logger.info('🔵 [UPLOAD] Content length AFTER validation:', result.data.content?.length);

      // Server-side validation: Check content size (plain text HTML, not base64)
      // Use Buffer.byteLength to get actual byte size, not character count
      if (result.data.content) {
        const contentSizeBytes = Buffer.byteLength(result.data.content, 'utf8');
        if (contentSizeBytes > MAX_FILE_SIZE_BYTES) {
          logger.info(`[HTML UPLOAD] ❌ Rejected: Content too large (${(contentSizeBytes / 1_000_000).toFixed(2)}MB, max ${MAX_FILE_SIZE_MB}MB)`);
          return res.status(413).json({
            message: `A tartalom mérete túl nagy. Maximum ${MAX_FILE_SIZE_MB}MB megengedett. A feltöltött tartalom: ${(contentSizeBytes / 1_000_000).toFixed(2)}MB`
          });
        }
      }

      // Extract and validate classroom from title
      const classroomFromTitle = extractClassroomFromTitle(result.data.title);

      // Determine final classroom: title > validated body > default (1)
      let classroom: number;
      if (classroomFromTitle !== null) {
        classroom = classroomFromTitle;
        logger.info(`[HTML UPLOAD] Using classroom from title: ${classroom}`);
      } else if (result.data.classroom !== undefined && result.data.classroom >= 0 && result.data.classroom <= 12) {
        // Use validated classroom from schema (already validated by insertHtmlFileSchema)
        classroom = result.data.classroom;
        logger.info(`[HTML UPLOAD] Using classroom from body: ${classroom}`);
      } else {
        // Default to 1st grade if no classroom specified
        classroom = 1;
        logger.warn(`[HTML UPLOAD] ⚠️ No classroom found in title or body. Defaulting to 1. osztály for: "${result.data.title}"`);
      }

      logger.info('🔵 [UPLOAD] Creating file in database...');
      // New generated HTML carries a program-derived grade; creator/title metadata cannot override it.
      if (hasHtmlLessonData(result.data.content)) {
        const { readHtmlLessonData } = await import('../shared/lesson-html-data');
        const { verifyLessonMethodHtml } = await import('./improve/verify-lesson-method');
        const verification = verifyLessonMethodHtml(result.data.content);
        if (!verification.ok) return res.status(422).json({ message: verification.problems.join('; ') });
        classroom = readHtmlLessonData(result.data.content).classroom;
      }

      const file = await storage.createHtmlFile(result.data, userId, classroom);
      logger.info('✅ [UPLOAD] File created in DB:', file.id);

      logger.info('🔵 [UPLOAD] Sending response...');
      // Invalidate cache immediately to ensure new file appears in list
      await invalidateHtmlFilesCache();

      // Return response immediately before sending emails (non-blocking)
      res.status(201).json(file);
      logger.info('✅ [UPLOAD] Response sent successfully!');

      // Trigger event-driven backup (debounced, non-blocking)
      triggerEventBackup();

      // Send email notifications in background (fire-and-forget)
      (async () => {
        try {
          const resendState = isResendConfigured();
          if (!resendState.ok) {
            logger.error(`[EMAIL] Resend nincs megfelelően konfigurálva: ${resendState.reason}`);
            return;
          }

          logger.info(`[EMAIL] Email címek összegyűjtése értesítésekhez (${classroom}. osztály anyaghoz)...`);

          // Get email subscriptions for this classroom
          const emailSubs = await storage.getActiveEmailSubscriptions();
          const classroomSubs = emailSubs.filter(sub => sub.classrooms.includes(classroom));
          logger.info(`[EMAIL] ${classroomSubs.length} feliratkozott felhasználó található (${classroom}. osztály)`);

          // Get extra email addresses for this classroom
          const extraEmails = await storage.getActiveExtraEmails();
          const classroomExtraEmails = extraEmails.filter(extra => extra.classrooms.includes(classroom));
          logger.info(`[EMAIL] ${classroomExtraEmails.length} extra email cím található (${classroom}. osztály)`);

          // Combine all email recipients for this classroom
          const allRecipients = [
            ...classroomSubs.map(sub => ({
              email: sub.email,
              name: sub.user ? `${sub.user.firstName || ''} ${sub.user.lastName || ''}`.trim() || 'Felhasználó' : 'Felhasználó'
            })),
            ...classroomExtraEmails.map(extra => ({
              email: extra.email,
              name: 'Kedves Felhasználó'
            }))
          ];

          // Remove duplicates by email
          const uniqueRecipients = Array.from(
            new Map(allRecipients.map(r => [r.email, r])).values()
          );

          logger.info(`[EMAIL] Összesen ${uniqueRecipients.length} címzett található (${classroom}. osztály)`);

          if (uniqueRecipients.length === 0) {
            logger.info('[EMAIL] Nincs címzett, email küldés kihagyva');
          } else {
            logger.info(`[EMAIL] Email értesítések küldése ${uniqueRecipients.length} címre (háttérben, rate limit: 500ms/email)...`);

            // Send emails with rate limiting: 500ms delay between each to respect Resend's 2 req/sec limit
            let successful = 0;
            let failed = 0;

            for (let i = 0; i < uniqueRecipients.length; i++) {
              const recipient = uniqueRecipients[i];
              try {
                await sendNewMaterialNotification(
                  recipient.email,
                  recipient.name,
                  file.title,
                  file.description,
                  file.id
                );
                successful++;
                logger.info(`[EMAIL] ✓ Email sikeresen elküldve (${i + 1}/${uniqueRecipients.length}): ${maskEmail(recipient.email)}`);
              } catch (err: unknown) {
                const errTyped = err instanceof Error ? err : new Error(String(err));
                failed++;
                logger.error('[EMAIL] ✗ Hiba email küldéskor:', maskEmail(recipient.email), 'error:', errTyped.message);
              }

              // Add 500ms delay between emails to respect rate limits (2 req/sec = 500ms minimum)
              if (i < uniqueRecipients.length - 1) {
                await new Promise(resolve => setTimeout(resolve, 500));
              }
            }

            logger.info(`[EMAIL] ✅ Email küldés befejezve: ${successful} sikeres, ${failed} sikertelen`);
          }
        } catch (emailError) {
          logger.error('[EMAIL] ❌ Email értesítések küldési hiba:', emailError);
        }
      })().catch(err => {
        logger.error('[EMAIL] ❌ Háttér email küldési hiba:', err);
      });

      // Send push notifications in background (fire-and-forget)
      setImmediate(() => {
        sendPushNewMaterial(file.title, file.id).catch((err) => {
          logger.error('[PUSH] ❌ Push értesítés küldési hiba:', err);
        });
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY route - Update material
  // #1986: külön tananyagcsoportok (6-osztályos gimnáziumi felvételi) — saját csoportok és admin-tagság.
  registerTrackRoutes(app, { pool: dbPool, invalidateFiles: invalidateHtmlFilesCache });
  // ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): stored card-subject override (admin, audit, cache emptied).
  registerMaterialSubjectRoutes(app, { guard: isAuthenticatedAdmin, save: setMaterialSubjectOverride, invalidateFiles: invalidateHtmlFilesCache });

  app.patch("/api/html-files/:id", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      // Admin authentication required
      const userId = req.user!.id;

      const updates: { title?: string; description?: string; classroom?: number; displayOrder?: number } = {};

      // Handle title update - allow any non-empty title when editing
      if (req.body.title !== undefined) {
        if (typeof req.body.title !== 'string' || req.body.title.trim().length === 0) {
          return res.status(400).json({ message: "A cím nem lehet üres" });
        }
        updates.title = req.body.title.trim();
      }

      // Handle classroom update - independent of title
      if (req.body.classroom !== undefined) {
        const classroom = parseInt(req.body.classroom, 10);
        if (isNaN(classroom) || classroom < 0 || classroom > 12) {
          return res.status(400).json({
            message: "Az osztály értékének 0 és 12 között kell lennie"
          });
        }
        // #1986 (review #582): csoportos anyag évfolyama nem állítható el a csoport tartalmi évfolyamáról (gimi6 → 6.).
        const tracked = await dbPool.query<{ tracks: string[] }>(`SELECT tracks FROM html_files WHERE id = $1`, [req.params.id]);
        const clash = (tracked.rows[0]?.tracks ?? []).map((t) => trackOption(t)).find((o) => o && o.contentGrade !== classroom);
        if (clash) {
          return res.status(400).json({ message: `Ez az anyag a(z) „${clash.label}” csoportban van, ezért ${clash.contentGrade}. osztályos marad — előbb vedd ki a csoportból.` });
        }
        updates.classroom = classroom;
      }

      // Handle description update
      if (req.body.description !== undefined) {
        updates.description = req.body.description === '' ? null : req.body.description;
      }

      // Handle displayOrder update
      if (req.body.displayOrder !== undefined) {
        const order = parseInt(req.body.displayOrder, 10);
        if (!isNaN(order)) {
          updates.displayOrder = order;
        }
      }

      // Ensure we have at least one update
      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ message: "Nincs módosítandó mező" });
      }

      // Az évfolyam Studio-leckénél a lecke adatában és a forrásjegyzékben is — egy tranzakcióban, a többi mezővel együtt
      // (docs/specs/2026-11-16-tananyag-evfolyam-modositas.md).
      const { classroom: newClassroom, ...rest } = updates;
      const updatedFile = newClassroom === undefined
        ? await storage.updateHtmlFile(req.params.id, userId, updates)
        : await db.transaction(async (tx) => {
          const [exists] = await tx.select({ id: htmlFiles.id }).from(htmlFiles).where(eq(htmlFiles.id, req.params.id));
          if (!exists) return null;
          await setMaterialClassroomTx(tx, [req.params.id], newClassroom);
          const [row] = Object.keys(rest).length
            ? await tx.update(htmlFiles).set(rest).where(eq(htmlFiles.id, req.params.id)).returning()
            : await tx.select().from(htmlFiles).where(eq(htmlFiles.id, req.params.id));
          return row ?? null;
        });
      if (!updatedFile) {
        return res.status(404).json({ message: "Fájl nem található vagy nem engedélyezett" });
      }

      await invalidateHtmlFilesCache();
      res.json(updatedFile);

      // Trigger event-driven backup (debounced, non-blocking)
      triggerEventBackup();
    } catch (error: unknown) {
      if (error instanceof MaterialClassroomError) return res.status(error.status).json({ message: error.message });
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY route - Batch update display order
  app.post("/api/html-files/reorder", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      // Admin authentication required
      const userId = req.user!.id;

      // Validate request body: array of {id, displayOrder}
      const { items } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: "Items array is required" });
      }

      // Validate each item
      for (const item of items) {
        // Hibavadászat B6: egész, int32 tartományú sorrend — a módosítás előtt, hogy ne alkalmazódjon félig
        if (!item || !item.id || typeof item.displayOrder !== 'number' || !Number.isInteger(item.displayOrder) || Math.abs(item.displayOrder) > 2147483647) {
          return res.status(400).json({
            message: "Each item must have id and an integer displayOrder"
          });
        }
      }

      logger.info(`[REORDER] Updating display order for ${items.length} materials`);

      // Update each file's display order
      // AUDIT 2026-09-01: N párhuzamos (get+update) lekérdezés a 10-es poolt kimerítette;
      // 5-ös blokkokban, szekvenciálisan.
      const results: Awaited<ReturnType<typeof storage.updateHtmlFile>>[] = [];
      try {
        const CHUNK = 5;
        for (let i = 0; i < items.length; i += CHUNK) {
          const chunk = items.slice(i, i + CHUNK);
          // Review #413: a blokk MINDEN elindított írását megvárjuk (allSettled) — különben a `finally` érvénytelenítése után még
          // befejeződő írás részleges sorrendet hagyna a gyorsítótárban.
          const settled = await Promise.allSettled(
            chunk.map(item =>
              storage.updateHtmlFile(item.id, userId, { displayOrder: item.displayOrder })
            )
          );
          const failed = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
          if (failed) throw failed.reason;
          results.push(...settled.map(r => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof storage.updateHtmlFile>>>).value));
        }
      } finally {
        // hiba esetén is: a már alkalmazott részmódosítás ne maradjon gyorsítótárazott régi sorrenddel
        await invalidateHtmlFilesCache();
      }

      const successCount = results.filter(r => r !== null).length;
      logger.info(`[REORDER] ✅ Updated ${successCount}/${items.length} materials`);

      res.json({
        success: true,
        updated: successCount,
        total: items.length
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[REORDER] ❌ Error:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY route - Delete material
  app.delete("/api/html-files/:id", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      // Admin authentication required
      const userId = req.user!.id;
      const materialId = req.params.id;
      const deleted = await storage.deleteHtmlFile(materialId, userId);
      if (!deleted) {
        return res.status(404).json({ message: "File not found or unauthorized" });
      }

      // CRITICAL: Set cache-control headers to prevent browser caching of deletion
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      
      // Invalidate cache after successful deletion (if function exists)
      try {
        if (typeof invalidateHtmlFilesCache === 'function') {
          await invalidateHtmlFilesCache();
        }
      } catch (cacheError: unknown) {
        const cacheErrorTyped = cacheError instanceof Error ? cacheError : new Error(String(cacheError));
        logger.warn('[DELETE] Cache invalidation warning:', cacheErrorTyped.message);
      }

      res.status(204).send();

      // Trigger event-driven backup (debounced, non-blocking)
      triggerEventBackup();
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY route - Send email notification for a specific material
  app.post("/api/html-files/:id/send-email", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      const userId = req.user!.id;

      const { email } = req.body;
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        return res.status(400).json({ message: "Érvényes email cím megadása kötelező" });
      }

      // Get the file
      const file = await storage.getHtmlFile(req.params.id);
      if (!file) {
        return res.status(404).json({ message: "Fájl nem található" });
      }
      if (file.familyId) return res.status(409).json({ message: "Ez egy család saját tananyaga, másnak nem küldhető el." });
      if (await mailSwitchedOff(email)) return res.status(409).json({ message: "Erre a címre nem küldhetünk levelet: leiratkozott, vagy a levelek nem értek célba." });

      // Add email to extra emails for future notifications (with file's classroom)
      try {
        await storage.addExtraEmail(email, [file.classroom], userId);
        logger.info(`[EMAIL] Új email cím hozzáadva: ${maskEmail(email)} (${file.classroom}. osztály)`);
      } catch (err: unknown) {
        const errTyped = err instanceof Error ? err : new Error(String(err));
        logger.info('[EMAIL] Email cím már létezik vagy hiba:', maskEmail(email), 'message:', errTyped.message);
      }

      // Send email notification
      try {
        const resendState = isResendConfigured();
        if (!resendState.ok) {
          return res.status(503).json({
            message: "Email szolgáltatás nincs beállítva",
            error: resendState.reason,
          });
        }

        logger.info(`[EMAIL] Email küldése ${maskEmail(email)} címre a ${file.title} fájlhoz`);
        await sendNewMaterialNotification(
          email,
          'Kedves Felhasználó',
          file.title,
          file.description,
          file.id
        );
        logger.info(`[EMAIL] Email sikeresen elküldve: ${maskEmail(email)}`);
        res.json({ success: true, message: "Email értesítés elküldve" });
      } catch (emailError: unknown) {
        const emailErrorTyped = emailError instanceof Error ? emailError : new Error(String(emailError));
        logger.error(`[EMAIL] Hiba az email küldésekor:`, emailError);
        res.status(500).json({ message: "Email küldési hiba", error: emailErrorTyped.message });
      }
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY route - Get extra email addresses (PII data)
  app.get("/api/extra-emails", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      const extraEmails = await storage.getActiveExtraEmails();
      res.json(extraEmails);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // REMOVED: Duplicate endpoint - the main one is earlier in the file (line ~1527)

  // ADMIN-ONLY route - Update extra email classrooms (PII data)
  app.patch("/api/extra-emails/:id/classrooms", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      const { classrooms } = req.body;
      if (!Array.isArray(classrooms) || classrooms.length === 0) {
        return res.status(400).json({ message: "Legalább egy osztály kiválasztása kötelező" });
      }

      // 0–12 a platform-szintű tartomány (0 = Programozási alapismeretek)
      if (!classrooms.every((c: unknown) => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 12)) {
        return res.status(400).json({ message: "Minden osztálynak 0 és 12 között kell lennie" });
      }

      const updated = await storage.updateExtraEmailClassrooms(req.params.id, classrooms);
      if (!updated) {
        return res.status(404).json({ message: "Email cím nem található" });
      }

      res.json(updated);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Napi emlékeztető (docs/specs/2026-10-18-napi-emlekezteto.md): a cím tanulójának neve — a nevesített cím kap napi levelet.
  app.patch("/api/extra-emails/:id/student", isAuthenticatedAdmin, async (req: Request, res) => {
    const raw = (req.body as { studentName?: unknown } | undefined)?.studentName;
    if (raw !== null && typeof raw !== "string") return res.status(400).json({ message: "A „studentName” szöveg vagy null." });
    const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    try {
      const updated = await storage.updateExtraEmailStudentName(req.params.id, name || null);
      if (!updated) return res.status(404).json({ message: "Email cím nem található" });
      res.json(updated);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/admin/daily-reminders/preview", isAuthenticatedAdmin, async (_req: Request, res) => {
    try {
      const { planDailyReminders, budapestDay } = await import("./daily-reminder");
      const { isSchoolDay } = await import("../shared/school-calendar");
      const { repeatOnlyPlan } = await import("../shared/daily-reminder");
      const now = new Date();
      // Spec 2026-10-22-uj-lecke-ertesito: az előnézet az ütemezett levelet mutatja — csak az ismétlést.
      const plan = repeatOnlyPlan(await planDailyReminders(now));
      // Átfogó review (S1–S5): az admin előnézet linkje token nélküli — különben az admin böngészője a tanulóhoz párosulna.
      const { getMaterialPreviewUrl: previewUrl } = await import("./utils/config");
      res.json({ day: budapestDay(now).iso, schoolDay: isSchoolDay(budapestDay(now).date), items: plan.map(p => ({ ...p, url: previewUrl(p.materialId) })) });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Próbalevél az adminnak (docs/specs/2026-10-18-emlekezteto-probalevel.md): a bejelentkezett admin saját címére.
  app.post("/api/admin/daily-reminders/test", isAuthenticatedAdmin, async (req: Request, res) => {
    const to = (req.user as { email?: string | null } | undefined)?.email;
    if (!to) return res.status(400).json({ message: "A fiókodhoz nincs e-mail-cím." });
    try {
      const { sendTestReminder } = await import("./daily-reminder");
      res.json({ ok: true, ...(await sendTestReminder(to, new Date())) });
    } catch (error: unknown) {
      res.status(500).json({ message: error instanceof Error ? error.message : "A próbalevél nem ment el." });
    }
  });

  app.post("/api/admin/daily-reminders/run", isAuthenticatedAdmin, asyncRoute(async (_req: Request, res) => {
    const { runDailyReminders } = await import("./daily-reminder");
    // Review #365: a kézi küldés ugyanazt a (csak ismétlés) tervet küldi, amit az előnézet jóváhagyásra mutat.
    const result = await runDailyReminders(new Date(), { repeatOnly: true });
    // Review #292: a futásszintű hiba HTTP-hibaként jelenik meg (a részleges számlálókkal együtt).
    res.status(result.error ? 500 : 200).json(result.error ? { ...result, message: `A kiküldés megszakadt: ${result.error}` } : result);
  }));

  // ADMIN-ONLY: Tömeges osztály-léptetés ("Új tanév" gomb).
  // Minden aktív extra-email rekord classrooms-ét egyel feljebb lépteti
  // (max 12). Visszaadja a frissített rekordok számát.
  app.post("/api/admin/extra-emails/promote-grade", isAuthenticatedAdmin, async (_req: Request, res) => {
    try {
      const updated = await storage.bulkPromoteExtraEmailClassrooms();
      logger.info(`[EMAIL] Új tanév: ${updated} extra-email rekord osztályai egyel feljebb léptetve.`);
      res.json({ updated });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error("[EMAIL] Új tanév léptetés hiba:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY: Szülő-dashboard — az utolsó N napban AKTÍV tanulók listája.
  // FONTOS: a gameScores tábla per-user/per-game KUMULATÍV (upsert) aggregátum,
  // nem esemény-log. A `updatedAt >= cutoff` szűrés azt mondja meg, KI volt
  // aktív az időszakban; a visszaadott XP/futás-számok a tanuló ÉLETHOSSZI
  // összesített értékei (a periódusra bontás esemény-log nélkül nem lehetséges).
  // A kliens-UI ennek megfelelően "összesített statok / aktív az időszakban"
  // címkével jeleníti meg.
  app.get("/api/admin/parent-dashboard", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      const daysRaw = typeof req.query.days === "string" ? parseInt(req.query.days, 10) : 7;
      const days = Number.isFinite(daysRaw) && daysRaw > 0 && daysRaw <= 90 ? daysRaw : 7;
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const { gameScores } = await import("@shared/schema");

      const rows = await db
        .select({
          userId: gameScores.userId,
          gameId: gameScores.gameId,
          totalXp: gameScores.totalXp,
          bestRunXp: gameScores.bestRunXp,
          bestStreak: gameScores.bestStreak,
          bestRunSeconds: gameScores.bestRunSeconds,
          gamesPlayed: gameScores.gamesPlayed,
          updatedAt: gameScores.updatedAt,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
        })
        .from(gameScores)
        .leftJoin(users, eq(gameScores.userId, users.id))
        .where(sql`${gameScores.updatedAt} >= ${cutoff}`)
        .orderBy(desc(gameScores.updatedAt));

      // Per-user aggregáció: total XP, total games, best streak, last activity
      const byUser = new Map<string, {
        userId: string;
        name: string;
        email: string | null;
        totalXp: number;
        totalGames: number;
        bestStreak: number;
        lastActivity: string;
        games: Record<string, { totalXp: number; gamesPlayed: number; bestStreak: number; bestRunXp: number }>;
      }>();
      for (const r of rows) {
        const key = r.userId;
        const name = (r.firstName || r.lastName)
          ? `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim()
          : "Névtelen";
        const updatedAtIso = (r.updatedAt instanceof Date ? r.updatedAt : new Date(r.updatedAt as unknown as string)).toISOString();
        const existing = byUser.get(key);
        if (!existing) {
          byUser.set(key, {
            userId: r.userId,
            name,
            email: r.email,
            totalXp: r.totalXp ?? 0,
            totalGames: r.gamesPlayed ?? 0,
            bestStreak: r.bestStreak ?? 0,
            lastActivity: updatedAtIso,
            games: {
              [r.gameId]: {
                totalXp: r.totalXp ?? 0,
                gamesPlayed: r.gamesPlayed ?? 0,
                bestStreak: r.bestStreak ?? 0,
                bestRunXp: r.bestRunXp ?? 0,
              },
            },
          });
        } else {
          existing.totalXp += r.totalXp ?? 0;
          existing.totalGames += r.gamesPlayed ?? 0;
          existing.bestStreak = Math.max(existing.bestStreak, r.bestStreak ?? 0);
          if (updatedAtIso > existing.lastActivity) existing.lastActivity = updatedAtIso;
          // Egy játékhoz több sor is lehet (easy/normal/hard difficulty) —
          // ÖSSZEGEZZÜK, nem felülírjuk, különben a korábbi difficulty statja elveszne.
          const prev = existing.games[r.gameId];
          existing.games[r.gameId] = {
            totalXp: (prev?.totalXp ?? 0) + (r.totalXp ?? 0),
            gamesPlayed: (prev?.gamesPlayed ?? 0) + (r.gamesPlayed ?? 0),
            bestStreak: Math.max(prev?.bestStreak ?? 0, r.bestStreak ?? 0),
            bestRunXp: Math.max(prev?.bestRunXp ?? 0, r.bestRunXp ?? 0),
          };
        }
      }

      const students = Array.from(byUser.values()).sort((a, b) => b.totalXp - a.totalXp);

      // #158 — melyik tanuló melyik tananyagot nézte, és leckénként milyen
      // eredményt ért el. A csoportosítás tiszta függvényben (parent-dashboard.ts),
      // unit-tesztelve; itt csak a lekérdezés él.
      const { groupMaterialViewsByUser, groupLessonResultsByUser } = await import("./lib/parent-dashboard");
      const { materialViews, htmlFiles, conceptResults, lessons } = await import("@shared/schema");

      const viewRows = await db
        .select({
          userId: materialViews.userId,
          materialId: materialViews.materialId,
          title: htmlFiles.title,
          viewedAt: materialViews.viewedAt,
        })
        .from(materialViews)
        .innerJoin(htmlFiles, eq(materialViews.materialId, htmlFiles.id))
        .where(sql`${materialViews.viewedAt} >= ${cutoff} AND ${materialViews.userId} IS NOT NULL`);
      const materialsByUser = groupMaterialViewsByUser(
        viewRows.map((v) => ({
          userId: v.userId,
          materialId: v.materialId,
          title: v.title,
          viewedAt: (v.viewedAt instanceof Date ? v.viewedAt : new Date(v.viewedAt as unknown as string)).toISOString(),
        })),
      );

      const resultRows = await db
        .select({
          userId: conceptResults.userId,
          lessonId: conceptResults.lessonId,
          lessonJson: lessons.json,
          correct: conceptResults.correct,
        })
        .from(conceptResults)
        .innerJoin(lessons, eq(conceptResults.lessonId, lessons.id))
        .where(sql`${conceptResults.createdAt} >= ${cutoff} AND ${conceptResults.userId} IS NOT NULL`);
      const lessonResultsByUser = groupLessonResultsByUser(
        resultRows.map((r) => ({
          userId: r.userId,
          lessonId: r.lessonId,
          lessonTitle: ((r.lessonJson as { title?: string } | null)?.title ?? "Lecke"),
          correct: r.correct,
        })),
      );

      const studentsWithMaterials = students.map((s) => ({
        ...s,
        materials: materialsByUser.get(s.userId) ?? [],
        lessonResults: lessonResultsByUser.get(s.userId) ?? [],
      }));

      // LS-0d: per-játék összesítő — "mit játszanak valójában a gyerekek".
      // Ez adja a D3-döntés (melyik játék kapja először a közös motort) adatalapját.
      // Ugyanabból a `rows` halmazból számoljuk, nincs plusz adatbázis-kör.
      const byGame = new Map<string, { gameId: string; totalGamesPlayed: number; totalXp: number; players: Set<string> }>();
      for (const r of rows) {
        const entry = byGame.get(r.gameId) ?? {
          gameId: r.gameId,
          totalGamesPlayed: 0,
          totalXp: 0,
          players: new Set<string>(),
        };
        entry.totalGamesPlayed += r.gamesPlayed ?? 0;
        entry.totalXp += r.totalXp ?? 0;
        entry.players.add(r.userId);
        byGame.set(r.gameId, entry);
      }
      const gamesCatalogStats = Array.from(byGame.values())
        .map(({ gameId, totalGamesPlayed, totalXp, players }) => ({
          gameId,
          totalGamesPlayed,
          totalXp,
          distinctPlayers: players.size,
        }))
        .sort((a, b) => b.totalGamesPlayed - a.totalGamesPlayed);

      res.json({
        days,
        cutoff: cutoff.toISOString(),
        students: studentsWithMaterials,
        totalStudents: students.length,
        totalXp: students.reduce((s, x) => s + x.totalXp, 0),
        totalGames: students.reduce((s, x) => s + x.totalGames, 0),
        gamesCatalog: gamesCatalogStats,
      });
    } catch (e) {
      logger.error("[PARENT-DASH] hiba:", e);
      const err = e instanceof Error ? e : new Error(String(e));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY: Heti összefoglaló email kiküldése a szülőknek (extra-emailek).
  // Lekérdezi a parent-dashboard adatait, generál minden extra-email cím-hez
  // egy HTML összefoglalót (osztály-szerinti tanulók statjával), majd kiküldi.
  app.post("/api/admin/parent-dashboard/send-weekly", isAuthenticatedAdmin, async (req: Request, res) => {
    try {
      const daysRaw = typeof req.body?.days === "number" ? req.body.days : 7;
      const days = Math.max(1, Math.min(90, Math.floor(daysRaw)));
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const { gameScores } = await import("@shared/schema");

      // 1. Aggregáljuk a per-user statot (mint a parent-dashboard endpoint).
      const rows = await db
        .select({
          userId: gameScores.userId,
          gameId: gameScores.gameId,
          totalXp: gameScores.totalXp,
          gamesPlayed: gameScores.gamesPlayed,
          bestStreak: gameScores.bestStreak,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
        })
        .from(gameScores)
        .leftJoin(users, eq(gameScores.userId, users.id))
        .where(sql`${gameScores.updatedAt} >= ${cutoff}`);

      const userStats = new Map<string, { name: string; email: string | null; totalXp: number; totalGames: number; bestStreak: number }>();
      for (const r of rows) {
        const key = r.userId;
        // XSS-védelem: a Google-profilból érkező nevek sanitizálása a HTML-template előtt.
        const rawName = (r.firstName || r.lastName) ? `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() : "Tanuló";
        const name = sanitizeText(rawName);
        const cur = userStats.get(key);
        if (!cur) {
          userStats.set(key, {
            name, email: r.email,
            totalXp: r.totalXp ?? 0,
            totalGames: r.gamesPlayed ?? 0,
            bestStreak: r.bestStreak ?? 0,
          });
        } else {
          cur.totalXp += r.totalXp ?? 0;
          cur.totalGames += r.gamesPlayed ?? 0;
          cur.bestStreak = Math.max(cur.bestStreak, r.bestStreak ?? 0);
        }
      }

      // 2. Az extra_email_addresses összes aktív cím-listája = értesítendő szülő.
      const extras = await storage.getActiveExtraEmails();
      // ADATVÉDELEM: a riport csak KERESZTNEVET tartalmaz (vezetéknév nélkül),
      // mert minden extra-email cím ugyanazt az össz-osztály riportot kapja
      // (tanuló↔szülő hozzárendelés nincs az adatmodellben). A teljes nevet
      // csak az admin-dashboard mutatja (bejelentkezés mögött).

      const studentsArr = Array.from(userStats.values())
        .map((s) => ({ ...s, name: s.name.split(/\s+/)[0] ?? s.name }))
        .sort((a, b) => b.totalXp - a.totalXp);

      const resendState = isResendConfigured();
      if (!resendState.ok) {
        return res.status(503).json({
          message: "Resend nincs konfigurálva",
          reason: resendState.reason,
          recipients: extras.length,
          sent: 0,
          failed: 0,
        });
      }

      const Resend = (await import("resend")).Resend;
      const apiKey = process.env.RESEND_API_KEY!;
      const fromEmail = (process.env.RESEND_FROM_EMAIL || "").trim();
      const client = new Resend(apiKey);

      // 3. HTML-template generálás
      const studentsHtml = studentsArr.length === 0
        ? `<p style="color:#888;font-style:italic;">Az elmúlt ${days} napban nem volt játékos-aktivitás.</p>`
        : `<table style="width:100%;border-collapse:collapse;margin:12px 0;">
            <thead><tr style="background:#f4f4f4;">
              <th style="text-align:left;padding:6px;border:1px solid #ddd;">Tanuló</th>
              <th style="text-align:right;padding:6px;border:1px solid #ddd;">Összes XP</th>
              <th style="text-align:right;padding:6px;border:1px solid #ddd;">Futások</th>
              <th style="text-align:right;padding:6px;border:1px solid #ddd;">Legjobb sorozat</th>
            </tr></thead>
            <tbody>${studentsArr.map((s) => `
              <tr>
                <td style="padding:6px;border:1px solid #ddd;">${s.name}</td>
                <td style="text-align:right;padding:6px;border:1px solid #ddd;font-weight:bold;color:#b45309;">${s.totalXp.toLocaleString("hu-HU")}</td>
                <td style="text-align:right;padding:6px;border:1px solid #ddd;">${s.totalGames}</td>
                <td style="text-align:right;padding:6px;border:1px solid #ddd;color:#dc2626;">🔥 ${s.bestStreak}</td>
              </tr>`).join("")}
            </tbody>
          </table>`;

      const buildHtml = () => `
          <!DOCTYPE html>
          <html><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;line-height:1.6;color:#333;max-width:640px;margin:0 auto;padding:16px;">
            <h2 style="color:#7c3aed;margin:0 0 4px;">📊 WebSuli — heti összefoglaló</h2>
            <p style="color:#666;margin:0 0 12px;">Az elmúlt <strong>${days} napban aktív</strong> tanulók összesített statisztikái.</p>
            ${studentsHtml}
            <p style="color:#888;font-size:12px;margin-top:18px;">
              Megjegyzés: az XP / futás-számok a tanuló <strong>összesített (élethosszi)</strong> eredményei
              — a lista azt mutatja, ki volt aktív az elmúlt ${days} napban.
              A böngészőben tárolt adatok (jelvények, napi streak) itt nem szerepelnek.
            </p>
          </body></html>`;

      const sendAll = async () => {
        let sent = 0;
        let failed = 0;
        const errors: string[] = [];
        for (let i = 0; i < extras.length; i++) {
          const email = extras[i]!.email;
          try {
            const result = await client.emails.send({
              from: fromEmail,
              to: [email],
              subject: `WebSuli — Heti összefoglaló (${days} nap, ${studentsArr.length} tanuló)`,
              ...(await noticeMail(email, buildHtml())),
            });
            if (result && "error" in result && result.error) {
              failed++;
              errors.push(`${email}: ${result.error.message}`);
              await storage.createEmailLog({ htmlFileId: null, recipientEmail: email, status: "failed", error: `weekly: ${result.error.message}` }).catch(() => {});
            } else {
              sent++;
              await storage.createEmailLog({ htmlFileId: null, recipientEmail: email, status: "sent", resendId: result.data?.id }).catch(() => {});
            }
          } catch (e) {
            failed++;
            const msg = e instanceof Error ? e.message : String(e);
            errors.push(`${email}: ${msg}`);
            await storage.createEmailLog({ htmlFileId: null, recipientEmail: email, status: "failed", error: `weekly: ${msg}` }).catch(() => {});
          }
          // 500ms rate-limit (Resend 2req/s)
          if (i < extras.length - 1) await new Promise((r) => setTimeout(r, 500));
        }
        return { sent, failed, errors };
      };

      // HTTP-timeout védelem: nagy listánál (>40 cím ≈ 20s+) háttérben fut,
      // és azonnal 202-vel válaszolunk. Kis listánál szinkron a pontos eredményért.
      if (extras.length > 40) {
        void sendAll().then((r) => {
          logger.info(`[PARENT-DASH] Heti email háttérben kész: ${r.sent} sikeres, ${r.failed} hibás.`);
        });
        return res.status(202).json({
          recipients: extras.length,
          sent: 0,
          failed: 0,
          background: true,
          message: `Küldés elindítva háttérben (${extras.length} címzett). Az eredmény az Email diagnosztika fülön követhető.`,
          studentsInReport: studentsArr.length,
        });
      }

      const { sent, failed, errors } = await sendAll();
      res.json({
        recipients: extras.length,
        sent,
        failed,
        errors: errors.slice(0, 10),
        studentsInReport: studentsArr.length,
      });
    } catch (e) {
      logger.error("[PARENT-DASH] heti email hiba:", e);
      const err = e instanceof Error ? e : new Error(String(e));
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN-ONLY: Email-küldés diagnosztikai panel.
  // Visszaadja a Resend config állapotát, az osztályonkénti címzett-bontást,
  // az utolsó N email_logs bejegyzést és az utolsó N tananyag-feltöltést
  // (a hozzájuk tartozó email-statisztikákkal).
  app.get("/api/admin/email-diagnostics", isAuthenticatedAdmin, async (_req: Request, res) => {
    try {
      const { emailLogs, htmlFiles: htmlFilesTable } = await import("@shared/schema");

      const resendStatus = isResendConfigured();

      // Per-classroom breakdown (1-12)
      const subs = await storage.getActiveEmailSubscriptions();
      const extras = await storage.getActiveExtraEmails();
      const classroomBreakdown: Array<{ classroom: number; subscriptions: number; extras: number }> = [];
      // 0-tól indul: a 0-s osztály (Programozási alapismeretek) is a platform része.
      for (let c = 0; c <= 12; c++) {
        classroomBreakdown.push({
          classroom: c,
          subscriptions: subs.filter((s) => Array.isArray(s.classrooms) && s.classrooms.includes(c)).length,
          extras: extras.filter((e) => Array.isArray(e.classrooms) && e.classrooms.includes(c)).length,
        });
      }

      // Recent email logs (max 30)
      const recentLogsRaw = await db
        .select({
          id: emailLogs.id,
          htmlFileId: emailLogs.htmlFileId,
          recipientEmail: emailLogs.recipientEmail,
          status: emailLogs.status,
          error: emailLogs.error,
          createdAt: emailLogs.createdAt,
        })
        .from(emailLogs)
        // id as tie-breaker: the panel's failure alert reads the newest rows in order
        .orderBy(desc(emailLogs.createdAt), desc(emailLogs.id))
        .limit(30);

      // Recent uploads with email-stats (max 10)
      const recentUploads = await db
        .select({
          id: htmlFilesTable.id,
          title: htmlFilesTable.title,
          classroom: htmlFilesTable.classroom,
          createdAt: htmlFilesTable.createdAt,
        })
        .from(htmlFilesTable)
        .orderBy(desc(htmlFilesTable.createdAt))
        .limit(10);

      // Per-upload email-stats (sent / failed count)
      const uploadIds = recentUploads.map((u) => u.id);
      const logsForUploads = uploadIds.length > 0
        ? await db
            .select({
              htmlFileId: emailLogs.htmlFileId,
              status: emailLogs.status,
            })
            .from(emailLogs)
            .where(inArray(emailLogs.htmlFileId, uploadIds))
            .limit(2000) // memória-védelem nagy címzett-listáknál
        : [];

      const uploadStats = recentUploads.map((u) => {
        const logs = logsForUploads.filter((l) => l.htmlFileId === u.id);
        return {
          ...u,
          emailsSent: logs.filter((l) => l.status === "sent").length,
          emailsFailed: logs.filter((l) => l.status === "failed").length,
        };
      });

      res.json({
        resend: resendStatus,
        classroomBreakdown,
        totalActiveSubscriptions: subs.length,
        totalActiveExtras: extras.length,
        recentLogs: recentLogsRaw,
        recentUploads: uploadStats,
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error("[EMAIL] Diagnosztika hiba:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // Spec 2026-11-09-felolvasas-tartalek: a lecke „Meghallgatás” gombjának tartaléka, ha a böngésző beszédmotorja nem szól.
  // Azonos eredetű MP3 (a Vercel CSP data:/blob: hangot nem enged); mellékhatás nélküli, gyorsítótárazható (böngésző 1 nap,
  // Vercel CDN 7 nap); a szerveres tartalék saját korlátja védi (server/tts/rate-limits.ts). Tartománykérésre 206 (iOS Safari így tölti a hangot).
  const ttsAudioCache = new TtsAudioCache<Buffer>();
  app.get("/api/tts/audio", async (req, res) => {
    const parsed = parseTtsAudioQuery(req.query as Record<string, unknown>);
    if ("error" in parsed) return res.status(400).json({ message: parsed.error });
    try {
      // A 206-os válasz nem kerül a CDN gyorsítótárába: a teljes hangot a szerver megőrzi, a tartományt abból szeleteli.
      const cacheKey = `${parsed.lang}\n${parsed.text}`;
      const audio = await ttsAudioCache.getOrLoad(cacheKey, async () => {
        const segments = await getAllAudioBase64(parsed.text, { lang: parsed.lang, slow: false, host: "https://translate.google.com" });
        return Buffer.concat(segments.map(seg => Buffer.from(seg.base64, "base64")));
      });
      const range = parseAudioRange(req.headers.range, audio.length);
      if (range === "invalid") return res.status(416).set("Content-Range", `bytes */${audio.length}`).end();
      const body = range ? audio.subarray(range.start, range.end + 1) : audio;
      res.set({
        "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Content-Length": String(body.length),
        "Cache-Control": TTS_AUDIO_CACHE_CONTROL, "CDN-Cache-Control": TTS_AUDIO_CDN_CACHE_CONTROL,
      });
      if (range) res.status(206).set("Content-Range", `bytes ${range.start}-${range.end}/${audio.length}`);
      res.end(body);
    } catch (error: unknown) {
      logger.error("TTS (GET) hiba:", error);
      res.status(502).json({ message: "Szöveg felolvasása sikertelen" });
    }
  });

  // PUBLIC Google TTS API endpoint (FREE - No API key required!)
  // Uses unofficial Google Translate TTS service - may have rate limits/availability changes
  app.post("/api/tts", async (req, res) => {
    try {
      const { text, lang = 'hu' } = req.body;

      if (!text || typeof text !== 'string') {
        return res.status(400).json({ message: "A 'text' mező kötelező és string típusú kell legyen" });
      }

      // Validate text length to prevent abuse
      if (text.length > 5000) {
        return res.status(400).json({ message: "A szöveg maximum 5000 karakter lehet" });
      }

      // Validate lang parameter (whitelist of supported languages)
      const supportedLangs = ['hu', 'en', 'en-US', 'en-GB', 'de', 'fr', 'es', 'it', 'pl', 'ro', 'sk', 'cs', 'pt', 'nl', 'sv', 'da', 'fi', 'no'];
      if (!supportedLangs.includes(lang)) {
        return res.status(400).json({
          message: `Nem támogatott nyelv: ${lang}. Támogatott nyelvek: ${supportedLangs.join(', ')}`
        });
      }

      // Get base64 audio directly from Google Translate TTS (FREE!)
      // Use getAllAudioBase64 for both short and long text (handles >200 chars automatically)
      // NOTE: splitPunct defaults to include ,.?!:; - using library default for better segmentation
      const audioSegments = await getAllAudioBase64(text, {
        lang: lang,
        slow: false,
        host: 'https://translate.google.com',
      });

      // getAllAudioBase64 returns an array of { shortText, base64 } objects
      // IMPORTANT: Cannot simply join base64 strings because padding characters (=) can invalidate concatenated result
      // Instead: Convert each base64 segment to Buffer, concatenate Buffers, then re-encode to base64
      const base64Audio = Buffer.concat(
        audioSegments.map(seg => Buffer.from(seg.base64, 'base64'))
      ).toString('base64');

      // Return the base64-encoded audio (same format as Google Cloud TTS)
      res.json({
        audioContent: base64Audio,
        lang: lang,
      });
    } catch (error: unknown) {
      logger.error('TTS hiba:', error);
      res.status(500).json({ message: 'Szöveg felolvasása sikertelen' });
    }
  });

  // ADMIN Backup operations
  // Create a new backup (max 3 kept automatically)
  adminRouter.post("/backups/create", async (req: Request, res) => {
    try {
      const userId = req.user?.id || 'admin';

      const { name } = req.body;
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ message: "A backup név kötelező" });
      }

      const backup = await storage.createBackup(name, userId);
      res.json(backup);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[BACKUP] Hiba a backup készítésekor:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // Get all backups (max 3)
  adminRouter.get("/backups", async (_req, res) => {
    try {
      const backups = await storage.getAllBackups();
      res.json(backups);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[BACKUP] Hiba a backup-ok lekérdezésekor:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // Restore from backup
  adminRouter.post("/backups/:id/restore", async (req, res) => {
    try {
      const success = await storage.restoreBackup(req.params.id);
      if (!success) {
        return res.status(404).json({ message: "Backup nem található" });
      }

      res.json({ success: true, message: "Backup sikeresen visszaállítva" });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[BACKUP] Hiba a backup visszaállításakor:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // Delete backup
  adminRouter.delete("/backups/:id", async (req, res) => {
    try {
      const success = await storage.deleteBackup(req.params.id);
      if (!success) {
        return res.status(404).json({ message: "Backup nem található" });
      }

      res.json({ success: true, message: "Backup sikeresen törölve" });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[BACKUP] Hiba a backup törlésekor:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // Export backup as downloadable JSON file (protected by adminRouter middleware)
  adminRouter.get("/backups/export", async (req: Request, res) => {
    try {
      const userEmail = req.user?.email || "admin";
      const allFiles = await storage.getAllHtmlFilesWithContent();

      const backupData = {
        version: "1.0",
        exportedAt: new Date().toISOString(),
        exportedBy: userEmail,
        materialsCount: allFiles.length,
        materials: allFiles,
      };

      const fileName = `anyagok-backup-${new Date().toISOString().split('T')[0]}.json`;

      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.json(backupData);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[BACKUP] Hiba az export során:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // Import backup from uploaded JSON file
  adminRouter.post("/backups/import", async (req, res) => {
    try {
      const { backupData } = req.body;

      if (!backupData || !backupData.materials || !Array.isArray(backupData.materials)) {
        return res.status(400).json({ message: "Érvénytelen backup fájl formátum" });
      }

      const materials = backupData.materials;

      if (materials.length === 0) {
        return res.status(400).json({ message: "A backup fájl nem tartalmaz anyagokat" });
      }

      // Basic validation: ensure each material has required fields
      for (const m of materials) {
        // AUDIT 2026-09-01: az üres string content is érvénytelen (régi, listanézetből
        // készült export) — abból importálni a teljes tananyag-állomány elvesztése lenne.
        if (!m.id || !m.title || typeof m.content !== 'string' || m.content.length === 0) {
          return res.status(400).json({ message: "Érvénytelen backup: hiányzó kötelező mezők (id, title, content) vagy üres tartalom" });
        }
      }

      // Törlés nélkül: a leckék és a tanulói eredmények érintetlenek (storage.restoreMaterials).
      await storage.restoreMaterials(materials as HtmlFile[]);

      res.json({
        success: true,
        message: `${materials.length} anyag sikeresen visszaállítva`,
        materialsCount: materials.length,
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[BACKUP] Hiba az import során:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // ========== PRODUCTION → DEV DATABASE SYNC ==========
  // Sync production database to dev database (ADMIN ONLY)
  adminRouter.post("/sync-from-production", async (req, res) => {
    try {
      // Validate required environment variables
      if (!process.env.DATABASE_URL) {
        return res.status(500).json({
          success: false,
          message: "DATABASE_URL nincs beállítva",
          details: "Production adatbázis URL hiányzik a környezeti változókból"
        });
      }
      if (!process.env.DEV_DATABASE_URL) {
        return res.status(500).json({
          success: false,
          message: "DEV_DATABASE_URL nincs beállítva",
          details: "Development adatbázis URL hiányzik. Kérlek add hozzá a DEV_DATABASE_URL secret-et a deployment environment variables-hoz!"
        });
      }

      logger.info('[ADMIN] Starting production → dev database sync...');
      logger.info('[ADMIN] Production DB:', process.env.DATABASE_URL?.substring(0, 30) + '...');
      logger.info('[ADMIN] Dev DB:', process.env.DEV_DATABASE_URL?.substring(0, 30) + '...');

      // Import the sync function dynamically
      const { copyProductionToDev } = await import('./copyProductionToDev');

      // Execute sync (this includes clearing dev DB first)
      await copyProductionToDev();

      logger.info('[ADMIN] Production → dev sync completed successfully');

      res.json({
        success: true,
        message: "Production adatbázis sikeresen szinkronizálva dev adatbázisba",
        timestamp: new Date().toISOString()
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[ADMIN] Sync error:', error);
      logger.error('[ADMIN] Error stack:', err.stack);

      res.status(500).json({
        success: false,
        message: "Hiba történt a szinkronizálás során",
        ...(process.env.NODE_ENV === 'development' && {
          error: err.message,
          details: err.stack ? err.stack.split('\n').slice(0, 5).join('\n') : undefined
        })
      });
    }
  });

  // ADMIN Get recent material views
  adminRouter.get("/material-views", async (req, res) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const views = await storage.getRecentMaterialViews(limit);
      res.json(views);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // PUBLIC Push notification subscription endpoint
  app.post("/api/push/subscribe", async (req, res) => {
    try {
      const { endpoint, keys } = req.body;

      if (!endpoint || !keys) {
        return res.status(400).json({ message: "Hiányzó subscription adatok" });
      }

      // SECURITY: the stored endpoint is later requested by the server (web-push POSTs to
      // it on every notification). Only accept HTTPS URLs on the real browser push
      // services, otherwise this public endpoint becomes an SSRF primitive.
      const safeEndpoint = validatePushEndpoint(endpoint);
      if (!safeEndpoint) {
        return res.status(400).json({ message: "Érvénytelen push endpoint" });
      }
      const safeKeys = validatePushKeys(keys);
      if (!safeKeys) {
        return res.status(400).json({ message: "Érvénytelen push kulcsok" });
      }

      // Create or update subscription (no authentication required)
      const subscription = await storage.createPushSubscription({
        userId: null, // No authentication
        email: null,
        endpoint: safeEndpoint,
        keys: safeKeys,
      });

      res.json({ success: true, subscription });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[PUSH] Subscription error:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // PUBLIC Push notification unsubscribe endpoint
  app.post("/api/push/unsubscribe", async (req, res) => {
    try {
      const { endpoint } = req.body;

      if (!endpoint) {
        return res.status(400).json({ message: "Hiányzó endpoint" });
      }
      // AUDIT 2026-09-01: a subscribe-bal azonos validáció (formátum/hossz), tetszőleges
      // sztring ne kerüljön a lekérdezésbe
      const safeEndpoint = validatePushEndpoint(endpoint);
      if (!safeEndpoint) {
        return res.status(400).json({ message: "Érvénytelen endpoint" });
      }

      const success = await storage.deletePushSubscription(safeEndpoint);
      res.json({ success });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[PUSH] Unsubscribe error:', error);
      res.status(500).json({ message: err.message });
    }
  });

  // ADMIN Test push notification endpoint
  adminRouter.post("/push/test", async (req, res) => {
    try {
      const webPush = (await import('web-push')).default;
      const { title, body, url } = req.body;

      const vapidPublicKey = process.env.PUBLIC_VAPID_KEY;
      const vapidPrivateKey = process.env.PRIVATE_VAPID_KEY;

      if (!vapidPublicKey || !vapidPrivateKey) {
        return res.status(500).json({ message: "VAPID kulcsok nincsenek beállítva" });
      }

      webPush.setVapidDetails(
        vapidSubject(),
        vapidPublicKey,
        vapidPrivateKey
      );

      // Get all subscriptions
      const subscriptions = await storage.getAllPushSubscriptions();

      if (subscriptions.length === 0) {
        return res.json({
          success: true,
          sent: 0,
          message: "Nincsenek aktív feliratkozások"
        });
      }

      const payload = JSON.stringify({
        title: title || 'Teszt értesítés',
        body: body || 'Ez egy teszt push értesítés az Anyagok Profiknak platformtól',
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        tag: 'test-notification',
        data: {
          url: url || '/'
        }
      });

      // P-054 J8c: the same guarded delivery as the real notifications (endpoint re-validated before the send, 404 / 410 cleanup).
      const result = await deliverPush(subscriptions, payload, {
        send: async (sub, body) => { await webPush.sendNotification(sub, body); },
        remove: (endpoint) => storage.deletePushSubscription(endpoint).then(() => undefined),
      });
      res.json({ success: true, sent: result.sent, failed: result.failed + result.skipped, total: result.total });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      logger.error('[PUSH] Test notification error:', error);
      res.status(500).json({ message: errMsg });
    }
  });

  // PUBLIC dev endpoint for iframe HTML execution
  // This serves raw HTML outside of React/Vite environment
  app.get("/dev/:id", async (req, res) => {
    try {
      const file = await storage.getHtmlFile(req.params.id);
      if (!file) {
        return res.status(404).send("<html><body><h1>Fájl nem található</h1></body></html>");
      }
      // F18: a koppintós lecke JSON, a saját lejátszója nyitja meg; a nyers tartalom itt nem mehet ki (régi, gyorsítótárazott kliens is ide jöhet).
      if (file.contentType === TAP_CONTENT_TYPE) {
        res.setHeader('Cache-Control', 'no-store');
        return res.type('html').send(`<!DOCTYPE html><html lang="hu"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="font-family:sans-serif;padding:2rem"><h1>Nyisd meg újra a leckét!</h1><p><a target="_top" href="${sanitizeText(getMaterialPreviewUrl(file.id))}">A tananyag megnyitása a WebSuliban</a></p></body></html>`);
      }
      // Előfizetés F1: a keret más eredeten fut (nincs munkamenet) — a fizetős anyaghoz jegy kell.
      const ticketQuery = contentPaywallEnabled() && file.accessLevel === 'paid' ? `?jegy=${encodeURIComponent(String(req.query.jegy ?? ''))}` : '';
      if (ticketQuery && !verifyTicket(file.id, req.query.jegy)) {
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(403).type('html').send(`<!DOCTYPE html><html lang="hu"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="font-family:sans-serif;padding:2rem"><h1>Ez a link már nem érvényes</h1><p><a target="_top" href="${sanitizeText(getMaterialPreviewUrl(file.id))}">A tananyag megnyitása a WebSuliban</a></p></body></html>`);
      }

      // Tanulói profil (docs/specs/2026-10-18-tanuloi-profil.md, S2): a párosított eszköz tokenje (?lt=) — csak ellenőrzötten.
      const learnerToken = typeof req.query.lt === 'string' ? req.query.lt : undefined;
      const learner = learnerToken ? await resolveLearner(learnerToken).catch(() => null) : null;
      if (learner && learnerViewDedup.shouldRecord(`${learner.id}|${file.id}`)) {
        void recordLearnerActivity({ learnerId: learner.id, materialId: file.id, kind: 'view', summary: file.title });
      }

      // Track material view (no authentication required)
      // Note: Daily summary email will be sent at 20:00 with all views
      try {
        const userAgent = req.headers['user-agent'] || undefined;

        // BACKLOG T2 (2026-09-02): ugyanaz az IP + anyag 1 órán belül csak egyszer számít —
        // eddig minden GET egy sort írt, rate-limit nélkül (spam / statisztika-torzítás).
        // Spec 2026-10-20-robot-megtekintes: robot / link-előnézet / parancssor nem számít megtekintésnek (a tartalmat megkapja).
        if (isAutomatedUserAgent(userAgent)) {
          logger.debug(`[TRACKING] Automatikus kliens, a megtekintés nem rögzül: ${String(userAgent ?? '').slice(0, 80)}`);
        } else if (materialViewDedup.shouldRecord(`${clientIpKey(req) || 'unknown'}|${file.id}`)) {
          // Create material view record with NULL userId for anonymous
          await storage.createMaterialView({
            userId: null, // NULL for anonymous users (schema allows nullable)
            materialId: file.id,
            userAgent,
          });
          logger.info(`[TRACKING] Material viewed: ${file.title} by anonymous user`);
        }
      } catch (trackError: unknown) {
        logger.error('[TRACKING] Material view rögzítési hiba:', trackError);
      }

      // Check if this is a PDF material
      if (file.contentType === 'pdf') {
        // PDF material: Use native browser PDF viewer for perfect font rendering
        // Embed PDF via separate endpoint to avoid data URI sandbox restrictions

        const pdfViewerHtml = `
<!DOCTYPE html>
<html lang="hu">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes, viewport-fit=cover">
  <title>${sanitizeText(file.title)}</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    html, body {
      width: 100%;
      height: 100%;
      min-height: 100vh;
      overflow: hidden;
      /* Support for foldable devices */
      min-height: -webkit-fill-available; /* iOS Safari */
    }
    embed {
      width: 100%;
      height: 100%;
      min-height: 100vh;
      min-height: -webkit-fill-available; /* iOS Safari */
      border: none;
      display: block;
    }
    /* Optimize for Samsung Z Fold and large tablets */
    @media (min-width: 1200px) and (max-width: 1800px) and (min-height: 2000px) {
      embed {
        width: 100%;
        height: 100vh;
      }
    }
  </style>
</head>
<body>
  <embed src="/api/pdf/${sanitizeText(req.params.id)}${ticketQuery}" type="application/pdf" width="100%" height="100%" />
</body>
</html>
        `;

        // CRITICAL: No-cache headers for PDF viewer too (same as HTML)
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.send(learner && learnerToken ? withLearnerScript(pdfViewerHtml, learnerToken) : pdfViewerHtml);
      } else {
        // HTML material: wrap with responsive container
        // Spec 2026-10-21-ciklus6b: a belső minőség-felirat csak adminnak (a tanulónak „teljesen oda nem illő”).
        const notice = qualityNoticeFor(req.user, file.content);
        const content = notice ? prependWebLessonQualityNotice(file.content, notice) : file.content;
        const typographed = withLessonTypography(wrapHtmlWithResponsiveContainer(content), file.classroom, file.title);
        const wrappedHtml = learner && learnerToken ? withLearnerScript(typographed, learnerToken) : typographed;

        // CRITICAL: No-cache headers to prevent Vercel/browser from serving stale content after Apply
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.send(wrappedHtml);
      }
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      const safeErrorMsg = (err.message || 'Ismeretlen hiba').replace(/[<>&"']/g, (c: string) => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c] || c));
      res.status(500).send(`<html><body><h1>Hiba történt</h1><p>${safeErrorMsg}</p></body></html>`);
    }
  });

  // PUBLIC PDF binary endpoint for native browser PDF viewer
  // This serves raw PDF data without data URI encoding
  app.get("/api/pdf/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const file = await storage.getHtmlFile(id);

      if (!file) {
        return res.status(404).send("PDF not found");
      }

      if (file.contentType !== 'pdf') {
        return res.status(400).send("Not a PDF file");
      }
      const paid = contentPaywallEnabled() && file.accessLevel === 'paid';
      if (paid && !verifyTicket(file.id, req.query.jegy)) {
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(403).send("Ez a link már nem érvényes. Nyisd meg újra a tananyagot!");
      }

      // Decode base64 PDF data
      const base64Data = file.content.includes(',')
        ? file.content.split(',')[1]
        : file.content;

      const pdfBuffer = Buffer.from(base64Data, 'base64');

      // Set headers for PDF display
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.title)}.pdf"`);
      res.setHeader('Content-Length', pdfBuffer.length.toString());
      // Bekapcsolt zárnál az ingyenes PDF is csak egy óráig tárolható: a később fizetőssé tett anyag ne maradjon egy évig a gyorsítótárakban.
      res.setHeader('Cache-Control', paid ? 'private, no-store' : contentPaywallEnabled() ? 'public, max-age=3600' : 'public, max-age=31536000'); // Cache for 1 year

      // Send PDF binary data
      res.send(pdfBuffer);
    } catch {
      res.status(500).send("Error loading PDF");
    }
  });

  // ========== STATISTICS ENDPOINTS (Phase 2) ==========

  // GET overall statistics - Admin only
  adminRouter.get("/stats/overall", async (req, res) => {
    try {
      const stats = await storage.getOverallStats();
      res.json(stats);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // GET top materials - Admin only
  adminRouter.get("/stats/top-materials", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 10;
      const topMaterials = await storage.getTopMaterials(limit);
      res.json(topMaterials);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // GET classroom distribution - Admin only
  adminRouter.get("/stats/classroom-distribution", async (req, res) => {
    try {
      const distribution = await storage.getClassroomDistribution();
      res.json(distribution);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // GET email delivery stats - Admin only
  adminRouter.get("/stats/email-delivery", async (req, res) => {
    try {
      const stats = await storage.getEmailDeliveryStats();
      res.json(stats);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ========== TAG ENDPOINTS (Phase 3) ==========

  // GET all tags - Public
  app.get("/api/tags", async (req, res) => {
    try {
      const tags = await storage.getAllTags();
      res.json(tags);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // CREATE tag - Admin only
  adminRouter.post("/tags", async (req, res) => {
    try {
      const { name, description, color } = req.body;
      if (!name) {
        return res.status(400).json({ message: "A tag neve kötelező" });
      }
      const tag = await storage.createTag(name, description, color);
      res.json(tag);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // UPDATE tag - Admin only
  adminRouter.patch("/tags/:id", async (req, res) => {
    try {
      const { name, description, color } = req.body;
      const tag = await storage.updateTag(req.params.id, { name, description, color });
      if (!tag) {
        return res.status(404).json({ message: "Tag nem található" });
      }
      res.json(tag);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // DELETE tag - Admin only
  adminRouter.delete("/tags/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteTag(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Tag nem található" });
      }
      res.json({ success: true });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // GET material tags - Public
  app.get("/api/materials/:id/tags", async (req, res) => {
    try {
      const tags = await storage.getMaterialTags(req.params.id);
      res.json(tags);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ADD tag to material - Admin only
  adminRouter.post("/materials/:id/tags", async (req, res) => {
    try {
      const { tagId } = req.body;
      if (!tagId) {
        return res.status(400).json({ message: "Tag ID kötelező" });
      }
      const materialTag = await storage.addMaterialTag(req.params.id, tagId);
      res.json(materialTag);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // REMOVE tag from material - Admin only
  adminRouter.delete("/materials/:materialId/tags/:tagId", async (req, res) => {
    try {
      const removed = await storage.removeMaterialTag(req.params.materialId, req.params.tagId);
      if (!removed) {
        return res.status(404).json({ message: "Tag kapcsolat nem található" });
      }
      res.json({ success: true });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ========== LIKE ENDPOINTS (Phase 5) ==========

  // GET material likes status - Public (requires fingerprint query param)
  app.get("/api/materials/:id/likes", async (req, res) => {
    try {
      const materialId = req.params.id;
      const fingerprint = normalizeFingerprint(req.query.fingerprint);

      // Get total likes count
      const totalLikes = await storage.getMaterialLikes(materialId);

      // Check if this user (fingerprint) has liked
      const liked = fingerprint ? await storage.hasUserLiked(materialId, fingerprint) : false;

      res.json({ liked, totalLikes });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // CHECK if user liked - Public (returns LikeStatus: { liked, totalLikes })
  app.post("/api/materials/:id/likes/check", async (req, res) => {
    try {
      const fingerprint = normalizeFingerprint(req.body?.fingerprint);
      if (!fingerprint) {
        return res.status(400).json({ message: "Fingerprint kötelező" });
      }
      const materialId = req.params.id;
      const liked = await storage.hasUserLiked(materialId, fingerprint);
      const totalLikes = await storage.getMaterialLikes(materialId);
      res.json({ liked, totalLikes });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // TOGGLE like - Public (idempotent: like if not liked, unlike if already liked)
  app.post("/api/materials/:id/likes", async (req, res) => {
    try {
      const fingerprint = normalizeFingerprint(req.body?.fingerprint);
      if (!fingerprint) {
        return res.status(400).json({ message: "Fingerprint kötelező" });
      }

      const materialId = req.params.id;

      // AUDIT 2026-09-01: nem létező anyagra a like FK-sértéssel 500-at adott 404 helyett
      const likedFile = await storage.getHtmlFile(materialId);
      if (!likedFile) {
        return res.status(404).json({ message: "Tananyag nem található" });
      }

      // Check if already liked
      const hasLiked = await storage.hasUserLiked(materialId, fingerprint);

      if (hasLiked) {
        // Already liked → Unlike (toggle off)
        await storage.removeMaterialLike(materialId, fingerprint);
        await storage.updateMaterialStats(materialId);

        // Return updated status
        const totalLikes = await storage.getMaterialLikes(materialId);
        res.json({ liked: false, totalLikes, message: "Kedvelés törölve" });
      } else {
        // Not liked yet → Like (toggle on)
        await storage.addMaterialLike(materialId, fingerprint, undefined);
        await storage.updateMaterialStats(materialId);

        // Return updated status
        const totalLikes = await storage.getMaterialLikes(materialId);
        res.json({ liked: true, totalLikes, message: "Kedvelve!" });
      }
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // REMOVE like - Public
  app.delete("/api/materials/:id/likes", async (req, res) => {
    try {
      const fingerprint = normalizeFingerprint(req.body?.fingerprint);
      if (!fingerprint) {
        return res.status(400).json({ message: "Fingerprint kötelező" });
      }

      const removed = await storage.removeMaterialLike(req.params.id, fingerprint);
      if (!removed) {
        return res.status(404).json({ message: "Like nem található" });
      }

      // Update material stats
      await storage.updateMaterialStats(req.params.id);

      res.json({ success: true });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // BATCH GET material likes status - Public (optimized for landing page)
  app.post("/api/materials/likes/batch", async (req, res) => {
    try {
      const { materialIds } = req.body;

      if (!Array.isArray(materialIds) || materialIds.length === 0) {
        return res.status(400).json({ message: "Material IDs array kötelező" });
      }

      const fingerprint = normalizeFingerprint(req.body?.fingerprint);
      if (!fingerprint) {
        return res.status(400).json({ message: "Fingerprint kötelező" });
      }

      // Limit batch size to prevent abuse, and only accept plausible material ids
      const idsToQuery = normalizeMaterialIdBatch(materialIds);

      if (idsToQuery.length === 0) {
        return res.json([]);
      }

      const likesData = await storage.getBatchMaterialLikes(idsToQuery, fingerprint);
      res.json(likesData);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ========== BULK OPERATIONS ENDPOINTS (Phase 4) ==========

  // BULK DELETE materials - Admin only
  adminRouter.post("/materials/bulk-delete", async (req, res) => {
    try {
      const result = bulkDeleteSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({
          message: fromError(result.error).toString()
        });
      }

      const { materialIds } = result.data;
      let deletedCount = 0;

      // IMPORTANT: Delete all related records in a transaction to ensure data integrity
      const { emailLogs, materialStats, materialTags, materialLikes, materialRatings, materialComments, materialViews } = await import("@shared/schema");

      await db.transaction(async (tx) => {
        // Delete related records for all materials in bulk
        await tx.delete(emailLogs).where(inArray(emailLogs.htmlFileId, materialIds));
        await tx.delete(materialStats).where(inArray(materialStats.materialId, materialIds));
        await tx.delete(materialTags).where(inArray(materialTags.materialId, materialIds));
        await tx.delete(materialLikes).where(inArray(materialLikes.materialId, materialIds));
        await tx.delete(materialRatings).where(inArray(materialRatings.materialId, materialIds));
        await tx.delete(materialComments).where(inArray(materialComments.materialId, materialIds));
        await tx.delete(materialViews).where(inArray(materialViews.materialId, materialIds));

        // Now we can safely delete the html_files
        // AUDIT 2026-09-01: a válasz eddig a KÉRT darabszámot adta, nem a ténylegesen törölt sorokét
        const removed = await tx.delete(htmlFiles).where(inArray(htmlFiles.id, materialIds)).returning({ id: htmlFiles.id });
        deletedCount = removed.length;
      });

      res.json({
        success: true,
        deletedCount,
        message: `${materialIds.length} anyag sikeresen törölve`
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('Bulk delete error:', error);
      res.status(500).json({ message: err.message });
    }
  });


  // BULK EMAIL send - Admin only
  adminRouter.post("/materials/bulk-email", async (req, res) => {
    try {
      const result = bulkEmailSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({
          message: fromError(result.error).toString()
        });
      }

      // A tömeges küldés még nincs megvalósítva: őszintén 501-et adunk, hamis siker helyett.
      res.status(501).json({ message: "A tömeges e-mail küldés még nem érhető el." });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // BULK MOVE to classroom - Admin only
  adminRouter.post("/materials/bulk-move", async (req, res) => {
    try {
      const result = bulkMoveSchema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({
          message: fromError(result.error).toString()
        });
      }

      const { materialIds, classroom } = result.data;

      // Egy tranzakció: a Studio-leckék adata és forrásjegyzéke is; bármely hiba → semmi nem íródik
      // (docs/specs/2026-11-16-tananyag-evfolyam-modositas.md).
      const moved = await setMaterialClassroom(materialIds, classroom);
      await invalidateHtmlFilesCache();
      res.json({ success: true, movedCount: moved.files });
    } catch (error: unknown) {
      if (error instanceof MaterialClassroomError) return res.status(error.status).json({ message: error.message });
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });


  // ========================================
  // PHASE 9: COMMENT SYSTEM CRUD API
  // ========================================

  // Get comments for a material (public)
  app.get("/api/materials/:id/comments", async (req, res) => {
    try {
      const materialId = req.params.id;

      // SECURITY: this endpoint is public — never expose commenter e-mail addresses
      // (materialComments.authorEmail / users.email) to anonymous visitors.
      const comments = await db
        .select({
          id: materialComments.id,
          materialId: materialComments.materialId,
          userId: materialComments.userId,
          authorName: materialComments.authorName,
          body: materialComments.body,
          isApproved: materialComments.isApproved,
          createdAt: materialComments.createdAt,
          firstName: users.firstName,
          lastName: users.lastName,
        })
        .from(materialComments)
        .leftJoin(users, eq(materialComments.userId, users.id))
        .where(
          and(
            eq(materialComments.materialId, materialId),
            eq(materialComments.isApproved, true)
          )
        )
        .orderBy(desc(materialComments.createdAt))
        .limit(200); // AUDIT 2026-09-01: publikus lista felső korlát nélkül futott

      res.json(comments);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Post a comment (public - no authentication) - WITH XSS PROTECTION
  app.post("/api/materials/:id/comments", async (req, res) => {
    try {
      const materialId = req.params.id;
      const userId = null; // NO AUTH - Always null since authentication is disabled

      // Validate with Zod schema
      const validationResult = insertMaterialCommentSchema.extend({
        body: z.string().min(1, "Comment content is required").max(5000, "Comment is too long"),
        authorName: z.string().min(1, "Author name is required").max(100, "Name is too long"),
        authorEmail: z.string().email("Valid email is required"),
      }).safeParse({
        materialId,
        userId,
        body: req.body.body,
        authorName: req.body.authorName,
        authorEmail: req.body.authorEmail,
        isApproved: false,
      });

      if (!validationResult.success) {
        const errorMessage = fromError(validationResult.error).toString();
        return res.status(400).json({ message: errorMessage });
      }

      const { body: commentBody, authorName, authorEmail } = validationResult.data;

      // Hibavadászat B4: nem létező anyaghoz írt hozzászólás idegenkulcs-hiba (500) helyett 404
      // Review #413: csak az azonosítót kérdezzük le — a teljes sor a (nagy) PDF-tartalmat is beolvasná.
      const [commentedFile] = await db.select({ id: htmlFiles.id }).from(htmlFiles).where(eq(htmlFiles.id, materialId)).limit(1);
      if (!commentedFile) {
        return res.status(404).json({ message: "Tananyag nem található" });
      }

      // Sanitize inputs to prevent XSS attacks
      const sanitizedComment = {
        materialId,
        userId,
        authorName: sanitizeText(authorName),  // Strip all HTML
        authorEmail: sanitizeEmail(authorEmail),  // Clean email
        body: sanitizeText(commentBody),  // Strip all HTML - comments are plain text
        isApproved: false,
      };


      await db.insert(materialComments).values(sanitizedComment);

      logger.info('[COMMENT] New comment submitted for moderation:', {
        materialId,
        authorEmail: sanitizedComment.authorEmail,
        bodyLength: sanitizedComment.body.length,
      });

      res.json({ success: true, message: "A hozzászólásod moderálásra vár. Jóváhagyás után látható lesz." });
    } catch (error: unknown) {
      logger.error('[COMMENT] Error submitting comment:', error);
      res.status(500).json({ message: "Hiba történt a hozzászólás elküldésekor" });
    }
  });

  // ========================================
  // PHASE 10: EXPORT & QR CODE GENERATION
  // ========================================

  // Generate QR code for material (public)
  app.get("/api/materials/:id/qr", async (req, res) => {
    try {
      const materialId = req.params.id;
      const QRCode = (await import("qrcode")).default;

      // Generate QR code for material URL
      const materialUrl = getMaterialPreviewUrl(materialId);
      const qrDataUrl = await QRCode.toDataURL(materialUrl, {
        errorCorrectionLevel: "H",
        width: 512,
        margin: 2
      });

      res.json({ qrCode: qrDataUrl, url: materialUrl });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Database diagnostic endpoint (public access)
  adminRouter.get("/database/info", async (req, res) => {
    try {

      // P-053-A: count(*) instead of loading the whole users table / lesson list.
      const countOf = async (table: typeof htmlFiles | typeof users) =>
        (await db.select({ n: sql<number>`count(*)::int` }).from(table))[0]?.n ?? 0;

      // AUDIT 2026-09-01: az adatbázis Postgres (Drizzle pgTable), nem SQLite; a kliens
      // databaseUrl-t is vár — jelszó nélkül, csak host + adatbázisnév.
      let databaseUrl: string | undefined;
      try {
        const raw = process.env.DATABASE_URL;
        if (raw) {
          const u = new URL(raw);
          databaseUrl = `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
        }
      } catch {
        databaseUrl = undefined;
      }

      res.json(await buildDatabaseInfo({
        countMaterials: () => countOf(htmlFiles),
        countUsers: () => countOf(users),
        databaseUrl,
      }));
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Export material as ZIP (public access)
  adminRouter.get("/materials/:id/export", async (req, res) => {
    try {
      const materialId = req.params.id;
      const file = await storage.getHtmlFile(materialId);

      if (!file) {
        return res.status(404).json({ message: "Material not found" });
      }

      const { ZipArchive } = await import("archiver");
      const archive = new ZipArchive({ zlib: { level: 9 } });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${file.title.replace(/[^a-z0-9]/gi, '_')}.zip"`);

      archive.pipe(res);
      archive.append(file.content, { name: "index.html" });
      archive.append(JSON.stringify({
        title: file.title,
        description: file.description,
        classroom: file.classroom,
        createdAt: file.createdAt
      }, null, 2), { name: "metadata.json" });

      await archive.finalize();
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // ========================================
  // SEO: SITEMAP.XML ENDPOINT
  // ========================================

  app.get("/sitemap.xml", async (req, res) => {
    try {
      // AUDIT 2026-09-01: a kliens által küldött Host fejléc ne kerüljön a publikus,
      // cache-elt sitemap-be (host-header injection) — konfigurált bázis-URL
      const baseUrl = getBaseUrl();

      // Only link to materials that can be opened.
      const materials = await storage.getAllHtmlFiles();

      // Build sitemap XML
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <!-- Homepage -->
  <url>
    <loc>${baseUrl}/</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <lastmod>${new Date().toISOString()}</lastmod>
  </url>
  
  <!-- Jogi oldalak -->
${LEGAL_DOCUMENTS.map((d) => `  <url>
    <loc>${baseUrl}${d.path}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.3</priority>
  </url>`).join('\n')}
  <!-- Materials -->
${materials.map((material) => `  <url>
    <loc>${baseUrl}/preview/${material.id}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
    <lastmod>${new Date(material.createdAt).toISOString()}</lastmod>
  </url>`).join('\n')}
</urlset>`;

      res.header('Content-Type', 'application/xml');
      res.header('Cache-Control', 'public, max-age=3600'); // Cache for 1 hour
      res.send(sitemap);

      logger.info(`[SEO] Sitemap generated with ${materials.length} materials`);
    } catch (error: unknown) {
      logger.error('[SEO] Sitemap generation error:', error);
      res.status(500).send('Error generating sitemap');
    }
  });

  // ========================================
  // ADMIN: DOWNLOAD SOURCE CODE AS ZIP
  // ========================================

  adminRouter.get("/download-source", async (req, res) => {
    try {
      logger.info('[ADMIN] Source code download requested');

      const { ZipArchive } = await import("archiver");
      const fs = await import("fs/promises");
      const path = await import("path");

      const archive = new ZipArchive({
        zlib: { level: 6 } // Good compression but faster than 9
      });

      // Set response headers BEFORE piping
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="anyagok-profiknak-source-${timestamp}.zip"`);
      res.setHeader("Cache-Control", "no-cache");

      // Error handling
      archive.on('error', (err) => {
        logger.error('[ADMIN] Archive error:', err);
        if (!res.headersSent) {
          res.status(500).json({ message: "Hiba a forráskód letöltése során: " + err.message });
        }
      });

      archive.on('warning', (err) => {
        logger.warn('[ADMIN] Archive warning:', err);
      });

      // Pipe archive to response AFTER setting headers
      archive.pipe(res);

      // Get project root directory
      const projectRoot = process.cwd();
      logger.info('[ADMIN] Project root:', projectRoot);

      // Key directories to include
      const directories = ['client', 'server', 'shared'];
      const rootFiles = ['package.json', 'tsconfig.json', 'vite.config.ts', 'drizzle.config.ts', 'tailwind.config.ts', 'postcss.config.js'];

      // Add directories
      for (const dir of directories) {
        const dirPath = path.join(projectRoot, dir);
        try {
          await fs.access(dirPath);
          archive.directory(dirPath, dir);
          logger.info(`[ADMIN] Added directory: ${dir}`);
        } catch {
          logger.warn(`[ADMIN] Directory not found: ${dir}`);
        }
      }

      // Add root files
      for (const file of rootFiles) {
        const filePath = path.join(projectRoot, file);
        try {
          await fs.access(filePath);
          archive.file(filePath, { name: file });
          logger.info(`[ADMIN] Added file: ${file}`);
        } catch {
          logger.warn(`[ADMIN] File not found: ${file}`);
        }
      }

      // Add a README for the downloaded source
      const readmeContent = `# Anyagok Profiknak - Forráskód

## Telepítés

1. Csomagold ki a ZIP fájlt
2. Telepítsd a függőségeket:
   \`\`\`bash
   npm install
   \`\`\`

3. Állítsd be a környezeti változókat (.env fájl):
   - DATABASE_URL
   - ADMIN_EMAIL
   - ANTHROPIC_API_KEY
   - OPENAI_API_KEY
   - VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
   - RESEND_API_KEY, RESEND_FROM_EMAIL
   - További változók a projekt dokumentációjában

4. Indítsd el a fejlesztői szervert:
   \`\`\`bash
   npm run dev
   \`\`\`

## Dokumentáció

Részletes információk a README fájlokban.

## Letöltés dátuma
${new Date().toLocaleString('hu-HU')}
`;

      archive.append(readmeContent, { name: 'README-DOWNLOAD.md' });
      logger.info('[ADMIN] Added README-DOWNLOAD.md');

      // Finalize the archive (this starts the streaming)
      logger.info('[ADMIN] Finalizing archive...');
      await archive.finalize();

      logger.info('[ADMIN] Source code archive created and sent successfully');
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[ADMIN] Source download error:', error);
      if (!res.headersSent) {
        res.status(500).json({ message: "Hiba a forráskód letöltése során: " + err.message });
      }
    }
  });

  // ========================================
  // STATIC SOURCE CODE DOWNLOAD
  // ========================================

  app.get("/download-source-static", isAuthenticatedAdmin, async (req, res) => {
    try {
      const fs = await import("fs");

      const filePath = "/tmp/anyagok-profiknak-source.tar.gz";

      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ message: "Forráskód fájl nem található" });
      }

      res.setHeader("Content-Type", "application/gzip");
      res.setHeader("Content-Disposition", "attachment; filename=anyagok-profiknak-source.tar.gz");

      const fileStream = fs.createReadStream(filePath);
      // AUDIT 2026-09-01: kezeletlen 'error' esemény (fájl eltűnik az existsSync után) →
      // uncaughtException → szerverleállás
      fileStream.on("error", (streamErr) => {
        logger.error("[SOURCE-DOWNLOAD] stream error:", streamErr);
        if (!res.headersSent) {
          res.status(500).json({ message: "Hiba a letöltés során" });
        } else {
          res.destroy();
        }
      });
      fileStream.pipe(res);
    } catch (error: unknown) {
      logger.error('[STATIC] Download error:', error);
      res.status(500).json({ message: "Hiba a letöltés során" });
    }
  });

  // ========================================
  // ROBOTS.TXT ENDPOINT
  // ========================================

  app.get("/robots.txt", (req, res) => {
    const baseUrl = getBaseUrl(); // AUDIT 2026-09-01: ld. sitemap

    const robotsTxt = `# Anyagok Profiknak - robots.txt
User-agent: *
Allow: /
Allow: /preview/
Disallow: /admin

# Sitemap
Sitemap: ${baseUrl}/sitemap.xml

# Crawl-delay
Crawl-delay: 1`;

    res.header('Content-Type', 'text/plain');
    res.send(robotsTxt);
  });




  // NOTE: DO NOT add a catch-all 404 handler here!
  // The Vite middleware (in development) or static file server (in production)
  // will handle all non-API routes and serve the SPA.

  // ========================================
  // MATERIAL IMPROVEMENT ENDPOINTS
  // ========================================

  // POST /api/admin/improve-material/:id - Async AI improvement (returns immediately, polls for result)
  // GET /api/admin/improve-material/status/:jobId - Poll job status
  const { registerImprovementRoutes } = await import('./improveAsync');
  registerImprovementRoutes(adminRouter);

  // GET /api/admin/improved-files - List all improved files
  adminRouter.get("/improved-files", async (req: Request, res) => {
    try {
      const { status, originalFileId } = req.query;
      const files = await storage.getAllImprovedHtmlFiles(
        status as string | undefined,
        originalFileId as string | undefined
      );
      res.json(files);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[IMPROVED-FILES] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // GET /api/admin/improved-files/:id - Get single improved file with original
  adminRouter.get("/improved-files/:id", async (req: Request, res) => {
    try {
      const { id } = req.params;
      const improved = await storage.getImprovedHtmlFile(id);
      if (!improved) {
        return res.status(404).json({ message: "Javított fájl nem található" });
      }

      const original = await storage.getHtmlFile(improved.originalFileId);
      res.json({
        ...improved,
        originalFile: original,
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[IMPROVED-FILE] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // POST /api/admin/improved-files/:id/apply - Apply improved file to original
  adminRouter.post("/improved-files/:id/apply", async (req: Request, res) => {
    try {
      const { id } = req.params;
      const { notes } = req.body || {};
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({ message: 'Nincs bejelentkezve' });
      }

      logger.info(`[APPLY-IMPROVED] Starting apply for improved file: ${id}, user: ${userId}`);

      // Quick diagnostic: check improved file content before apply
      const preCheck = await storage.getImprovedHtmlFile(id);
      if (preCheck) {
        logger.info(`[APPLY-IMPROVED] Pre-check: status=${preCheck.status}, contentLength=${preCheck.content?.length || 0}, first100="${preCheck.content?.substring(0, 100)}"`);
      }

      // Delegate entirely to storage (single DB query inside transaction)
      const result = await applyTrackedImprovement(id, userId, notes);
      
      logger.info(`[APPLY-IMPROVED] ✅ Success! originalFileId: ${result.originalFile.id}, backupId: ${result.backupId || 'none'}`);

      res.json({
        success: true,
        originalFileId: result.originalFile.id,
        originalFileTitle: result.originalFile.title,
        backupId: result.backupId,
        workflowId: result.workflowId,
        message: 'Javított fájl sikeresen alkalmazva',
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[APPLY-IMPROVED] ❌ Error:', err.message);
      logger.error('[APPLY-IMPROVED] Stack:', err.stack);
      res.status(500).json({
        message: err.message || 'Hiba történt az alkalmazás során'
      });
    }
  });


  // PATCH /api/admin/improved-files/:id - Update improved file status/notes
  adminRouter.patch("/improved-files/:id", async (req: Request, res) => {
    try {
      const { id } = req.params;
      const { status, improvementNotes } = req.body || {};

      if (!status || !['pending', 'approved', 'rejected'].includes(status)) {
        return res.status(400).json({ message: "Érvénytelen státusz" });
      }

      const updated = await storage.updateImprovedHtmlFileStatus(id, status, undefined, improvementNotes);
      if (!updated) {
        return res.status(404).json({ message: "Javított fájl nem található" });
      }

      res.json(updated);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[UPDATE-IMPROVED] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // DELETE /api/admin/improved-files/:id - Delete improved file
  adminRouter.delete("/improved-files/:id", async (req: Request, res) => {
    try {
      const { id } = req.params;

      // Allow deletion of any status (no restriction)

      const deleted = await storage.deleteImprovedHtmlFile(id);
      if (!deleted) {
        return res.status(404).json({ message: "Javított fájl nem található" });
      }

      res.json({ success: true });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[DELETE-IMPROVED] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // GET /api/admin/improved-files/:id/debug - Diagnostic: show actual DB state
  adminRouter.get("/improved-files/:id/debug", async (req: Request, res) => {
    try {
      const improved = await storage.getImprovedHtmlFile(req.params.id);
      if (!improved) {
        return res.status(404).json({ message: "Improved file not found in DB" });
      }

      const original = await storage.getHtmlFile(improved.originalFileId);

      res.json({
        improved: {
          id: improved.id,
          status: improved.status,
          contentLength: improved.content?.length || 0,
          contentFirst200: improved.content?.substring(0, 200) || '(empty)',
          hasHtmlTag: improved.content?.includes('<html') || false,
          hasDoctype: improved.content?.includes('<!DOCTYPE') || false,
          isPlaceholder: improved.content?.includes('Feldolgozás alatt') || false,
          originalFileId: improved.originalFileId,
          createdAt: improved.createdAt,
        },
        original: original ? {
          id: original.id,
          title: original.title,
          contentLength: original.content?.length || 0,
          contentFirst200: original.content?.substring(0, 200) || '(empty)',
        } : null,
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      res.status(500).json({ message: err.message });
    }
  });

  // Older clients use this URL; all applications now share validation and backup.
  adminRouter.post("/improved-files/:id/force-apply", async (req: Request, res) => {
    try {
      const result = await applyTrackedImprovement(req.params.id, req.user!.id, 'Ellenőrzött alkalmazás mentéssel');
      res.json({ ...result, log: ['A tananyag mentéssel alkalmazva és visszaolvasva.'] });
    } catch (error) {
      res.status(409).json({ message: error instanceof Error ? error.message : 'Az alkalmazás megállt.' });
    }
  });
  // ========================================
  // MATERIAL IMPROVEMENT BACKUP ENDPOINTS
  // ========================================

  // GET /api/admin/improvement-backups - List all improvement backups
  adminRouter.get("/improvement-backups", async (req: Request, res) => {
    try {
      const { originalFileId } = req.query;
      const backups = await storage.getAllMaterialImprovementBackups(
        originalFileId as string | undefined
      );
      res.json(backups);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[IMPROVEMENT-BACKUPS] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // GET /api/admin/improvement-backups/:id - Get single backup
  adminRouter.get("/improvement-backups/:id", async (req: Request, res) => {
    try {
      const { id } = req.params;
      const backup = await storage.getMaterialImprovementBackup(id);
      if (!backup) {
        return res.status(404).json({ message: "Backup nem található" });
      }
      res.json(backup);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[IMPROVEMENT-BACKUP] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // POST /api/admin/improvement-backups/:id/restore - Restore from backup
  adminRouter.post("/improvement-backups/:id/restore", async (req: Request, res) => {
    try {
      const { id } = req.params;
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ message: 'Nincs bejelentkezve' });
      }

      const result = await storage.restoreFromMaterialImprovementBackup(id, userId);
      res.json({
        success: true,
        restoredFile: result.restoredFile,
        message: 'Fájl sikeresen visszaállítva',
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[RESTORE-BACKUP] Error:', error);
      res.status(500).json({
        message: err.message || 'Hiba történt a visszaállítás során'
      });
    }
  });

  // DELETE /api/admin/improvement-backups/:id - Delete backup
  adminRouter.delete("/improvement-backups/:id", async (req: Request, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteMaterialImprovementBackup(id);
      if (!deleted) {
        return res.status(404).json({ message: "Backup nem található" });
      }
      res.json({ success: true });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error('[DELETE-BACKUP] Error:', error);
      res.status(500).json({ message: err.message || 'Hiba történt' });
    }
  });

  // Register admin router with authentication middleware
  // ALL /api/admin/* routes require admin authentication
  app.use('/api/admin', isAuthenticatedAdmin, adminRouter);

  // ========================================
  // UNIFIED ERROR HANDLER MIDDLEWARE (Moved to end to catch all admin route errors)
  // ========================================

  app.use((err: APIError, req: Request, res: Response, _next: NextFunction) => {
    // Log error
    logger.error('[API Error]', {
      error: err.message,
      stack: err.stack,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString()
    });

    // Determine status code
    const statusCode = err.status || 500;

    // Determine error type
    let errorType = 'INTERNAL_ERROR';
    let userMessage = 'Váratlan hiba történt. Kérlek próbáld újra később.';

    if (statusCode === 400) {
      errorType = 'VALIDATION_ERROR';
      userMessage = err.message || 'Hibás kérés';
    } else if (statusCode === 401) {
      errorType = 'AUTH_ERROR';
      userMessage = 'Nincs jogosultságod ehhez a művelethez';
    } else if (statusCode === 403) {
      // AUDIT 2026-09-02: CORS/Origin tiltás — eddig "Váratlan hiba" (INTERNAL_ERROR) szöveggel ment ki
      errorType = 'FORBIDDEN';
      userMessage = 'A kérés forrása nem engedélyezett';
    } else if (statusCode === 404) {
      errorType = 'NOT_FOUND';
      userMessage = 'A keresett erőforrás nem található';
    } else if (statusCode === 429) {
      errorType = 'RATE_LIMIT';
      userMessage = 'Túl sok kérés. Kérlek várj egy kicsit.';
    } else if (err.message?.includes('AI') || err.message?.includes('API')) {
      errorType = 'AI_ERROR';
      userMessage = 'Az AI szolgáltatás átmenetileg nem elérhető. Próbáld újra.';
    }

    // Response format
    res.status(statusCode).json({
      error: {
        type: errorType,
        message: userMessage,
        code: err.code || `ERR_${statusCode}`,
        ...(process.env.NODE_ENV === 'development' && {
          details: err.message,
          stack: err.stack
        })
      }
    });
  });

  const httpServer = createServer(app);

  return httpServer;
}
