import { createHash } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { clientIpKey } from "./lib/client-ip";
import { partialLimiter, resultLimiter, statusLimiter } from "./lesson-result-limits";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { arbiterVerdicts, lessonResultEmails, lessons, users } from "../shared/schema";
import { lessonSchema } from "../shared/lesson-schema";
import { buildCombinedResultEmail, buildResultEmail, GUEST_LEARNER, gradePartialQuiz, gradeQuiz, gradeTasks, resultRequestSchema, type GradedQuiz, type GradedTasks } from "../shared/lesson-result-email";
import { experienceRoundSizes } from "../shared/lesson-experience";
import { roundTooOld } from "../shared/quiz-round";
import { isAutomatedClient } from "../shared/automated-client";
import { FAMILY_LOG_RECIPIENT, familyMailFooter, resultRecipientsFor } from "./result-recipients";
import { arbiterCacheKey } from "./arbiter/arbiter";
import { getMaterialPreviewUrl } from "./utils/config";
import type { AttemptAnswer, AttemptQuestion } from "../shared/lesson-attempt";
import { logger } from "./lib/logger";
import { recordLearnerActivity, resolveLearner } from "./learners";
import { missedQuizTopics } from "../shared/missed-topics";
import { contributorKey, maybeRelaxTightening, recordTaskResults } from "./task-results";
import { isTwoPartExperience, markPairDelivered, PAIR_WINDOW_DAYS, pairOrPark, resultCombinedEmailEnabled, takeParkedForLegacy, type PairedParts, type PendingLearner, type StoredPart } from "./lesson-result-combine";

/**
 * Tanulói eredmény e-mailben az adminoknak (docs/specs/2026-10-17-eredmeny-email.md) — „motorháztető alatt”: a tanuló felülete
 * nem függ tőle. Körönként egy levél (lesson_result_emails egyedi kulcs), a pontozás a szerveren fut (a kliens pontszámát nem
 * fogadjuk), a címzettek az ADMIN_EMAILS listája.
 */
export type Sender = (subject: string, html: string, to: string, idempotencyKey: string, family: boolean) => Promise<unknown>;
let sender: Sender | null = null;
/** Teszthez: a valódi Resend-küldő helyett. */
export function setResultSender(next: Sender | null) { sender = next; }
async function send(subject: string, html: string, to: string, idempotencyKey: string, family: boolean) {
  if (sender) return sender(subject, html, to, idempotencyKey, family);
  // Biztonság: tesztfuttatásban (NODE_ENV=test) valódi levél sosem megy, csak a teszt által beállított küldőn át.
  if (process.env.NODE_ENV === "test") throw new Error("Tesztkörnyezetben nincs valódi e-mail-küldés.");
  const { sendAdminNotification } = await import("./resend");
  // Átfogó review: a tárgy a tanuló keresztnevét tartalmazhatja — csendes küldés (a név nem kerül a naplóba).
  return sendAdminNotification(subject, html, to, { quiet: true, idempotencyKey, ...(family ? { logRecipient: FAMILY_LOG_RECIPIENT, notice: true } : {}) });
}

/** Review K3: a naplóba csak a hiba osztálya és (ha van) kódja kerül — üzenet, paraméter, cím nem. */
export function errorClass(error: unknown): string {
  const e = error as { name?: unknown; code?: unknown; cause?: { name?: unknown; code?: unknown } } | null;
  const name = typeof e?.name === "string" && /^[A-Za-z0-9_]{1,60}$/.test(e.name) ? e.name : "Error";
  const code = [e?.code, e?.cause?.code].find(c => (typeof c === "string" || typeof c === "number") && /^[A-Za-z0-9_]{1,40}$/.test(String(c)));
  return code === undefined ? name : `${name} (${code})`;
}

/**
 * Review (2026-11-17): a szolgáltatónak adott idempotencia-kulcs — ugyanarra a körre és címzettre mindig ugyanaz (az időkorlát utáni
 * újrapróba így nem kézbesít másodszor, ha az első küldés mégis célba ért), más körre / fajtára / címzettre más. Lenyomat: a kulcsban
 * nincs e-mail-cím.
 */
export function resultIdempotencyKey(lessonId: string, kind: string, roundKey: string, to: string): string {
  return `lesson-result/${createHash("sha256").update([lessonId, kind, roundKey, to.trim().toLowerCase()].join("|")).digest("hex")}`;
}
/** Az újrapróba késleltetése (a meghiúsult címzett és a váratlan kivétel után is). */
let retryDelayMs = 60_000;
/** Teszthez: a késleltetés rövidítése; a korábbi értéket adja vissza. */
/** PR #577 review: a végleges levél felülírás-ellenőrzésének korlátos próbaszáma (átmeneti DB-hiba). */
const SUPERSEDE_CHECK_ATTEMPTS = 4;
export function setRetryDelay(ms: number): number { const previous = retryDelayMs; retryDelayMs = ms; return previous; }

/**
 * B6 (docs/specs/2026-11-25-eredmeny-email-b6.md; #510 R14, R41): a küldés alatt álló kísérletek és a halasztott újrapróbák
 * nyilvántartása — a leállítási ürítés (`flushLessonResults`) a halasztottat előrehozza, a futót a határidőig megvárja. Leállítás
 * közben a halasztás és a pillanatkép-késleltetés nulla: ami ekkor keletkezik, azonnal fut.
 */
let shuttingDown = false;
const inFlight = new Set<Promise<unknown>>();
const deferred = new Map<ReturnType<typeof setTimeout>, () => void>();
function track<T>(work: Promise<T>): Promise<T> {
  inFlight.add(work);
  void work.finally(() => inFlight.delete(work)).catch(() => undefined);
  return work;
}
function defer(run: () => void): void {
  if (shuttingDown) { run(); return; }
  const timer = setTimeout(() => { deferred.delete(timer); run(); }, retryDelayMs);
  timer.unref?.();
  deferred.set(timer, run);
}
/** Review #607: az újrapróba előtti várakozás (`retryDelayMs`), amelyet a leállítási ürítés előrehoz (a `deferred` része). */
function retryPause(): Promise<void> {
  return new Promise<void>(resolve => defer(resolve));
}

/**
 * PR #495 (Codex P2): a foglalás felszabadítása korlátozott újrapróbával — ha a küldés bukik ÉS az első `array_remove` is átmeneti
 * adatbázishibát kap, a címzett különben végleg a `delivered` listában ragadna, és minden későbbi hívás ismétlődésnek venné. A végleg
 * sikertelen felszabadítás csak a hiba osztályával naplózódik; ezt a (nem helyreállítható) esetet a kanban #128 fedi.
 */
const RELEASE_ATTEMPTS = 3;
let releaseBackoffMs = 200;
let releaseFault: (() => void) | null = null;
/** Teszthez: hibainjektálás a felszabadítás kísérletei elé (dobhat), és a kísérletek közti várakozás. */
export function setReleaseFault(fault: (() => void) | null, backoffMs = 200): void { releaseFault = fault; releaseBackoffMs = backoffMs; }
async function releaseClaim(id: string, key: string): Promise<boolean> {
  for (let attempt = 1; attempt <= RELEASE_ATTEMPTS; attempt++) {
    try {
      releaseFault?.();
      await db.update(lessonResultEmails).set({ delivered: sql`array_remove(${lessonResultEmails.delivered}, ${key})` }).where(eq(lessonResultEmails.id, id));
      return true;
    } catch (error) {
      if (attempt === RELEASE_ATTEMPTS) {
        logger.error(`[LESSON-RESULT] a foglalás felszabadítása ${RELEASE_ATTEMPTS} kísérlet után sem sikerült (kanban #128): ${errorClass(error)}`);
        return false;
      }
      await new Promise(resolve => setTimeout(resolve, releaseBackoffMs * attempt));
    }
  }
  return false;
}

/** Review K2: a levélküldés időkorlátja (a szolgáltató hívása nem tarthatja korlátlanul a kézbesítés-foglalást). */
let sendTimeoutMs = 30_000;
/** Teszthez: az időkorlát rövidítése; a korábbi értéket adja vissza. */
export function setSendTimeout(ms: number): number { const previous = sendTimeoutMs; sendTimeoutMs = ms; return previous; }
class SendTimeoutError extends Error { constructor() { super("A levélküldés időkorlátja lejárt."); this.name = "SendTimeoutError"; } }
function withSendTimeout<T>(sending: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SendTimeoutError()), sendTimeoutMs); timer.unref?.(); });
  return Promise.race([sending, limit]).finally(() => clearTimeout(timer));
}

