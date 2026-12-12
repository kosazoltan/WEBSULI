-- FELKESZ-ANYAGOK-BEFEJEZES 2026-12-05 — csak-olvasó felmérő lekérdezések (BEGIN READ ONLY … ROLLBACK).
-- Futtatás: bash D:/tmp/withlivedb.sh bash -c 'psql "$DATABASE_URL" -X -q -f <ez a fájl>'  (PGOPTIONS default_transaction_read_only=on)
-- ===== q2
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
\echo == non-done jobs (not discarded)
SELECT left(j.id,8) id, left(m.id,8) map, m.classroom cl, m.subject, left(coalesce(j.output->'lesson'->>'title', m.title),70) title, j.step, j.status,
  coalesce(j.output->>'recoveryState','-') rs, (j.output ? 'lesson') has_lesson, left(coalesce(j.lesson_id,'-'),8) lesson,
  (SELECT l.published_at IS NOT NULL FROM lessons l WHERE l.id=j.lesson_id) lpub,
  EXISTS (SELECT 1 FROM lessons p WHERE p.map_id=j.map_id AND p.published_at IS NOT NULL) map_has_pub,
  to_char(j.created_at,'MM-DD HH24:MI') created, to_char(j.finished_at,'MM-DD HH24:MI') fin,
  jsonb_array_length(m.source_files) nsrc, left(regexp_replace(coalesce(j.error,''),'\s+',' ','g'),220) err
FROM studio_jobs j JOIN knowledge_maps m ON m.id=j.map_id
WHERE NOT (j.step='done' AND j.status='ok') ORDER BY j.created_at;
\echo == unpublished lessons
SELECT left(l.id,8) id, left(l.map_id,8) map, m.classroom, m.subject, left(coalesce(l.json->>'title',m.title),70) title, l.html_file_id IS NOT NULL hf,
  to_char(l.created_at,'YYYY-MM-DD') created, (SELECT string_agg(left(j.id,8)||':'||j.step||'/'||j.status||'/'||coalesce(j.output->>'recoveryState','-'),',') FROM studio_jobs j WHERE j.lesson_id=l.id) jobs,
  EXISTS (SELECT 1 FROM lessons p WHERE p.map_id=l.map_id AND p.published_at IS NOT NULL) map_has_pub
FROM lessons l JOIN knowledge_maps m ON m.id=l.map_id WHERE l.published_at IS NULL ORDER BY l.created_at;
\echo == workflow waiting/interrupted/error/ready latest
SELECT left(w.id,8) id, left(coalesce(w.resource_id,'-'),8) res, w.state, w.snapshot->'definition'->>'mode' mode, to_char(w.created_at,'MM-DD HH24:MI') c, left(coalesce(w.snapshot->'definition'->>'title',''),50) t
FROM lesson_workflow_runs w WHERE w.state <> 'done' ORDER BY w.created_at;
ROLLBACK;
-- ===== q3
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
\echo == specific jobs
SELECT left(j.id,8), j.step, j.status, coalesce(j.output->>'recoveryState','-'), left(coalesce(j.lesson_id,'-'),8), (SELECT published_at FROM lessons WHERE id=j.lesson_id), m.title, to_char(j.created_at,'MM-DD HH24:MI'), to_char(j.finished_at,'MM-DD HH24:MI'), left(coalesce(j.error,''),200)
FROM studio_jobs j JOIN knowledge_maps m ON m.id=j.map_id WHERE j.id LIKE '6667ebc4%' OR j.id LIKE '98d9fc94%' OR j.id LIKE 'a77e358e%';
\echo == one_step_runs error last 12 days
SELECT left(r.id,8), left(coalesce(r.job_id,'-'),8), left(coalesce(r.lesson_id,'-'),8), to_char(r.updated_at,'MM-DD HH24:MI'), left(regexp_replace(coalesce(r.error,''),'\s+',' ','g'),160) FROM one_step_runs r WHERE r.phase='error' AND r.updated_at > now()-interval '12 days' ORDER BY r.updated_at;
\echo == published lessons matching titles
SELECT left(l.id,8), m.classroom, m.subject, left(coalesce(l.json->>'title',m.title),70), to_char(l.published_at,'MM-DD HH24:MI') FROM lessons l JOIN knowledge_maps m ON m.id=l.map_id
WHERE l.published_at IS NOT NULL AND (coalesce(l.json->>'title',m.title) ~* '(félévi|mesék|monda|műveleti sorrend|fehérló|családi kör|strukturált lecke|szöveges feladat|növények országa|verselemzés|modern magyar líra|ady|nagy-britannia|fogalomjegyzék)') ORDER BY 2,4;
ROLLBACK;
-- ===== q7
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
\echo == published lessons w/o experience
SELECT left(l.id,8), m.classroom, m.subject, left(coalesce(l.json->>'title',m.title),60), to_char(l.published_at,'YYYY-MM-DD') FROM lessons l JOIN knowledge_maps m ON m.id=l.map_id WHERE l.published_at IS NOT NULL AND NOT (l.json ? 'experience');
\echo == quiz size distribution (published)
SELECT CASE WHEN q=0 THEN '0' WHEN q<10 THEN '1-9' WHEN q<20 THEN '10-19' WHEN q<40 THEN '20-39' ELSE '40+' END b, count(*), sum((t=0)::int) no_tasks FROM (
 SELECT jsonb_array_length(coalesce(l.json->'experience'->'quiz','[]')) q, jsonb_array_length(coalesce(l.json->'experience'->'tasks','[]')) t FROM lessons l WHERE l.published_at IS NOT NULL AND l.json ? 'experience') x GROUP BY 1 ORDER BY 1;
