# GROK-KIVEZETES — végrehajtás

Terv: docs/specs/2026-12-02-grok-kivezetes.md

Ág: `fix/grok-kivezetes`, munkafa `.claude/worktrees/grok-kivezetes`. Feladat-DB: GROK-KIVEZETES.

## Lépések
1. docs (ez a commit). 2. RED teszt (`tests/grok-kivezetes.test.ts` — szándékosan nem
   `*-guard.test.ts`, C-61 hatókör). 3. Kód: `server/ai/model-guard.ts`, `models.ts` (`providerForModel`,
   `resolveLegacyModel`); a régi, Grok-útvonalat elváró tesztek (`direct-studio-api`, `lektor-request-policy`) átírva tiltásra.
4. Helyi kapuk → preflight → lánc a központi LÁNC-SORBA (merge nélkül).

## Mérés (2026-12-02)
- GPT-6.2-SOL próbahívás (közvetlen OpenAI, `gpt-6.2-sol`, `reasoning_effort: medium`): válasz `OK`, 11 be / 4 ki token
  (~0,0001 USD). OpenRouteren is elérhető: `openai/gpt-6.2-sol`.
- Render env: nyelvi modellválasztó változó nincs → env-csere nem kellett; `LESSON_CLIP_VIDEO_MODEL` = Grok videómodell
  (változatlan, DÖNTÉS-KELL a jelentésben).