export const roundKeyOf = (...parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex");

/**
 * Bontás B4a: a „félbehagyva” / körönként-egy-levél szerveroldal kapcsolója (`RESULT_PARTIAL_EMAIL=on`). Minden más érték vagy hiány = KI:
 * a főági viselkedés változatlan (a jelzősor sem íródik). Minden kérésnél frissen olvasva (a teszt és az élesítés is átállíthatja).
 */
export const resultPartialEmailEnabled = (env: NodeJS.ProcessEnv = process.env) => env.RESULT_PARTIAL_EMAIL === "on";
/**
 * #510 R18 / R27: a véglegesítés tartós, tanulófüggetlen jelzősora a kézbesítés-nyilvántartásban (sémaváltozás nélkül: ez a körkulcs, üres
 * `delivered`) — újraindítás után, más példányon és bármely kilétnél is megfogja ugyanannak a körnek az ismételt végleges beküldését.
 */
export const finalRoundKeyOf = (roundId: string, kind: "tasks" | "quiz" = "quiz") => roundKeyOf("final-round", kind, roundId);
/**
 * #510 R42: a jelzősor ELSŐ rögzítőjének álnevesített tulajdonos-sora (lecke + fajta + kör + kilét; üres kézbesítés), a jelzősorral egy
 * tranzakcióban — ha a kérés a jelzősor után, a 202 előtt megszakad, az eredeti beküldő ismétlése továbbmehet (más kilét duplikátum).
 */
export const finalOwnerKeyOf = (who: string, kind: "tasks" | "quiz", roundId: string) => roundKeyOf("final-owner", kind, roundId, who);
let finalMarkerFault: ((stage: "insert" | "ttl") => void) | null = null;
/** Teszthez: hibainjektálás a végleges jelzősor írása (`insert`) vagy élettartam-frissítése (`ttl`) elé; `null` kikapcsolja. */
export function setFinalMarkerFault(fault: ((stage: "insert" | "ttl") => void) | null): void { finalMarkerFault = fault; }
let ownerCheckFault: (() => void) | null = null;
/** Teszthez: hibainjektálás a végleges kör tulajdonos-lekérdezése elé. */
export function setOwnerCheckFault(fault: (() => void) | null): void { ownerCheckFault = fault; }
let finalClaimFault: (() => void) | null = null;
/** Teszthez (R42): a jelzősor UTÁN, a 202 előtt megszakadó kérés szimulálása. */
export function setFinalClaimFault(fault: (() => void) | null): void { finalClaimFault = fault; }
let pairingFault: (() => void) | null = null;
/** Teszthez (R47 szerver): a párosítás feloldásának átmeneti (adatbázis-) hibája. */
export function setPairingFault(fault: (() => void) | null): void { pairingFault = fault; }
let roundStateFault: ((stage: "finalized" | "partialSent") => void) | null = null;
/** Teszt-kampó (PR #577 review): a kör-állapot lekérdezéseinek (véglegesített? / kiment a részleges?) átmeneti hibája. */
export function setRoundStateFault(fault: ((stage: "finalized" | "partialSent") => void) | null): void { roundStateFault = fault; }

/**
 * #510 R27 + R42: a jelzősor és a tulajdonos-sor egy tranzakcióban. Igaz, ha ez az ELSŐ végleges beküldés a körre. Ismétlésnél a jelzősor
 * `created_at`-ja best effort frissül (R51 L2: a hibája nem kerüli meg a hívó tulajdonos-ellenőrzését); az írás hibája a hívóhoz jut (503).
 */
async function claimFinalRound(lessonId: string, kind: "tasks" | "quiz", roundId: string, percent: number, who: string, legacyRoundId?: string): Promise<boolean> {
  finalMarkerFault?.("insert");
  const fresh = await db.transaction(async tx => {
    const marker = await tx.insert(lessonResultEmails).values({ lessonId, kind, roundKey: finalRoundKeyOf(roundId, kind), percent })
      .onConflictDoNothing().returning({ id: lessonResultEmails.id });
    if (!marker.length) return false;
    // Review #613 (B8): az új azonosítójú kör a régi azonosítóját is lefoglalja — a régi kliens késői végleges beküldése így duplikátum;
    // ha a régi azonosítóval már véglegesítették (régi kliens), ez a beküldés duplikátum (tulajdonos-sor nélkül).
    if (legacyRoundId && legacyRoundId !== roundId) {
      const legacy = await tx.insert(lessonResultEmails).values({ lessonId, kind, roundKey: finalRoundKeyOf(legacyRoundId, kind), percent })
        .onConflictDoNothing().returning({ id: lessonResultEmails.id });
      if (!legacy.length) return false;
    }
    await tx.insert(lessonResultEmails).values({ lessonId, kind, roundKey: finalOwnerKeyOf(who, kind, roundId), percent }).onConflictDoNothing();
    return true;
  });
  if (fresh) return true;
  try {
    finalMarkerFault?.("ttl");
    await db.update(lessonResultEmails).set({ createdAt: sql`now()` })
      .where(and(eq(lessonResultEmails.lessonId, lessonId), eq(lessonResultEmails.kind, kind), eq(lessonResultEmails.roundKey, finalRoundKeyOf(roundId, kind))));
  } catch (error) { logger.error(`[LESSON-RESULT] a végleges jelző élettartama nem frissült: ${errorClass(error)}`); }
  return false;
}

/**
 * Küldés a címzettlistának; körönként (lecke, fajta, roundKey) egy levél címzettenként. Review #280: a kézbesítés címzettenként
 * nyilvántartott (`delivered`: kézbesítve VAGY éppen küldés alatt — a foglalás a küldés ELŐTT, atomi módosítással történik) — a
 * meghiúsult címzett a következő azonos hívással és egy 60 s-os automatikus újrapróbálással pótolódik, a már kézbesített (vagy más
 * hívás által éppen küldött) nem kap másodikat. Sosem dob — a hiba a naplóba megy.
 */
async function sendLessonResultOnce(input: { lessonId: string; roundKey: string; learner: string; learnerFirst?: string; learnerId?: string; guest?: boolean; graded: GradedTasks | GradedQuiz;
  /** S2d: a címzett megállapításához, ha a hívó tevékenységet nem naplóz (`learnerId` nélkül); a családi gyerek levele a szülőé. */
  recipientLearnerId?: string;
  /** U4b: összevont levél (a két rész egy levélben); a jelzősor a `graded` (feladat-) részé, a körkulcs a két körből képzett. */
  combined?: { tasks: GradedTasks | null; quiz: GradedQuiz | null } }, retry = true, report?: { failed: number }): Promise<{ sent: number; duplicate: boolean }> {
  try {
    const [row] = await db.select({ json: lessons.json, htmlFileId: lessons.htmlFileId }).from(lessons).where(eq(lessons.id, input.lessonId));
    const lesson = row ? lessonSchema.safeParse(row.json) : null;
    if (!row || !lesson?.success) return { sent: 0, duplicate: false };
    const fresh = await db.insert(lessonResultEmails)
      .values({ lessonId: input.lessonId, kind: input.graded.kind, roundKey: input.roundKey, percent: input.graded.summary.percent })
      .onConflictDoNothing().returning({ id: lessonResultEmails.id });
    // Tanulói profil (S2): a kör első beküldésekor a párosított tanuló tevékenységnaplójába (az újrapróba nem duplikál).
    if (fresh.length && input.learnerId) {
      await recordLearnerActivity({ learnerId: input.learnerId, materialId: row.htmlFileId, kind: "result", percent: input.graded.summary.percent,
        summary: `${lesson.data.title} — ${input.graded.kind === "tasks" ? "Feladatok" : "Kvíz"}`,
        // SZULOI-HETI-KERDESTEMA: at most 3 missed question topics of a quiz round (never the child's answer).
        missedTopics: missedQuizTopics(lesson.data, input.graded) });
    }
    const [claim] = await db.select({ id: lessonResultEmails.id, delivered: lessonResultEmails.delivered, createdAt: lessonResultEmails.createdAt }).from(lessonResultEmails)
      .where(and(eq(lessonResultEmails.lessonId, input.lessonId), eq(lessonResultEmails.kind, input.graded.kind), eq(lessonResultEmails.roundKey, input.roundKey)));
    const { recipients, family } = await resultRecipientsFor(input.recipientLearnerId ?? input.learnerId);
    // S2d: a szülő nem kér levelet (vagy a profil / fiók megszűnt) — lezárt eset: nincs újrapróba, a félretett tartalom törölhető.
    if (family && !recipients.length) return { sent: 0, duplicate: true };
    if (!recipients.length) { logger.warn("[LESSON-RESULT] nincs címzett (ADMIN_EMAILS)"); return { sent: 0, duplicate: false }; }
    const missing = recipients.filter(r => !claim.delivered.includes(r.key));
    if (!missing.length) return { sent: 0, duplicate: true };
    // Review K1: a levél a foglalás ELŐTT áll össze — ha az összeállítás dob, nincs mit felszabadítani.
    const common = { lessonTitle: lesson.data.title, classroom: lesson.data.classroom, learner: input.learner, learnerFirst: input.learnerFirst, guest: input.guest,
      // Codex-review #532: a „Beküldve” ideje a kör ELSŐ beküldéséé (a tárolt sor ideje) — az újrapróba levele így bájtra azonos, és az
      // idempotencia-kulccsal küldött ismétlést a levélszolgáltató nem utasítja el eltérő tartalom miatt.
      url: row.htmlFileId ? getMaterialPreviewUrl(row.htmlFileId) : "", sentAt: claim.createdAt, ...(family ? { footer: familyMailFooter() } : {}) };
    const mail = input.combined ? buildCombinedResultEmail({ ...common, tasks: input.combined.tasks, quiz: input.combined.quiz })
      : buildResultEmail({ ...common, graded: input.graded });
    // Spec 2026-11-17-eredmeny-email-foglalas: atomi FOGLALÁS a küldés előtt — a címzett csak akkor kerül a `delivered` listába, ha még
    // nincs benne; a sorzár miatt két egyidejű hívásból pontosan egy kap sort vissza, az küld (nincs dupla levél).
    const claimed: typeof missing = [];
    const ok: typeof missing = [];
    try {
      for (const recipient of missing) {
        const got = await db.update(lessonResultEmails).set({ delivered: sql`array_append(${lessonResultEmails.delivered}, ${recipient.key})` })
          .where(and(eq(lessonResultEmails.id, claim.id), sql`NOT (${recipient.key} = ANY(${lessonResultEmails.delivered}))`)).returning({ id: lessonResultEmails.id });
        if (got.length) claimed.push(recipient);
      }
      if (!claimed.length) return { sent: 0, duplicate: true };
      // Review K2: a lefagyott küldés nem tarthatja a foglalást — időkorlát után bukottnak számít (felszabadul, az újrapróba pótolja).
      const results = await Promise.allSettled(claimed.map(({ to }) => withSendTimeout(send(mail.subject, mail.html, to, resultIdempotencyKey(input.lessonId, input.graded.kind, input.roundKey, to), family))));
      ok.push(...claimed.filter((_, i) => results[i].status === "fulfilled"));
    } finally {
      // Review K1: a felszabadítás `finally` ágban — bármilyen kivétel (adatbázis, küldő) után a nem kézbesített címzett foglalása
      // felszabadul: a következő azonos hívás vagy az újrapróba pótolja (review #280), levél nem ragad be.
      for (const { key } of claimed.filter(r => !ok.includes(r))) await releaseClaim(claim.id, key);
    }
    if (ok.length < claimed.length) {
      logger.warn(`[LESSON-RESULT] ${claimed.length - ok.length} címzettnek nem ment el${retry ? " — 60 s múlva újrapróbálja" : ""}.`);
      if (retry) defer(() => { void sendLessonResult(input, false); });
    }
    if (report) report.failed = claimed.length - ok.length;
    return { sent: ok.length, duplicate: false };
  } catch (error) {
    // Review K3: csak a hiba osztálya / kódja — a lekérdezés hibaüzenete a paramétereket (e-mail-címet) is tartalmazná.
    logger.error(`[LESSON-RESULT] a küldés nem sikerült: ${errorClass(error)}${retry ? " — újrapróbálja" : ""}`);
    // Review (2026-11-17): a váratlan kivétel (az `allSettled`-en kívül: adatbázis, foglalás) után is egy újrapróba — levél ne vesszen el.
    if (retry) defer(() => { void sendLessonResult(input, false); });
    if (report) report.failed = -1;
    return { sent: 0, duplicate: false };
  }
}
/** B6: minden küldési kísérlet nyilvántartott (a leállítási ürítés megvárja). Sosem dob. */
export function sendLessonResult(...args: Parameters<typeof sendLessonResultOnce>): ReturnType<typeof sendLessonResultOnce> {
  return track(sendLessonResultOnce(...args));
}

/**
 * Eredmény-e-mail B5a-1 (#510 S1b; R1, R5–R7, R15, R18, R21): a FÉLBEHAGYOTT helyi kvíz. A kliens (B5b) a lap háttérbe kerülésekor a kör
 * pillanatképét küldi; itt körönként (lecke + kör) a LEGTÖBB választ tartalmazó pillanatkép vár memóriában, és csak akkor megy EGY
 * „félbehagyva” levél, ha a késleltetés alatt sem újabb pillanatkép, sem végleges beküldés nem érkezik. EMAIL-FELBESZAKADT-DEPLOY
 * (docs/specs/2026-12-02-eredmeny-email-atadas.md): leállításkor a várakozó pillanatkép az adatbázisba kerül, egy másik példány a hátralévő
 * késleltetéssel átveszi; a tanuló bármely példányon rögzített véglegese elnyomja (tartós nyom). Csak `RESULT_PARTIAL_EMAIL=on`.
 */
let partialDelayMs = 15 * 60 * 1000;
/** Teszthez: a késleltetés rövidítése; a korábbi értéket adja vissza. */
export function setPartialDelay(ms: number): number { const previous = partialDelayMs; partialDelayMs = ms; return previous; }
/**
 * EMAIL-FELBESZAKADT-DEPLOY (docs/specs/2026-12-02-eredmeny-email-atadas.md): the serializable content of a waiting snapshot — on
 * shutdown it is handed off to the database (`lesson_result_partial_handoff`) and another instance adopts it. `ownerKey` is the hashed
 * (lesson | learner) key, identical on every instance; `handoffId` is set on an adopted row (its atomic claim decides who sends).
 */
type PartialPayload = { lessonId: string; roundId: string; aliases: string[]; userId: string | null; pairedName: string | null; learnerFirst: string | null;
  /** S2d: a párosított tanuló — csak a címzetthez (a félbehagyott kör tevékenységet nem naplóz). */
  learnerId: string | null;
  guest: boolean; graded: GradedQuiz; ownerKey: string; answered: number; startedAt: number | null; receivedAt: number; handoffId?: string };
/** EMAIL-FELBESZAKADT-DEPLOY: the learner key of the abandoned-mail suppression (hash — the same on every instance and in the DB). */
export const partialOwnerKeyOf = (lessonId: string, who: string) => roundKeyOf("partial-owner", lessonId, who);
type PendingPartial = { timer: ReturnType<typeof setTimeout>; answered: number; owner: string; startedAt: number | null; version: number; dueAt: number;
  payload: PartialPayload; send: (version: number) => Promise<void> };
const pendingPartials = new Map<string, PendingPartial>();
const MAX_PENDING_PARTIALS = 5000;
/** Review K1 (#510): tanulónként legfeljebb ennyi várakozó kör; telítéskor a legrégebbi szorul ki (naplózva). */
export const MAX_PENDING_PER_LEARNER = 3;
/** R21: körönként az AKTUÁLIS pillanatkép változata — a régebbi változat (elavult időzítő / újrapróba) a kapuban megáll. */
const partialVersions = new Map<string, number>();
let partialVersionSeq = 0;
/** Teszthez: a várakozó pillanatképek száma. */
export function pendingPartialCount(): number { return pendingPartials.size; }
/** R11: a pillanatkép körkulcsa a kézbesítés-nyilvántartásban — tanulótól független (lecke + kör; a sor maga leckéhez kötött). */
export const partialRoundKeyOf = (roundId: string) => roundKeyOf("partial-round", "quiz-partial", roundId);
function cancelPartial(key: string): void {
  const entry = pendingPartials.get(key);
  if (entry) { clearTimeout(entry.timer); pendingPartials.delete(key); }
}
/** R15 / R18: a véglegesített körök (lecke + kör → lejárat) memóriában, 24 óráig, korlátos mérettel; a tartós forrás a B4a jelzősora. */
const FINALIZED_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FINALIZED_ROUNDS = 20_000;
const finalizedRounds = new Map<string, number>();
function markFinalized(key: string, now = Date.now()): void {
  finalizedRounds.delete(key);
  if (finalizedRounds.size >= MAX_FINALIZED_ROUNDS) finalizedRounds.delete(finalizedRounds.keys().next().value!);
  finalizedRounds.set(key, now + FINALIZED_TTL_MS);
}
/** Teszthez (újraindítás szimulálása): a memóriabeli véglegesítés-jelzők törlése. */
export function clearFinalizedRounds(): void { finalizedRounds.clear(); }
async function roundFinalized(lessonId: string, roundId: string, now = Date.now()): Promise<boolean> {
  roundStateFault?.("finalized");
  const until = finalizedRounds.get(`${lessonId}|${roundId}`);
  if (until !== undefined && until > now) return true;
  const rows = await db.select({ createdAt: lessonResultEmails.createdAt }).from(lessonResultEmails)
    .where(and(eq(lessonResultEmails.lessonId, lessonId), eq(lessonResultEmails.kind, "quiz"), eq(lessonResultEmails.roundKey, finalRoundKeyOf(roundId, "quiz"))));
  return rows.some(row => now - row.createdAt.getTime() < FINALIZED_TTL_MS);
}
async function partialAlreadySent(lessonId: string, roundId: string): Promise<boolean> {
  roundStateFault?.("partialSent");
  const rows = await db.select({ delivered: lessonResultEmails.delivered }).from(lessonResultEmails)
    .where(and(eq(lessonResultEmails.lessonId, lessonId), eq(lessonResultEmails.kind, "quiz"), eq(lessonResultEmails.roundKey, partialRoundKeyOf(roundId))));
  return rows.some(row => row.delivered.length > 0);
}
/** R1: körönkénti (lecke + kör) kizárás a „félbehagyva” küldés és a véglegesítés felülírás-vizsgálata + levele között (példányon belül). */
const roundLocks = new Map<string, Promise<void>>();
async function withRoundLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  const previous = roundLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  const chained = previous.then(() => current);
  roundLocks.set(key, chained);
  await previous;
  try { return await run(); }
  finally { release(); if (roundLocks.get(key) === chained) roundLocks.delete(key); }
}
/**
 * PR #577 review (R7 a küldés és az újrapróba alatt is): körönként a LEGTÖBB választ tartalmazó pillanatkép — a várakozó törlése
 * (az időzítő lejárta, bukott küldés + függő újrapróba) után is megmarad, amíg a kör nem véglegesül / a részleges ki nem ment.
 */
