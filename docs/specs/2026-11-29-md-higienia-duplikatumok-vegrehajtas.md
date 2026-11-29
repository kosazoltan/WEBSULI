# MD-HIGIENIA 2 — végrehajtás

Terv: docs/specs/2026-11-29-md-higienia-duplikatumok.md

1. RED: a `context-diet-guard.test.ts` három új esete (`.cursorrules` ≤ 2 KB mutató; BACKLOG.md nyitott tétel nélkül;
   `docs/agent-csapdak.md` ≤ 12 KB) — a `.cursorrules` (10 513 B) és a BACKLOG (`- [ ]` sorok) miatt bukik.
2. `git mv .cursorrules docs/archive/agent-vezerles-2026-11-29/cursorrules.md` és
   `git mv memory/projects/websuli/BACKLOG.md docs/archive/agent-vezerles-2026-11-29/backlog.md` (szöveg változatlan),
   majd a két helyen rövid mutató.
3. Ellenőrzés: `node --import tsx --test tests/context-diet-guard.test.ts` zöld; `git diff --check`.