\echo == small banks (<10 quiz) list
SELECT left(l.id,8), m.classroom, m.subject, left(coalesce(l.json->>'title',m.title),60), jsonb_array_length(coalesce(l.json->'experience'->'quiz','[]')) q, jsonb_array_length(coalesce(l.json->'experience'->'tasks','[]')) t, to_char(l.published_at,'YYYY-MM-DD')
FROM lessons l JOIN knowledge_maps m ON m.id=l.map_id WHERE l.published_at IS NOT NULL AND l.json ? 'experience' AND jsonb_array_length(coalesce(l.json->'experience'->'quiz','[]'))<10 ORDER BY 5;
\echo == failed clips per lesson (published)
SELECT count(DISTINCT c.lesson_id) lessons, count(*) clips, sum((c.lesson_id IN (SELECT id FROM lessons WHERE published_at IS NULL))::int) on_unpub FROM lesson_clips c WHERE c.status='failed';
\echo == published lessons with zero clips
SELECT count(*) FROM lessons l WHERE l.published_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lesson_clips c WHERE c.lesson_id=l.id);
\echo == approved maps without lessons: by month / jobs
SELECT to_char(m.created_at,'YYYY-MM') mo, count(*), sum((EXISTS (SELECT 1 FROM studio_jobs j WHERE j.map_id=m.id))::int) with_job FROM knowledge_maps m WHERE NOT EXISTS (SELECT 1 FROM lessons l WHERE l.map_id=m.id) GROUP BY 1 ORDER BY 1;
ROLLBACK;
-- ===== q8
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
\echo == failed clips by subject (published)
SELECT m.subject, count(DISTINCT c.lesson_id) lessons, count(*) failed, to_char(min(c.updated_at),'MM-DD') first, to_char(max(c.updated_at),'MM-DD') last
FROM lesson_clips c JOIN lessons l ON l.id=c.lesson_id JOIN knowledge_maps m ON m.id=l.map_id WHERE c.status='failed' AND l.published_at IS NOT NULL GROUP BY 1 ORDER BY 3 DESC;
\echo == clip failed: total rows / orphan
SELECT count(*) FILTER (WHERE l.id IS NULL) orphan, count(*) FILTER (WHERE l.published_at IS NULL AND l.id IS NOT NULL) unpub FROM lesson_clips c LEFT JOIN lessons l ON l.id=c.lesson_id WHERE c.status='failed';
\echo == published lessons with zero clips / with partial (sections > clips)
SELECT count(*) FILTER (WHERE n=0) zero, count(*) FILTER (WHERE n>0 AND n<nsec) partial, count(*) total FROM (SELECT l.id, jsonb_array_length(l.json->'sections') nsec, (SELECT count(*) FROM lesson_clips c WHERE c.lesson_id=l.id AND c.status='ready') n FROM lessons l WHERE l.published_at IS NOT NULL) x;
\echo == maps without lessons by month / with job
SELECT to_char(m.created_at,'YYYY-MM') mo, count(*), sum((EXISTS (SELECT 1 FROM studio_jobs j WHERE j.map_id=m.id))::int) with_job FROM knowledge_maps m WHERE NOT EXISTS (SELECT 1 FROM lessons l WHERE l.map_id=m.id) GROUP BY 1 ORDER BY 1;
\echo == maps w/o lessons: last 40 days detail
SELECT left(m.id,8), m.classroom, m.subject, left(m.title,60), jsonb_array_length(m.source_files) nsrc, to_char(m.created_at,'MM-DD HH24:MI'),
 EXISTS (SELECT 1 FROM lessons p JOIN knowledge_maps m2 ON m2.id=p.map_id WHERE p.published_at IS NOT NULL AND m2.classroom=m.classroom AND lower(m2.title)=lower(m.title)) same_title_pub
