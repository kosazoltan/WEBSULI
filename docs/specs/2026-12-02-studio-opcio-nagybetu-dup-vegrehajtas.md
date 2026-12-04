# STUDIO-OPCIO-NAGYBETU-DUP — végrehajtás

Terv: docs/specs/2026-12-02-studio-opcio-nagybetu-dup.md

## Lépések
1. docs (ez + terv) → 2. RED teszt (`tests/option-case-contrast.test.ts`, a két valós tétel + a szerző-érvényesítő) →
3. javítás (`shared/option-key.ts`, `shared/single-choice-check.ts`, `shared/lesson-experience.ts`,
   `server/studio/tools/bank-packet-autofix.ts`, `server/studio/single-run/engine.ts`) → kapuk → lánc a LÁNC-SORBA.

## Mérés
- Élő DB (olvasás): `studio_jobs.output.lesson.sections[9].blocks[4|3]` — a kérdések és visszajelzések a tervben.
- `singleRun.conversation.turns`: a javító üzenetekben nincs „ugyanazt jelenti” — a hibát a modell nem kapta meg.