const bestPartials = new Map<string, { answered: number; owner: string; startedAt: number | null; payload: PartialPayload; send: (version: number) => Promise<void> }>();
function forgetPartial(key: string): void { bestPartials.delete(key); }
/** EMAIL-FELBESZAKADT: a kör várakozó pillanatképének teljes elvetése — az időzítő, a változat (a futó / újrapróbára váró kísérlet a kapuban megáll) és a legjobb pillanatkép. */
function dropPartial(key: string): void { cancelPartial(key); partialVersions.delete(key); forgetPartial(key); }
/** EMAIL-FELBESZAKADT: a (lecke | tanuló) tulajdonos többi körének várakozó pillanatképei (időzítő vagy újrapróba alatt). */
function rivalPartials(owner: string, exceptKey: string | null): string[] {
  const keys = new Set<string>();
  for (const [k, e] of pendingPartials) if (k !== exceptKey && e.owner === owner) keys.add(k);
  for (const [k, e] of bestPartials) if (k !== exceptKey && e.owner === owner) keys.add(k);
  return [...keys];
}
/**
 * EMAIL-FELBESZAKADT (docs/specs/2026-11-29-eredmeny-email-felbeszakadt.md 1. pont; mért: 13 levélből 8 hamis): a félbehagyás tanulói
 * fogalom — a tanuló végleges kvízbeküldése a leckében a többi (lecserélt) körének várakozó „félbehagyva” levelét is elveti. Az utána
 * indított új kör pillanatképe ettől függetlenül ütemeződik (az már valódi félbehagyás lehet).
 */
function supersedeLearnerPartials(owner: string, finalStartedAt: number | null): void {
  // Review #700: csak a véglegesített körnél NEM újabb (kezdési idő szerint; ismeretlennél érkezés szerint) kör várakozója vész el —
  // a tanuló közben indított újabb körének pillanatképe megmarad.
  for (const key of rivalPartials(owner, null)) {
    const held = pendingPartials.get(key)?.startedAt ?? bestPartials.get(key)?.startedAt ?? null;
    if (held !== null && finalStartedAt !== null && held > finalStartedAt) continue;
    dropPartial(key);
    markSuperseded(key);
  }
}
/** Review #700: az elvetett (lecserélt) kör azonosítója 24 óráig — a kör később újra küldött pillanatképe sem ütemeződik újra. */
const supersededRounds = new Map<string, number>();
function markSuperseded(key: string, now = Date.now()): void {
  supersededRounds.delete(key);
  if (supersededRounds.size >= MAX_FINALIZED_ROUNDS) supersededRounds.delete(supersededRounds.keys().next().value!);
  supersededRounds.set(key, now + FINALIZED_TTL_MS);
}
function isSuperseded(key: string, now = Date.now()): boolean {
  const until = supersededRounds.get(key);
  return until !== undefined && until > now;
}
/**
 * Visszaadja, hogy ütemeződött-e. EMAIL-FELBESZAKADT (2. pont): leckénként és tanulónként EGY várakozó pillanatkép — az újabb kör
 * (kezdési idő szerint; ismeretlen kezdésnél érkezés szerint) felváltja a régebbi kör várakozóját, a régebbi kör késve érkező
 * pillanatképe nem ütemeződik.
 */
