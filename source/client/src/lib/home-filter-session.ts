/**
 * Home filter kept for the current browser tab (docs/specs/2026-12-06-mobil-szuro-megorzes.md).
 * A learner who picks a grade, opens a lesson and comes back (header "Vissza" or browser back) finds the same filter —
 * sessionStorage, so a new tab still opens with the default (learner grade or "Mind").
 */
export const HOME_FILTER_SESSION_KEY = "websuli:home-filter";

export type HomeFilter = { classroom: number | null; track: string | null };

/** Strict parse of the stored value; anything unexpected means "nothing to restore". */
export function parseHomeFilter(raw: string | null | undefined): HomeFilter | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { classroom, track } = value as Record<string, unknown>;
  if (!("classroom" in value) || !("track" in value)) return null;
  const classroomOk = classroom === null || (typeof classroom === "number" && Number.isInteger(classroom) && classroom >= 0);
  const trackOk = track === null || (typeof track === "string" && track.length > 0);
  if (!classroomOk || !trackOk) return null;
  return { classroom: classroom as number | null, track: track as string | null };
}

/** The saved filter only if it still points at existing content (a removed grade or group falls back to the default). */
export function restorableHomeFilter(
  saved: HomeFilter | null,
  hasClassroom: (classroom: number) => boolean,
  hasTrack: (track: string) => boolean,
): HomeFilter | null {
  if (!saved) return null;
  if (saved.track !== null) return hasTrack(saved.track) ? saved : null;
  if (saved.classroom !== null && !hasClassroom(saved.classroom)) return null;
  return saved;
}

export function readHomeFilter(): HomeFilter | null {
  try {
    return parseHomeFilter(sessionStorage.getItem(HOME_FILTER_SESSION_KEY));
  } catch {
    return null; // storage blocked (private mode / policy): default behaviour
  }
}

export function writeHomeFilter(filter: HomeFilter): void {
  try {
    sessionStorage.setItem(HOME_FILTER_SESSION_KEY, JSON.stringify(filter));
  } catch {
    // storage blocked: the choice only lives until the next navigation
  }
}