FROM knowledge_maps m WHERE NOT EXISTS (SELECT 1 FROM lessons l WHERE l.map_id=m.id) AND m.created_at > now()-interval '40 days' ORDER BY m.created_at;
ROLLBACK;
-- ===== q10
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
\echo == orphan maps: counterpart by same classroom+subject published lesson created within 3 days after
SELECT count(*) total,
 sum((EXISTS (SELECT 1 FROM lessons p JOIN knowledge_maps m2 ON m2.id=p.map_id WHERE p.published_at IS NOT NULL AND m2.classroom=m.classroom AND lower(m2.subject)=lower(m.subject) AND p.created_at BETWEEN m.created_at - interval '1 day' AND m.created_at + interval '3 days'))::int) near_pub,
 sum((EXISTS (SELECT 1 FROM lessons p JOIN knowledge_maps m2 ON m2.id=p.map_id WHERE p.published_at IS NOT NULL AND m2.classroom=m.classroom AND lower(m2.subject)=lower(m.subject)))::int) any_pub_same_scope
FROM knowledge_maps m WHERE NOT EXISTS (SELECT 1 FROM lessons l WHERE l.map_id=m.id);
\echo == orphan maps with NO near counterpart
SELECT left(m.id,8), m.classroom, m.subject, left(m.title,60), jsonb_array_length(m.source_files) nsrc, left(coalesce(m.source_files->0->>'name',''),40) src0, to_char(m.created_at,'YYYY-MM-DD') FROM knowledge_maps m WHERE NOT EXISTS (SELECT 1 FROM lessons l WHERE l.map_id=m.id)
 AND NOT EXISTS (SELECT 1 FROM lessons p JOIN knowledge_maps m2 ON m2.id=p.map_id WHERE p.published_at IS NOT NULL AND m2.classroom=m.classroom AND lower(m2.subject)=lower(m.subject) AND p.created_at BETWEEN m.created_at - interval '1 day' AND m.created_at + interval '3 days') ORDER BY m.created_at;
\echo == ANGOL-4 e0eec2c2 clips
SELECT status, count(*) FROM lesson_clips WHERE lesson_id LIKE 'e0eec2c2%' GROUP BY 1;
SELECT jsonb_array_length(json->'sections') FROM lessons WHERE id LIKE 'e0eec2c2%';
ROLLBACK;
-- ===== q13
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
WITH s AS (SELECT j.id, j.created_at, (j.output->'lesson'->'sections') secs, st.value v FROM studio_jobs j, jsonb_each(coalesce(j.output->'telemetry'->'stations','{}')) st WHERE j.step='done' AND j.status='ok' AND j.created_at > '2026-11-27')
SELECT count(DISTINCT id) runs, round(avg(usd)::numeric,2) mean, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY usd)::numeric,2) med, round(max(usd)::numeric,2) mx FROM (
 SELECT id, sum(((coalesce((v->>'input')::numeric,0)-least(coalesce((v->>'cached')::numeric,0),coalesce((v->>'input')::numeric,0)) - coalesce((v->>'cacheWrite')::numeric,0))*4 + least(coalesce((v->>'cached')::numeric,0),coalesce((v->>'input')::numeric,0))*0.4 + coalesce((v->>'cacheWrite')::numeric,0)*8 + coalesce((v->>'output')::numeric,0)*20)/1e6) usd FROM s GROUP BY id) x WHERE usd>0;
ROLLBACK;
-- ===== q14
BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ;
\pset format unaligned
\pset fieldsep ' | '
SELECT sum(greatest(nsec-n,0)) missing_sections, sum(nsec) total_sections, sum(n) ready FROM (SELECT jsonb_array_length(l.json->'sections') nsec, (SELECT count(*) FROM lesson_clips c WHERE c.lesson_id=l.id AND c.status='ready') n FROM lessons l WHERE l.published_at IS NOT NULL) x;
\echo zero-clip lessons by publish month
SELECT to_char(l.published_at,'YYYY-MM'), count(*) FROM lessons l WHERE l.published_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lesson_clips c WHERE c.lesson_id=l.id) GROUP BY 1 ORDER BY 1;
ROLLBACK;