function schedulePartial(key: string, incoming: PartialPayload, delayMs = partialDelayMs): boolean {
  // Review #811 T3: a newer local snapshot of an ADOPTED round keeps the adopted row's id — the atomic claim stays the first defence.
  const held = (pendingPartials.get(key) ?? bestPartials.get(key))?.payload.handoffId;
  const payload = !incoming.handoffId && held ? { ...incoming, handoffId: held } : incoming;
  const { ownerKey: owner, answered, startedAt } = payload;
  const send = partialSend(payload);
  if (isSuperseded(key)) return false;
  const rivals = rivalPartials(owner, key);
  for (const k of rivals) {
    const held = pendingPartials.get(k)?.startedAt ?? bestPartials.get(k)?.startedAt ?? null;
    if (held !== null && startedAt !== null && startedAt < held) return false;
  }
  for (const k of rivals) { dropPartial(k); markSuperseded(k); dropHandoffLater(k); }
  // R7: a LEGTÖBB választ tartalmazó pillanatkép marad (sorrendcsere, két fül); az időzítő ettől még újraindul.
  const waiting = pendingPartials.get(key) ?? bestPartials.get(key);
  const keep = waiting && waiting.answered > answered ? { answered: waiting.answered, owner: waiting.owner, startedAt: waiting.startedAt ?? startedAt, payload: waiting.payload, send: waiting.send } : { answered, owner, startedAt, payload, send };
  bestPartials.delete(key);
  if (bestPartials.size >= MAX_FINALIZED_ROUNDS) bestPartials.delete(bestPartials.keys().next().value!);
  bestPartials.set(key, keep);
  cancelPartial(key);
  const own = [...pendingPartials.entries()].filter(([, e]) => e.owner === keep.owner).map(([k]) => k);
  if (own.length >= MAX_PENDING_PER_LEARNER) { cancelPartial(own[0]); logger.warn("[LESSON-RESULT] a tanuló legrégebbi várakozó félbehagyott köre kiszorult (tanulónkénti korlát)."); }
  if (pendingPartials.size >= MAX_PENDING_PARTIALS) { cancelPartial(pendingPartials.keys().next().value!); logger.warn("[LESSON-RESULT] a legrégebbi várakozó félbehagyott kör kiszorult (teljes korlát)."); }
  const version = ++partialVersionSeq;
  partialVersions.delete(key);
  if (partialVersions.size >= MAX_FINALIZED_ROUNDS) partialVersions.delete(partialVersions.keys().next().value!);
  partialVersions.set(key, version);
  // EMAIL-FELBESZAKADT-DEPLOY (supersedes review #607's immediate send): a snapshot arriving during shutdown is handed off to the
  // database at once (tracked, so the flush waits for the write) — another instance sends it when due.
  if (shuttingDown) {
    void track(handOffPartials([{ payload: keep.payload, dueAt: Date.now() + delayMs, version, send: keep.send }]));
    return true;
  }
  const timer = setTimeout(() => {
    const entry = pendingPartials.get(key);
    if (!entry || entry.version !== version) return;
    pendingPartials.delete(key);
    void track(entry.send(version)).catch(error => logger.error(`[LESSON-RESULT] a félbehagyott kvíz küldése nem sikerült: ${errorClass(error)}`));
  }, delayMs);
  timer.unref?.();
  pendingPartials.set(key, { timer, version, dueAt: Date.now() + delayMs, ...keep });
  return true;
}

/** EMAIL-FELBESZAKADT-DEPLOY: the send callback of a snapshot, rebuilt from its serializable payload (local or adopted). */
function partialSend(payload: PartialPayload): (version: number) => Promise<void> {
  return async version => {
    const learner = payload.pairedName ?? await learnerName(payload.userId ?? undefined);
    await attemptPartial(payload.lessonId, payload.roundId, version, { lessonId: payload.lessonId, roundKey: partialRoundKeyOf(payload.roundId), learner,
      ...(payload.learnerFirst ? { learnerFirst: payload.learnerFirst } : {}), guest: payload.guest, graded: payload.graded,
      ...(payload.learnerId ? { recipientLearnerId: payload.learnerId } : {}) }, 1, payload.aliases, payload);
  };
}
const splitKey = (key: string) => { const at = key.indexOf("|"); return { lessonId: key.slice(0, at), roundId: key.slice(at + 1) }; };
/** EMAIL-FELBESZAKADT-DEPLOY: the round's handed-off row is void (superseded / finalized) — no other instance may adopt it. Never throws. */
function dropHandoffLater(key: string): void {
  const { lessonId, roundId } = splitKey(key);
  void track(db.execute(sql`UPDATE lesson_result_partial_handoff SET status = 'dropped', payload = NULL, updated_at = now()
    WHERE lesson_id = ${lessonId} AND round_id = ${roundId} AND status = 'pending'`))
    .catch(error => logger.warn(`[LESSON-RESULT] az átadott félbehagyott kör elvetése nem íródott: ${errorClass(error)}`));
}
/**
 * EMAIL-FELBESZAKADT-DEPLOY (decision 3): did the same learner finalize a (not older) round in this lesson AFTER the snapshot arrived —
 * on any instance? Older round = its start precedes the snapshot's round start (unknown start: arrival order, as #700).
 */
async function learnerFinalizedSince(payload: PartialPayload): Promise<boolean> {
  const rows = (await db.execute(sql`SELECT 1 FROM lesson_result_learner_finals WHERE owner_key = ${payload.ownerKey} AND lesson_id = ${payload.lessonId}
    AND created_at > ${new Date(payload.receivedAt)} AND NOT (${payload.startedAt}::bigint IS NOT NULL AND started_at IS NOT NULL AND started_at < ${payload.startedAt}::bigint)
    LIMIT 1`)).rows;
  return rows.length > 0;
}
/**
 * EMAIL-FELBESZAKADT-DEPLOY (decision 4): atomic claim before sending — the round's pending handed-off row(s) become `sent`. An adopted
 * snapshot sends only if it got its OWN row back (two adopters → one mail); a local snapshot just consumes any handed-off duplicate.
 */
async function claimHandoff(payload: PartialPayload): Promise<boolean> {
  const rows = (await db.execute(sql`UPDATE lesson_result_partial_handoff SET status = 'sent', payload = NULL, updated_at = now()
    WHERE lesson_id = ${payload.lessonId} AND round_id = ${payload.roundId} AND status = 'pending' RETURNING id`)).rows as Array<{ id: string }>;
  return payload.handoffId ? rows.some(row => row.id === payload.handoffId) : true;
}
/** EMAIL-FELBESZAKADT-DEPLOY: durable trace of a learner's first final in the lesson; voids their not-newer handed-off snapshots. Never throws. */
function recordLearnerFinal(lessonId: string, ownerKey: string, roundId: string, startedAt: number | null): void {
  void track((async () => {
    await db.execute(sql`INSERT INTO lesson_result_learner_finals (owner_key, lesson_id, round_id, started_at, created_at)
      VALUES (${ownerKey}, ${lessonId}, ${roundId}, ${startedAt}, ${new Date()}) ON CONFLICT DO NOTHING`);
    await db.execute(sql`UPDATE lesson_result_partial_handoff SET status = 'dropped', payload = NULL, updated_at = now()
      WHERE owner_key = ${ownerKey} AND lesson_id = ${lessonId} AND status = 'pending'
      AND NOT (${startedAt}::bigint IS NOT NULL AND started_at IS NOT NULL AND started_at > ${startedAt}::bigint)`);
  })()).catch(error => logger.warn(`[LESSON-RESULT] a végleges kör tartós nyoma nem íródott: ${errorClass(error)}`));
}
type Handoff = { payload: PartialPayload; dueAt: number; version: number; send: (version: number) => Promise<void> };
/**
 * EMAIL-FELBESZAKADT-DEPLOY (decision 1): hand off waiting snapshots to the database with their ORIGINAL due time. A failed write falls
 * back to the immediate send (the real abandonment must not be lost). Never throws.
 */
async function handOffPartials(items: Handoff[]): Promise<void> {
  for (const item of items) {
    const p = item.payload;
    try {
      handoffFault?.();
      await db.execute(sql`INSERT INTO lesson_result_partial_handoff (lesson_id, round_id, owner_key, answered, started_at, received_at, due_at, payload)
        VALUES (${p.lessonId}, ${p.roundId}, ${p.ownerKey}, ${p.answered}, ${p.startedAt}, ${new Date(p.receivedAt)}, ${new Date(item.dueAt)},
          ${JSON.stringify({ aliases: p.aliases, userId: p.userId, pairedName: p.pairedName, learnerFirst: p.learnerFirst, learnerId: p.learnerId, guest: p.guest, graded: p.graded })}::jsonb)
        ON CONFLICT (lesson_id, round_id) WHERE status = 'pending' DO UPDATE SET owner_key = excluded.owner_key, answered = excluded.answered,
          started_at = excluded.started_at, received_at = excluded.received_at, due_at = excluded.due_at, payload = excluded.payload, updated_at = now()
        WHERE excluded.answered >= lesson_result_partial_handoff.answered`);
    } catch (error) {
      logger.error(`[LESSON-RESULT] a félbehagyott kvíz átadása nem sikerült — azonnali küldés: ${errorClass(error)}`);
      await track(item.send(item.version)).catch(e => logger.error(`[LESSON-RESULT] a félbehagyott kvíz küldése nem sikerült: ${errorClass(e)}`));
    }
  }
}
let handoffFault: (() => void) | null = null;
/** Teszthez: az átadás írásának hibája. */
export function setHandoffFault(fault: (() => void) | null): void { handoffFault = fault; }
const HANDOFF_STALE_MS = 7 * 24 * 60 * 60 * 1000;
type HandoffRow = { id: string; lesson_id: string; round_id: string; owner_key: string; answered: number; started_at: string | number | null;
  received_at: Date | string; due_at: Date | string; payload: { aliases?: string[]; userId?: string | null; pairedName?: string | null; learnerFirst?: string | null; learnerId?: string | null; guest?: boolean; graded: GradedQuiz } };
