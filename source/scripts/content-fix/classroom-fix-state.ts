import { isValidClassroom } from "../../shared/classrooms";

type Snapshot = {
  file?: { classroom: number | null };
  lessons: { id: string; mapId: string; json: unknown }[];
  maps: { id: string; classroom: number }[];
};

function grades(s: Snapshot) {
  const entries = new Map<string, unknown>();
  for (const lesson of s.lessons) {
    entries.set(`lesson:${lesson.id}:${lesson.mapId}`, (lesson.json as { classroom?: unknown } | null)?.classroom);
  }
  for (const map of s.maps) entries.set(`map:${map.id}`, map.classroom);
  return entries;
}

/** Match setMaterialClassroomTx: zero changes only the file category. */
export function classroomFixMatches(current: Snapshot, target: number, before: Snapshot = current): boolean {
  if (!isValidClassroom(target) || current.file?.classroom !== target) return false;
  const previous = grades(before);
  const actual = grades(current);
  if (actual.size !== previous.size) return false;
  if (target !== 0 && current.lessons.some((l) => !actual.has(`map:${l.mapId}`))) return false;
  for (const [key, value] of actual) {
    if (!previous.has(key) || value !== (target === 0 ? previous.get(key) : target)) return false;
  }
  return true;
}
