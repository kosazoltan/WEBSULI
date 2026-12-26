import type { RequestHandler } from "express";
import { and, eq } from "drizzle-orm";

import { db } from "../db";
import { knowledgeMaps } from "../../shared/schema";
import { MAX_CLASSROOM, MIN_CLASSROOM } from "../../shared/classrooms";
import { logger } from "../lib/logger";

/**
 * STUDIO-TERKEP-EVFOLYAM-JAVITAS (docs/specs/2026-12-07-studio-terkep-evfolyam.md): correct a knowledge map's TARGET grade.
 *
 * Remake / from-map / continue inherit `knowledge_maps.classroom`, so a wrong map grade (e.g. 2dc12886: a grade 7-8 source saved
 * as grade 4) made every rebuild wrong. Only the target grade (`classroom`) and `updated_at` change: the original source
 * (`source_files`, `source_text`), the machine's own estimate of the SOURCE grade (`classification`), the concepts and the
 * approval stay as they are — the source list is not falsified, and the old value goes to the audit log line.
 */

export type MapClassroomRow = { id: string; classroom: number; status: string };

export interface MapClassroomStore {
  load(id: string): Promise<MapClassroomRow | undefined>;
  /** Conditional write: only while the stored grade is still `from`; false when it changed meanwhile (or the map is gone). */
  update(id: string, from: number, to: number): Promise<boolean>;
}

export type MapClassroomResult = { status: number; body: Record<string, unknown> };

const RANGE_MESSAGE = `Az évfolyam ${MIN_CLASSROOM} és ${MAX_CLASSROOM} közötti egész szám legyen.`;

function isGrade(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_CLASSROOM && value <= MAX_CLASSROOM;
}

export function parseMapClassroomBody(body: unknown): { ok: true; classroom: number; expectedClassroom: number } | { ok: false; message: string } {
  const { classroom, expectedClassroom } = (body ?? {}) as { classroom?: unknown; expectedClassroom?: unknown };
  if (!isGrade(classroom) || !isGrade(expectedClassroom)) return { ok: false, message: RANGE_MESSAGE };
  return { ok: true, classroom, expectedClassroom };
}

export async function changeMapClassroom(
  store: MapClassroomStore,
  input: { mapId: string; body: unknown; actorId: string | null },
  log: (line: string) => void,
): Promise<MapClassroomResult> {
  const parsed = parseMapClassroomBody(input.body);
  if (!parsed.ok) return { status: 400, body: { message: parsed.message } };
  const map = await store.load(input.mapId);
  if (!map) return { status: 404, body: { message: "A térkép nem található." } };
  const conflict = { status: 409, body: { message: "A térkép évfolyama közben módosult — frissítsd az oldalt, és próbáld újra." } };
  if (map.classroom !== parsed.expectedClassroom) return conflict;
  if (map.classroom === parsed.classroom) {
    return { status: 200, body: { map: { id: map.id, classroom: map.classroom, previousClassroom: map.classroom, status: map.status }, unchanged: true } };
  }
  const written = await store.update(map.id, map.classroom, parsed.classroom);
  if (!written) return conflict;
  log(`[STUDIO] Térkép évfolyama módosítva: ${map.id} ${map.classroom}. → ${parsed.classroom}. osztály (admin ${input.actorId ?? "ismeretlen"}, állapot ${map.status})`);
  return { status: 200, body: { map: { id: map.id, classroom: parsed.classroom, previousClassroom: map.classroom, status: map.status } } };
}

async function readMapClassroom(id: string): Promise<MapClassroomRow | undefined> {
  const [row] = await db
    .select({ id: knowledgeMaps.id, classroom: knowledgeMaps.classroom, status: knowledgeMaps.status })
    .from(knowledgeMaps)
    .where(eq(knowledgeMaps.id, id))
    .limit(1);
  return row;
}

/** The only write: target grade + updated_at, guarded by the grade read before (no silent overwrite of a parallel change). */
async function writeMapClassroom(id: string, from: number, to: number): Promise<boolean> {
  const rows = await db
    .update(knowledgeMaps)
    .set({ classroom: to, updatedAt: new Date() })
    .where(and(eq(knowledgeMaps.id, id), eq(knowledgeMaps.classroom, from)))
    .returning({ id: knowledgeMaps.id });
  return rows.length === 1;
}

/** Named functions (not inline methods) so the S7 write-graph guard traces the write to this one value (tests/s7-workflow-guard). */
export const dbMapClassroomStore: MapClassroomStore = { load: readMapClassroom, update: writeMapClassroom };

/** PATCH /api/studio/maps/:id/classroom — mounted on the admin-only `studioRouter`. */
export function mapClassroomHandler(store: MapClassroomStore = dbMapClassroomStore, log: (line: string) => void = (line) => logger.info(line)): RequestHandler {
  return async (req, res) => {
    try {
      const actorId = (req.user as { id?: string } | undefined)?.id ?? null;
      const result = await changeMapClassroom(store, { mapId: req.params.id, body: req.body, actorId }, log);
      res.status(result.status).json(result.body);
    } catch (error) {
      logger.error("[STUDIO] Térkép évfolyamának módosítása sikertelen", error);
      res.status(500).json({ message: "Az évfolyam módosítása nem sikerült. Próbáld újra." });
    }
  };
}