/**
 * EMAIL-FELBESZAKADT-DEPLOY (decision 2): adopt the handed-off snapshots not held in this instance's memory and schedule them with the
 * REMAINING delay; housekeeping of old rows (decision 5). Returns the number adopted. Only with RESULT_PARTIAL_EMAIL=on, not during shutdown.
 */
export async function adoptHandedOffPartials(now = Date.now()): Promise<number> {
  if (!resultPartialEmailEnabled() || shuttingDown) return 0;
  await db.execute(sql`UPDATE lesson_result_partial_handoff SET status = 'dropped', payload = NULL, updated_at = now() WHERE status = 'pending' AND due_at < ${new Date(now - HANDOFF_STALE_MS)}`);
  await db.execute(sql`DELETE FROM lesson_result_partial_handoff WHERE status <> 'pending' AND updated_at < ${new Date(now - HANDOFF_STALE_MS)}`);
  await db.execute(sql`DELETE FROM lesson_result_learner_finals WHERE created_at < ${new Date(now - FINALIZED_TTL_MS)}`);
  const rows = (await db.execute(sql`SELECT id, lesson_id, round_id, owner_key, answered, started_at, received_at, due_at, payload
    FROM lesson_result_partial_handoff WHERE status = 'pending' ORDER BY due_at LIMIT 500`)).rows as HandoffRow[];
  let adopted = 0;
  for (const row of rows) {
    const key = `${row.lesson_id}|${row.round_id}`;
    // Held in memory (local snapshot or already adopted): that copy sends and its claim consumes the row — unless the handed-off one
    // has MORE answers (review #811 T1, R7): then it replaces the waiting copy (schedulePartial keeps the larger one).
    const waiting = pendingPartials.get(key);
    if (bestPartials.has(key) && !waiting) continue;
    // Review #811 V2: the same (already adopted) row upserted with MORE answers is re-adopted with the richer payload.
    if (waiting && row.answered <= waiting.answered) continue;
    if (isSuperseded(key)) { dropHandoffLater(key); continue; }
    const payload: PartialPayload = { lessonId: row.lesson_id, roundId: row.round_id, aliases: row.payload.aliases ?? [], userId: row.payload.userId ?? null,
      pairedName: row.payload.pairedName ?? null, learnerFirst: row.payload.learnerFirst ?? null, learnerId: row.payload.learnerId ?? null, guest: row.payload.guest ?? true, graded: row.payload.graded,
      ownerKey: row.owner_key, answered: row.answered, startedAt: row.started_at === null ? null : Number(row.started_at),
      receivedAt: new Date(row.received_at).getTime(), handoffId: row.id };
    if (schedulePartial(key, payload, Math.max(0, new Date(row.due_at).getTime() - now))) adopted += 1;
    else dropHandoffLater(key);
  }
  if (adopted) logger.info(`[LESSON-RESULT] ${adopted} átadott félbehagyott kör átvéve (hátralévő késleltetéssel).`);
  return adopted;
}
/** EMAIL-FELBESZAKADT-DEPLOY: adoption at startup and every minute (unref). Returns the stopper. */
export function startPartialHandoffPoller(intervalMs = 60_000): () => void {
  const run = () => { void adoptHandedOffPartials().catch(error => logger.warn(`[LESSON-RESULT] az átadott félbehagyott körök átvétele nem sikerült: ${errorClass(error)}`)); };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
/**
 * A „félbehagyva” levél egy küldési kísérlete a kör kizárása ALATT: (R1 / R18) ha a kör közben véglegesült, (R21) ha újabb pillanatkép
 * ütemeződött, nem küld. A bukott kísérlet egyetlen újrapróbája ugyanezen a kapun megy át (E17: véglegesített körre az újrapróbából sem).
 */
async function attemptPartial(lessonId: string, roundId: string, version: number, input: Parameters<typeof sendLessonResult>[0], retryLeft: number, aliases: readonly string[] = [],
  payload?: PartialPayload, claimed = false): Promise<void> {
  const key = `${lessonId}|${roundId}`;
  // PR #577 review: a kapu (állapot-lekérdezés) átmeneti hibája is sikertelen kísérlet — az egyetlen újrapróba ugyanezen a kapun
  // (változat + véglegesítés) megy át újra, így a 202-vel nyugtázott pillanatkép nem vész el egy pillanatnyi DB-hiba miatt.
  const outcome = await withRoundLock(key, async () => {
    if (partialVersions.get(key) !== version) return null;
    // Review #613: a kör bármelyik azonosítójával (r2 / régi) történt véglegesítés elnyomja a „félbehagyva” levelet.
    // Review #811 V1: the handed-off row of a finalized round is void too (else it would be re-adopted and sent after the TTL).
    for (const id of [roundId, ...aliases]) if (await roundFinalized(lessonId, id)) { forgetPartial(key); if (payload) dropHandoffLater(key); return null; }
    // Review #700: a véglegesítés-lekérdezés (await) alatt a kört elvethette egy másik kör véglegese / újabb pillanatképe — újra a kapu.
    if (partialVersions.get(key) !== version) return null;
    if (payload) {
      // EMAIL-FELBESZAKADT-DEPLOY: the learner finished meanwhile on ANY instance (durable trace) → no abandoned mail. Review #811 T0:
      // checked on every attempt (the retry too) — only the atomic claim is done once.
      if (await learnerFinalizedSince(payload)) { forgetPartial(key); dropHandoffLater(key); return null; }
      if (partialVersions.get(key) !== version) return null;
      // Atomic claim: an adopted snapshot sends only with its own row back (another adopter / a newer local copy already took it).
      if (!claimed) {
        if (!(await claimHandoff(payload))) { forgetPartial(key); return null; }
        claimed = true;
      }
    }
    const report = { failed: 0 };
    await sendLessonResult(input, false, report);
    if (report.failed === 0) forgetPartial(key);
    return report;
  }).catch((error) => { logger.warn(`[LESSON-RESULT] a félbehagyott kvíz kísérletének kapuja átmenetileg hibázott: ${errorClass(error)}`); return { failed: 1 }; });
  if (outcome && outcome.failed !== 0 && retryLeft > 0) {
    defer(() => { void track(attemptPartial(lessonId, roundId, version, input, retryLeft - 1, aliases, payload, claimed)).catch(error => logger.error(`[LESSON-RESULT] a félbehagyott kvíz újrapróbája nem sikerült: ${errorClass(error)}`)); });
  }
}

/**
 * B6 (R14, R41): leállítási ürítés a pool lezárása ELŐTT. A várakozó pillanatképek a késleltetés kivárása nélkül, a halasztott
 * újrapróbák az időzítő törlésével azonnal indulnak — ugyanazon a kapun (kör-zár, véglegesítés, változat) —, majd a küldés alatt álló
 * kísérletek végét a határidőig várja. Visszaadja a határidő után is függő kísérletek számát (azok elvesznek, naplózva). Sosem dob.
 */
export async function flushLessonResults(budgetMs: number): Promise<{ left: number }> {
  shuttingDown = true;
  const deadline = Date.now() + Math.max(0, budgetMs);
  // EMAIL-FELBESZAKADT-DEPLOY (decision A, 2026-12-02; supersedes B6 R14): the not-yet-due snapshots are handed off to the database
  // with their original due time — another instance sends them, unless the learner finishes meanwhile.
  const handoffs: Handoff[] = [];
  for (const [key, entry] of [...pendingPartials.entries()]) {
    clearTimeout(entry.timer);
    pendingPartials.delete(key);
    handoffs.push({ payload: entry.payload, dueAt: entry.dueAt, version: entry.version, send: entry.send });
  }
  if (handoffs.length) void track(handOffPartials(handoffs));
  for (const [timer, run] of [...deferred.entries()]) { clearTimeout(timer); deferred.delete(timer); run(); }
  while (inFlight.size > 0) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([Promise.allSettled([...inFlight]), new Promise<void>(resolve => { timer = setTimeout(resolve, remaining); timer.unref?.(); })]);
    clearTimeout(timer);
  }
  const left = inFlight.size;
  if (left) logger.warn(`[LESSON-RESULT] leállítás: ${left} eredménylevél-kísérlet a határidő után is függ — elvész.`);
  return { left };
}
/** Teszthez: a leállítási állapot visszaállítása (a nyilvántartás ürítése nélkül). */
export function resetResultShutdownForTests(): void { shuttingDown = false; }

async function learnerName(userId: string | undefined): Promise<string> {
  if (!userId) return GUEST_LEARNER;
  const [u] = await db.select({ first: users.firstName, last: users.lastName }).from(users).where(eq(users.id, userId));
  const name = `${u?.last ?? ""} ${u?.first ?? ""}`.trim();
  return name || "Bejelentkezett tanuló";
}

// Eredmény-e-mail B2 (#510 R9): a két eredménykeret (végleges / pillanatkép, 60 + 60 / 15 perc / IP) a `lesson-result-limits.ts`-ben.
/** POST /api/lessons/:lessonId/results — a feladatok / a helyi kvíz befejezésekor (vendég is). Mindig 202, ha a kérés érvényes. */
export const lessonResultsRouter = Router();

const awaitingStatusSchema = z.object({ fingerprint: z.string().max(80).optional(), learner: z.string().max(120).optional() }).strict();

