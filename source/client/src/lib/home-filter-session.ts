/**
 * Home filter kept for the current browser tab (docs/specs/2026-12-06-mobil-szuro-megorzes.md).
 * A learner who picks a grade, opens a lesson and comes back (header "Vissza" or browser back) finds the same filter —
 * sessionStorage, so a new tab still opens with the default (learner grade or "Mind").
 * Review #877: the browser COPIES sessionStorage into a tab opened with an opener (and into a duplicated tab), so the value is
 * bound to this tab's id kept in `window.name` (survives same-tab navigation and reload; a new tab starts with an empty name).
 */
export const HOME_FILTER_SESSION_KEY = "websuli:home-filter";

export type HomeFilter = { classroom: number | null; track: string | null };

/** This tab's id: `websuli-tab:<id>` written into an empty `window.name`; a named window's own name is its id (left as is). */
export function homeFilterTabId(win: { name: string } = window): string {
  const own = /^websuli-tab:([a-z0-9]+)$/.exec(win.name ?? "");
  if (own) return own[1];
  if (win.name) return win.name;
  const id = Math.random().toString(36).slice(2, 10) || "t";
  win.name = `websuli-tab:${id}`;
  return id;
}

/** Strict parse of the stored value; anything unexpected (or another tab's copy when `tab` is given) means "nothing to restore". */
export function parseHomeFilter(raw: string | null | undefined, tab?: string): HomeFilter | null {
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
  if (tab !== undefined && (value as Record<string, unknown>).tab !== tab) return null;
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

/**
 * Review #877: the current selection after the list (or the learner's group assignment) changed — `null` = still valid. A group
 * is valid while it has materials OR the learner is assigned to it (the same rule that shows its chip); a grade while it has
 * materials. An invalid group falls back to `fallbackClassroom` (the learner-grade default), an invalid grade to "Mind".
 */
export function revalidatedHomeFilter(
  current: HomeFilter,
  hasClassroom: (classroom: number) => boolean,
  trackAvailable: (track: string) => boolean,
  fallbackClassroom: number | null,
): HomeFilter | null {
  if (current.track !== null) return trackAvailable(current.track) ? null : { classroom: fallbackClassroom, track: null };
  if (current.classroom !== null && !hasClassroom(current.classroom)) return { classroom: null, track: null };
  return null;
}

export function readHomeFilter(): HomeFilter | null {
  try {
    return parseHomeFilter(sessionStorage.getItem(HOME_FILTER_SESSION_KEY), homeFilterTabId());
  } catch {
    return null; // storage blocked (private mode / policy): default behaviour
  }
}

export function writeHomeFilter(filter: HomeFilter): void {
  try {
    sessionStorage.setItem(HOME_FILTER_SESSION_KEY, JSON.stringify({ ...filter, tab: homeFilterTabId() }));
  } catch {
    // storage blocked: the choice only lives until the next navigation
  }
}
