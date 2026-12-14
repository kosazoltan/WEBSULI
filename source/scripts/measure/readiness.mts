// From source/: node --import tsx scripts/measure/readiness.mts [--details]
import { withCurriculum } from "../../server/curriculum";
import type { ClipRow } from "../../server/lesson-clips";
import { TTS_VOICE_VERSION } from "../../shared/tts-audio-key";
import { gradeGaps, inspectLesson } from "./readiness-report";

// Keep stdout machine-readable even when dotenv loads a local .env file.
process.env.DOTENV_CONFIG_QUIET = "true";
const { withReadOnlyDb } = await import("../lib/read-only-db");

type LessonRow = { id: string; lessonId: string; title: string; classroom: number; subjectOverride: string | null; json: unknown };
const snapshot = await withReadOnlyDb(async q => {
  const files = await q<LessonRow>(`SELECT DISTINCT ON (h.id) h.id, h.title, h.classroom, h.subject_override AS "subjectOverride",
    l.id AS "lessonId", l.json FROM html_files h JOIN lessons l ON l.html_file_id = h.id
    WHERE h.content_type = 'lesson' AND l.published_at IS NOT NULL ORDER BY h.id, l.version DESC, l.published_at DESC, l.id DESC`);
  const clips = await q<ClipRow>(`SELECT lesson_id AS "lessonId", section_index AS "sectionIndex", heading,
    source_hash AS "sourceHash", status, clip, attempts FROM lesson_clips WHERE lesson_id = ANY($1) AND status = 'ready'`,
  [files.map(f => f.lessonId)]);
  const audio = await q<{ id: string }>("SELECT id FROM lesson_tts_audio WHERE voice_version = $1", [TTS_VOICE_VERSION]);
  return { files, clips, audio };
}, { snapshot: true });

const lessons = new Map(snapshot.files.map(f => [f.id, { lesson: f.json }]));
const catalog = await withCurriculum(snapshot.files, async () => lessons);
const grades = gradeGaps(catalog);
const byLesson = new Map<string, ClipRow[]>();
for (const row of snapshot.clips) {
  const rows = byLesson.get(row.lessonId) ?? [];
  rows.push(row);
  byLesson.set(row.lessonId, rows);
}
const available = new Set(snapshot.audio.map(a => a.id));
const needed = new Set<string>();
const details = [];
for (const file of catalog) {
  const report = await inspectLesson(file.json, byLesson.get(file.lessonId) ?? [], available, needed);
  details.push({ file: file.id, grade: file.classroom, subject: file.subject, ...report });
}
const valid = details.filter(d => d.valid);
const totals = {
  lessons: details.length, invalid: details.length - valid.length, releaseFailures: details.filter(d => !d.release).length,
  noBank: valid.filter(d => !d.practice).length, low: valid.filter(d => d.practice?.low).length,
  quizShortfall: valid.reduce((n, d) => n + (d.practice?.quiz.shortfall ?? 0), 0),
  taskShortfall: valid.reduce((n, d) => n + (d.practice?.tasks.shortfall ?? 0), 0),
  missingLessons: grades.reduce((n, g) => n + g.missing, 0),
  clips: valid.reduce((n, d) => n + d.clips.available, 0),
  missingClips: valid.reduce((n, d) => n + d.clips.missing.length, 0),
  audioTexts: valid.reduce((n, d) => n + (d.audio?.texts ?? 0), 0),
  voiceVersion: TTS_VOICE_VERSION, audioKeys: needed.size, missingAudio: [...needed].filter(key => !available.has(key)).length,
};
console.log(JSON.stringify({ totals, grades, ...(process.argv.includes("--details") ? { details } : {}) }, null, 2));