/**
 * U4d (review #591): POST /api/lessons/:lessonId/results/status — az összevont levél várakozó része a SZERVER állapotából, a beküldéssel
 * azonos tulajdonoskulccsal (fiók / párosított tanuló / ujjlenyomatos vendég). Kapcsoló KI, kétértelmű vendég vagy 7 napnál régebbi
 * nyitott rész → `null`. A kliens ezt kérdezi betöltéskor, fókuszkor és minden beküldés után (nincs helyi, kilét nélküli tár).
 */
lessonResultsRouter.post("/:lessonId/results/status", statusLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = awaitingStatusSchema.safeParse(req.body ?? {});
    if (!parsed.success || !/^[A-Za-z0-9_-]{1,64}$/.test(req.params.lessonId)) return res.status(400).json({ message: "Érvénytelen kérés." });
    if (!resultCombinedEmailEnabled()) return res.json({ awaiting: null });
    const userId = (req.user as { id?: string } | undefined)?.id;
    let paired: Awaited<ReturnType<typeof resolveLearner>> = null;
    if (!userId && parsed.data.learner) { try { paired = await resolveLearner(parsed.data.learner); } catch { paired = null; } }
    const owner = userId ?? (paired ? `learner:${paired.id}` : parsed.data.fingerprint ? `guest:${parsed.data.fingerprint}` : null);
    if (!owner) return res.json({ awaiting: null });
    const rows = (await db.execute(sql`SELECT kind FROM lesson_result_pending WHERE lesson_id = ${req.params.lessonId} AND owner_key = ${owner}
      AND sent_at IS NULL AND created_at > now() - make_interval(days => ${PAIR_WINDOW_DAYS})`)).rows as Array<{ kind: "tasks" | "quiz" }>;
    const held = rows.length === 1 ? rows[0].kind : null;
    return res.json({ awaiting: held === "tasks" ? "quiz" : held === "quiz" ? "tasks" : null });
  } catch (error) { next(error); }
});
lessonResultsRouter.post("/:lessonId/results", resultLimiter, partialLimiter, async (req: Request, res: Response, next: NextFunction) => {
  // Review #280: az Express 4 nem továbbítja az async hibát — a handler maga adja át (next).
  try {
  const parsed = resultRequestSchema.safeParse(req.body);
  if (!parsed.success || !/^[A-Za-z0-9_-]{1,64}$/.test(req.params.lessonId)) return res.status(400).json({ message: "Érvénytelen beküldés." });
  const [row] = await db.select({ json: lessons.json, publishedAt: lessons.publishedAt }).from(lessons).where(eq(lessons.id, req.params.lessonId));
  const lesson = row?.publishedAt ? lessonSchema.safeParse(row.json) : null;
  const experience = lesson?.success ? lesson.data.experience : undefined;
  if (!experience) return res.status(404).json({ message: "Ez a lecke nem érhető el." });
  const body = parsed.data;
  // EMAIL-FELBESZAKADT 2. PR (docs/specs/2026-11-29-eredmeny-email-gepi-kliens.md): gépi kliens (HeadlessChrome / robot UA, vagy a
  // QA-futás `X-Websuli-QA` jelölője) beküldése semmilyen mellékhatást nem indít — se pontozás-rögzítést, se párosítást, se levelet.
  if (isAutomatedClient(req.get("user-agent")) || !!req.get("x-websuli-qa")?.trim()) {
    return res.status(202).json({ queued: false, ...(body.kind === "quiz" && body.partial ? { partial: true } : {}), automated: true });
  }
  // B5a-0: a pillanatkép (`partial: true`) SOHA nem végleges beküldés — a „félbehagyva” út (B5a-1, kapcsoló mögött) nélkül csak nyugtázzuk:
  // nem pontozódik, nem foglal kör-kulcsot, levél nem megy (a kliens 2xx után nem küldi újra; a végleges beküldés ettől függetlenül megy).
  const partialOn = body.kind === "quiz" && body.partial === true && resultPartialEmailEnabled();
  if (body.kind === "quiz" && body.partial && !partialOn) return res.status(202).json({ queued: false, partial: true });
  const userId = (req.user as { id?: string } | undefined)?.id;
  let graded: GradedTasks | GradedQuiz;
  if (body.kind === "tasks") {
    if (!Object.values(body.answers).some(a => a.trim())) return res.status(202).json({ queued: false });
    // A döntőbíró gyorsítótára (ha a tanuló felülete már kérte): az ítélet csak emelhet, mint a képernyőn.
    const keys = Object.entries(body.answers).flatMap(([tid, a]) => { const t = experience.tasks.find(x => x.id === tid); return t && a.trim() ? [[tid, arbiterCacheKey(t, a.trim())] as const] : []; });
    const cached = keys.length ? await db.select({ key: arbiterVerdicts.cacheKey, state: arbiterVerdicts.state, score: arbiterVerdicts.score }).from(arbiterVerdicts).where(inArray(arbiterVerdicts.cacheKey, keys.map(k => k[1]))) : [];
    const byKey = new Map(cached.map(c => [c.key, c]));
    graded = gradeTasks(experience.tasks, body.answers, (task, answer) => {
      const hit = byKey.get(arbiterCacheKey(task, answer));
      return hit ? { state: hit.state as "ok" | "partial" | "fail", score: hit.score } : null;
    });
  } else {
    if (partialOn) {
      // B5a-1 (R5): a 7 napnál régebbi utolsó tevékenységű pillanatkép nem fogadható el; az „összes” a szerveroldali körméret.
      // PR #577 review: csak az ISMERT utolsó válasz kora számít (shared/quiz-round.ts) — a kör kezdete nem; hiányában nem elavult.
      if (roundTooOld(body.lastAnsweredAt ?? 0, Date.now())) return res.status(202).json({ queued: false, partial: true, stale: true });
      const partialGraded = gradePartialQuiz(experience.quiz, body.picks, experienceRoundSizes(experience).quizRound);
      if (!partialGraded) return res.status(202).json({ queued: false, partial: true });
      graded = partialGraded;
    } else {
      if (!Object.keys(body.picks).length) return res.status(202).json({ queued: false });
      graded = gradeQuiz(experience.quiz, body.picks);
    }
  }
  // Bontás B1a: a kör kezdete a levél dátumsorához (a hihetőséget a levélépítő ellenőrzi; régi kliensnél hiányzik).
  if (body.startedAt !== undefined) graded = { ...graded, meta: { ...graded.meta, startedAt: body.startedAt } };
  if (partialOn && body.kind === "quiz" && body.lastAnsweredAt !== undefined) graded = { ...graded, meta: { ...graded.meta, lastAnsweredAt: body.lastAnsweredAt } };
  // Tanulói profil (S2): a párosított eszköz tanulója (ellenőrzött token). Átfogó review: bejelentkezve is a tanuló naplójába kerül
  // (mint a régi anyagnál); a levél neve bejelentkezve a fiók neve marad.
  // U4b: kétrészes leckénél (kapcsoló BE) a végleges rész párosítódik; a B4 tulajdonos-ellenőrzés ilyenkor a B5a kapcsolójától
  // függetlenül fut (review #583). A „félbehagyva” pillanatkép (partialOn) ettől független marad.
  const combinedOn = !partialOn && resultCombinedEmailEnabled() && isTwoPartExperience(experience);
  const once = resultPartialEmailEnabled() || combinedOn;
  let paired: Awaited<ReturnType<typeof resolveLearner>> = null;
  if (body.learner) {
    try { pairingFault?.(); paired = await resolveLearner(body.learner); }
    catch (error) {
      // B4a (#510 R47 szerver): az átmeneti feloldási hiba nem azonos az érvénytelen tokennel — BE állásban nem rögzül vendégként (se
      // jelzősor, se levél), hanem újrapróbálható 503-at kap; KI állásban a főági vendég-út.
      if (once) { logger.error(`[LESSON-RESULT] a párosítás feloldása átmenetileg nem sikerült: ${errorClass(error)}`); return res.status(503).json({ message: "Átmeneti hiba — próbáld újra." }); }
      paired = null;
    }
  }
  const who = userId ?? (paired ? `learner:${paired.id}` : `guest:${body.fingerprint ?? (clientIpKey(req) || "?")}`);
  const roundKey = roundKeyOf(who, body.kind, body.roundId);
  const lockKey = `${req.params.lessonId}|${body.roundId}`;
  if (partialOn) {
    // B5a-1: a pillanatkép — (P4 / R18) véglegesített körre nem ütemeződik; (R6) kiment „félbehagyva” levél után sem; különben (R7) ütemez.
    const partialAliases = body.legacyRoundId && body.legacyRoundId !== body.roundId ? [body.legacyRoundId] : [];
    for (const id of [body.roundId, ...partialAliases]) if (await roundFinalized(req.params.lessonId, id)) return res.status(202).json({ queued: false, partial: true, finalized: true });
    if (await partialAlreadySent(req.params.lessonId, body.roundId)) return res.status(202).json({ queued: false, partial: true, alreadySent: true });
    const partialGraded = graded as GradedQuiz;
    const lessonId = req.params.lessonId;
    const roundId = body.roundId;
    // PR #577 review: a név a küldési callbackben, hibakezelés alatt kérdeződik le (nincs kezeletlen elutasítás törölt várakozónál);
    // a tanulónkénti korlát leckénként számol (`lecke|tanuló`, #510 forrásspec 240–242).
    const pairedName = paired && !userId ? paired.name : null;
    const scheduled = schedulePartial(lockKey, { lessonId, roundId, aliases: partialAliases, userId: userId ?? null, pairedName,
      learnerFirst: paired && !userId ? paired.firstName ?? null : null, learnerId: paired?.id ?? null, guest: !userId && !paired, graded: partialGraded,
      ownerKey: partialOwnerKeyOf(lessonId, who), answered: partialGraded.meta?.partial?.answered ?? 0, startedAt: body.startedAt ?? null, receivedAt: Date.now() });
    // EMAIL-FELBESZAKADT: a tanuló újabb körének várakozó pillanatképe mellett a régebbi kör nem ütemeződik.
    if (!scheduled) return res.status(202).json({ queued: false, partial: true, superseded: true });
    return res.status(202).json({ queued: true, partial: true });
  }
  let duplicate = false;
  // Review #700: a kör ELSŐ véglegesítése (a saját véglegese hálózati hiba utáni ismétlése nem vet el más kört).
  let firstFinal = true;
  if (once) {
    // B4a (#510 R27, R42, R49 c): körönként egy végleges levél, kiléttől függetlenül. Létező jelzőnél csak a saját kézbesítési sor vagy a
    // saját (R42) tulajdonos-sor birtokosa folytathatja; más kilét duplikátum. A jelzősor írásának és a tulajdonos-lekérdezésnek az
    // átmeneti hibája 503 a 202 előtt (bizonyíthatatlan állapotban nem megy végleges levél).
    // PR #571 review: pontozott sor nélküli beküldés (csak ismeretlen azonosítók) nem foglalhatja le a kört.
    if (!graded.rows.length) return res.status(202).json({ queued: false });
    // Vállalt átmeneti korlát (PR #571 review): a garancia a BE állásban először véglegesített körökre szól. A KI alatt már elküldött körnek
    // nincs jelzője (a régi kézbesítési kulcs kilétfüggő, körszinten nem kereshető): ha ugyanazt a kört a bekapcsolás után más kilét küldi be,
    // az ő beküldése rögzíti a jelzőt (legfeljebb egy további levélpár), minden további kilét duplikátum; az eredeti kilét a saját során
    // csak a hiányzó címzettjeit pótolja. A bekapcsolás előtti körök a kliens „elküldve” jelzője miatt jellemzően nem jönnek újra.
    let first: boolean;
    try { first = await claimFinalRound(req.params.lessonId, body.kind, body.roundId, graded.summary.percent, who, body.legacyRoundId); }
    catch (error) { logger.error(`[LESSON-RESULT] a véglegesítés nyoma nem íródott: ${errorClass(error)}`); return res.status(503).json({ message: "Átmeneti hiba — próbáld újra." }); }
    firstFinal = first;
    if (!first) {
      let own: string[];
      try {
        ownerCheckFault?.();
        own = (await db.select({ roundKey: lessonResultEmails.roundKey }).from(lessonResultEmails)
          .where(and(eq(lessonResultEmails.lessonId, req.params.lessonId), eq(lessonResultEmails.kind, body.kind),
            inArray(lessonResultEmails.roundKey, [roundKey, finalOwnerKeyOf(who, body.kind, body.roundId)])))).map(row => row.roundKey);
      } catch (error) {
        logger.error(`[LESSON-RESULT] a végleges kör tulajdonosának ellenőrzése nem sikerült: ${errorClass(error)}`);
        return res.status(503).json({ message: "Átmeneti hiba — próbáld újra." });
      }
      duplicate = own.length === 0;
    }
    if (!duplicate) finalClaimFault?.();
  }
  // Spec 2026-10-20-s4 (S4b + S4c): feladatszintű, névtelen eredmény (a levéltől független), utána a szigorítás automatikus lazítása. Nem
  // várjuk meg; a hiba csak napló.
  if (graded.kind === "tasks") {
    const tasksGraded = graded;
    const tightened = experience.tasks.filter(t => (t.tightened?.length || t.tightenedPhrases?.length || t.tightenedOrder) && tasksGraded.rows.some(r => r.taskId === t.id)).map(t => t.id);
    // Review #340 (P1): a közreműködő a szerver által ismert identitás (a kliens ujjlenyomata nem — azt szabadon választhatja).
    const contributor = contributorKey(userId ? `user:${userId}` : paired ? `learner:${paired.id}` : `ip:${clientIpKey(req) || "?"}`);
    void recordTaskResults(req.params.lessonId, roundKey, contributor, tasksGraded.rows)
      .then(() => maybeRelaxTightening(req.params.lessonId, tightened))
      .catch(error => logger.error("[S4] feladatszintű eredmény / lazítás hiba:", error));
  }
  // PR #571 review: a duplikátum csak a második levelet tiltja — a levéltől független feladatmérés (fent, saját idempotenciával és
  // közreműködőnkénti számlálással) ettől még fut.
  if (duplicate) return res.status(202).json({ queued: false, duplicate: true });
  // B5a-1 (R1, R15): a kvíz véglegesítése SZINKRON jelölődik (innentől „félbehagyva” kísérlet nem küld), a várakozó pillanatkép törlődik;
  // hogy a részleges levél korábban kiment-e (felülíró mondat), az a kör kizárása alatt dől el, a háttérben.
  const finalizing = once && graded.kind === "quiz";
  if (finalizing) {
    markFinalized(lockKey); cancelPartial(lockKey); partialVersions.delete(lockKey); forgetPartial(lockKey);
    // EMAIL-FELBESZAKADT (1. pont): a tanuló ugyanabban a leckében befejezett egy kört — a lecserélt köreinek „félbehagyva” levele elmarad.
    if (firstFinal) {
      supersedeLearnerPartials(partialOwnerKeyOf(req.params.lessonId, who), body.startedAt ?? null);
      // EMAIL-FELBESZAKADT-DEPLOY: the same suppression across instances (durable trace + the learner's handed-off rows void).
      if (resultPartialEmailEnabled()) recordLearnerFinal(req.params.lessonId, partialOwnerKeyOf(req.params.lessonId, who), body.roundId, body.startedAt ?? null);
    }
    // Review #613: a régi azonosító is véglegesített (a régi azonosítóval várakozó pillanatkép sem megy ki).
    if (body.legacyRoundId && body.legacyRoundId !== body.roundId) {
      const legacyLock = `${req.params.lessonId}|${body.legacyRoundId}`;
      markFinalized(legacyLock); cancelPartial(legacyLock); partialVersions.delete(legacyLock); forgetPartial(legacyLock);
    }
  }
  const lessonIdF = req.params.lessonId;
  // Review #586: vendégnél csak egyértelmű (ujjlenyomatos) kilét párosít — a közös tartalék-kilét (IP / „?”) nem keverheti össze
  // különböző vendégek eredményét; ilyenkor a régi egyrészes út megy.
  if (combinedOn && (userId || paired || body.fingerprint)) {
    const learner: PendingLearner = { learner: paired && !userId ? paired.name : await learnerName(userId),
      ...(paired ? { learnerId: paired.id, ...(!userId ? { learnerFirst: paired.firstName } : {}) } : {}), guest: !userId && !paired };
    let part: GradedTasks | GradedQuiz = graded;
    if (graded.kind === "quiz" && resultPartialEmailEnabled()) {
      // Review #586: mindkét kapcsoló BE — a korábban kiment „félbehagyva” levél felülírásának jelzése az összevont levélben is.
      let superseded: boolean | null = null;
      try { superseded = await partialAlreadySent(lessonIdF, body.roundId); } catch (error) { logger.warn(`[LESSON-RESULT] a felülírás-ellenőrzés hibázott: ${errorClass(error)}`); }
      const supersedes: boolean | "unknown" = superseded === null ? "unknown" : superseded;
      if (supersedes) part = { ...graded, meta: { ...graded.meta, supersedesPartial: supersedes } };
    }
    const outcome = await pairOrPark({ lessonId: lessonIdF, ownerKey: who, kind: part.kind, roundId: body.roundId, graded: part, learner });
    if (outcome.type === "alreadySent") {
      // Review #586: a kézbesítetlen pár (leállás, szolgáltatói hiba, nincs címzett) a kör ismételt beküldésére újra kézbesül.
      if (outcome.redeliver) void track(deliverCombined(lessonIdF, outcome.redeliver, false)).catch(error => logger.error("[LESSON-RESULT] összevont újrakézbesítés hiba:", error));
      return res.status(202).json({ queued: false, alreadySent: true });
    }
    if (outcome.type === "parked") return res.status(202).json({ queued: false, awaiting: outcome.awaiting });
    void track(deliverCombined(lessonIdF, outcome, true)).catch(error => logger.error("[LESSON-RESULT] összevont háttérküldés hiba:", error));
    return res.status(202).json({ queued: true, combined: true });
  }
  if (!combinedOn && isTwoPartExperience(experience)) {
    // Review #586 (kapcsoló-időszakok): KI állásban a korábban (BE alatt) félretett részek a régi úton, egyrészes levélként mennek.
    // Review #586/#589: a kézbesítés nyoma csak sikeres küldés után, a kézbesítési zár alatt — a kézbesítetlen sort a söprő (U4c) pótolja.
    void track(takeParkedForLegacy(lessonIdF, who).then(parts => Promise.all(parts.map(p => deliverStoredPart(lessonIdF, p)))))
      .catch(error => logger.error("[LESSON-RESULT] félretett részek kiürítése hiba:", error));
  }
  // Nem várjuk meg: a tanuló felülete nem függ a levéltől.
  // Review #607: a 202 UTÁNI teljes háttérlánc (névlekérdezés, körzár, felülírás-ellenőrzés, küldés) nyilvántartott — a leállítási
  // ürítés a küldés megkezdése előtt is megvárja (különben a pool lezárása elveszítené a már nyugtázott levelet).
  void track((paired && !userId ? Promise.resolve(paired.name) : learnerName(userId)).then(learner => {
    const deliver = (g: GradedTasks | GradedQuiz) => sendLessonResult({ lessonId: lessonIdF, roundKey, learner,
      ...(paired ? { learnerId: paired.id, ...(!userId ? { learnerFirst: paired.firstName } : {}) } : {}), guest: !userId && !paired, graded: g });
    if (!finalizing) return deliver(graded);
    return withRoundLock(lockKey, async () => {
      // PR #577 review (R1 a / E10): ismeretlen állapotban NEM küldünk felülíró mondat nélkül — korlátos újrapróba a kizárás alatt;
      // ha az állapot végig bizonyíthatatlan, a végleges levél nem megy ki (naplózott hiba), mint a B4a 503-as elve.
      let superseded: boolean | null = null;
      for (let attempt = 0; attempt < SUPERSEDE_CHECK_ATTEMPTS && superseded === null; attempt++) {
        try { superseded = await partialAlreadySent(lessonIdF, body.roundId); }
        catch (error) {
          logger.warn(`[LESSON-RESULT] a felülírás-ellenőrzés átmenetileg hibázott (${attempt + 1}. próba): ${errorClass(error)}`);
          await retryPause();
        }
      }
      // Helyi ellenőr 35501fd3: a végleges levél nem veszhet el (a 202 már kiment) — bizonyíthatatlan állapotban a FELTÉTELES felülíró
      // mondattal megy ki („ha … érkezett, ez lép a helyébe”), így sem a levél nem vész el, sem félrevezető állítás nem kerül bele.
      if (superseded === null) logger.error("[LESSON-RESULT] a felülírási állapot bizonyíthatatlan — a végleges levél feltételes mondattal megy ki.");
      forgetPartial(lockKey);
      const supersedes: boolean | "unknown" = superseded === null ? "unknown" : superseded;
      return deliver(supersedes ? { ...graded, meta: { ...graded.meta, supersedesPartial: supersedes } } : graded);
    });
  })).catch(error => logger.error("[LESSON-RESULT] háttérküldés hiba:", error));
  return res.status(202).json({ queued: true });
  } catch (error) { next(error); }
});

/**
 * A bejelentkezett tanuló szerveres kvízének első lezárása (finishPractice) — a szerver maga küld, kliens-beküldés nélkül.
 * A kör saját kérdés-pillanatképéből pontoz (nem a lecke esetleg azóta változott bankjából).
 */
export async function sendPracticeResult(input: { userId: string; attemptId: string; lessonId: string; questions: AttemptQuestion[]; answers: Record<string, AttemptAnswer> }): Promise<{ awaiting: "tasks" | "quiz" | null }> {
  const quiz = input.questions.map(q => ({ id: q.id, question: q.prompt, options: q.options, correctIndex: q.correctIndex }));
  // Review #280: a kör minden kérdése számít; a megválaszolatlan -1 (nulla pont, a hibásak között).
  const picks = Object.fromEntries(input.questions.map(q => [q.id, input.answers[q.id]?.pickedIndex ?? -1]));
  const graded = gradeQuiz(quiz, picks);
  const learner = await learnerName(input.userId);
  if (resultCombinedEmailEnabled()) {
    // U4b (E9): a fiókos gyakorlókör ugyanazon a párosítón megy át, a POST-tal azonos tulajdonoskulccsal (a fiók azonosítója).
    const [row] = await db.select({ json: lessons.json }).from(lessons).where(eq(lessons.id, input.lessonId));
    const lesson = row ? lessonSchema.safeParse(row.json) : null;
    if (lesson?.success && isTwoPartExperience(lesson.data.experience)) {
      // Review #586: az átmeneti DB-hiba nem veszítheti el a kész gyakorlókört — korlátos újrapróba (a hívó csak naplóz).
      const outcome = await pairWithRetry({ lessonId: input.lessonId, ownerKey: input.userId, kind: "quiz", roundId: input.attemptId, graded, learner: { learner, guest: false } });
      if (outcome.type === "parked") return { awaiting: outcome.awaiting };
      // U4d: a párosítás eredménye azonnal megy vissza (a gyakorlókör válasza erre vár), a levél a háttérben — a tartós pótlás a söprőé.
      if (outcome.type === "paired") void track(deliverCombined(input.lessonId, outcome, true)).catch(error => logger.error("[LESSON-RESULT] összevont háttérküldés hiba:", error));
      if (outcome.type === "alreadySent" && outcome.redeliver) void track(deliverCombined(input.lessonId, outcome.redeliver, false)).catch(error => logger.error("[LESSON-RESULT] összevont újrakézbesítés hiba:", error));
      return { awaiting: null };
    }
  }
  await sendLessonResult({ lessonId: input.lessonId, roundKey: roundKeyOf("practice", input.attemptId), learner, graded });
  return { awaiting: null };
}

const PRACTICE_PAIR_ATTEMPTS = 3;

/** Korlátos újrapróba átmeneti DB-hibára (a gyakorlókör útja); az utolsó próba hibáját továbbdobja — sosem ad vissza üres eredményt. */
async function pairWithRetry(input: Parameters<typeof pairOrPark>[0]): Promise<Awaited<ReturnType<typeof pairOrPark>>> {
  for (let attempt = 1; ; attempt++) {
    try { return await pairOrPark(input); }
    catch (error) {
      logger.warn(`[LESSON-RESULT] gyakorlókör-párosítás átmeneti hiba (${attempt}. próba): ${errorClass(error)}`);
      if (attempt >= PRACTICE_PAIR_ATTEMPTS) throw error;
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }
}

/**
 * U4b: a párosított két rész EGY levélben — a pár kulcsával (a tulajdonost is tartalmazza; idempotencia: ugyanaz a pár ugyanazt a
 * kulcsot adja, a kézbesítési napló és a szolgáltatói kulcs nem duplikál). A `delivered_at` csak a teljes kézbesítés után íródik
 * (review #586); kézbesítetlen pár a kör ismételt beküldésére és a söprővel (U4c) pótolható.
 */
export async function deliverCombined(lessonId: string, pair: PairedParts, firstTime: boolean) {
  // A levél neve: a kilétet hordozó rész (a fiókos / párosított adat elsőbbséget kap a vendéggel szemben).
  const who = pair.tasksLearner.learnerId || !pair.tasksLearner.guest ? pair.tasksLearner : pair.quizLearner;
  const recipientLearnerId = who.learnerId ?? pair.tasksLearner.learnerId ?? pair.quizLearner.learnerId;
  await withDeliveryLock(`${lessonId}|${pair.pairKey}`, async () => {
    const report = { failed: 0 };
    // Review #589: retry nélkül — a tartós pótlás a söprőé (a háttér-újrapróba a záron kívül futna, és a „duplikátum” ne jelenthessen
    // folyamatban lévő küldést).
    const result = await sendLessonResult({ lessonId, roundKey: pair.pairKey, learner: who.learner,
      ...(who.learnerFirst ? { learnerFirst: who.learnerFirst } : {}), ...(pair.tasksLearner.learnerId ? { learnerId: pair.tasksLearner.learnerId } : {}),
      ...(recipientLearnerId ? { recipientLearnerId } : {}), guest: who.guest, graded: pair.tasks, combined: { tasks: pair.tasks, quiz: pair.quiz } }, false, report);
    if (report.failed === 0 && (result.sent > 0 || result.duplicate)) await markPairDelivered(lessonId, pair.pairKey);
  });
  // Review #586: a kvízrész is a tanulói naplóba (a jelzősor a feladatrészé, az a sendLessonResult-ban naplózódik) — egyszer, a párosításkor.
  if (firstTime && pair.quizLearner.learnerId) await recordQuizActivity(lessonId, pair.quizLearner.learnerId, pair.quiz);
}

/**
 * U4c: egy tárolt `timeout` sor (kézbesítése). Ha a sor kulcsa a régi út körkulcsa (KI állású kiürítés, `takeParkedForLegacy`), a régi
 * egyrészes levél megy; különben (söprő: 7 nap pár nélkül) a jelölt részleges összevont levél. A kézbesítés nyoma csak siker után.
 */
export async function deliverStoredPart(lessonId: string, row: StoredPart): Promise<boolean> {
  if (!row.graded || !row.learner) return false;
  // Review #589: a korábbi (U4b) változat a kiürített részt pair_key nélkül zárta le — ilyenkor a régi út körkulcsa a tartalék.
  const legacyKey = roundKeyOf(row.owner_key, row.kind, row.round_id);
  const key = row.pair_key ?? legacyKey;
  const legacy = key === legacyKey;
  const graded = row.graded; const learner = row.learner;
  const done = await withDeliveryLock(`${lessonId}|${key}`, async () => {
    const report = { failed: 0 };
    const r = await sendLessonResult({ lessonId, roundKey: key, learner: learner.learner, ...(learner.learnerFirst ? { learnerFirst: learner.learnerFirst } : {}),
      ...(learner.learnerId ? { learnerId: learner.learnerId } : {}), guest: learner.guest, graded,
      ...(legacy ? {} : { combined: graded.kind === "tasks" ? { tasks: graded as GradedTasks, quiz: null } : { tasks: null, quiz: graded as GradedQuiz } }) }, false, report);
    if (report.failed !== 0 || !(r.sent > 0 || r.duplicate)) return false;
    await db.execute(sql`UPDATE lesson_result_pending SET delivered_at = now() WHERE id = ${row.id} AND delivered_at IS NULL`);
    return true;
  });
  return done === true;
}

/**
 * Review #589: egy kulcs kézbesítése egyszerre csak egy helyen fut (tranzakciós `pg_try_advisory_xact_lock`, a küldés idejére
 * tartva). Így a „duplikátum” eredmény a záron belül mindig KORÁBBI, lezárt küldést jelent (a sikertelen foglalás felszabadul),
 * folyamatban lévőt nem — a kézbesítettnek jelölés és a tartalom-törlés nem előzheti meg a valódi sikert. Foglalt zár → kihagyás
 * (`null`); a másik fél kézbesít / jelöl, vagy a söprő később pótol.
 */
async function withDeliveryLock<T>(key: string, fn: () => Promise<T>): Promise<T | null> {
  return db.transaction(async (tx) => {
    const [got] = (await tx.execute(sql`SELECT pg_try_advisory_xact_lock(hashtext(${`deliver|${key}`})) AS ok`)).rows as Array<{ ok: boolean }>;
    if (!got?.ok) return null;
    return fn();
  });
}

async function recordQuizActivity(lessonId: string, learnerId: string, quiz: GradedQuiz) {
  const [row] = await db.select({ json: lessons.json, htmlFileId: lessons.htmlFileId }).from(lessons).where(eq(lessons.id, lessonId));
  const lesson = row ? lessonSchema.safeParse(row.json) : null;
  if (!row || !lesson?.success) return;
  await recordLearnerActivity({ learnerId, materialId: row.htmlFileId, kind: "result", percent: quiz.summary.percent, summary: `${lesson.data.title} — Kvíz`,
    missedTopics: missedQuizTopics(lesson.data, quiz) });
}
