import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * Kontextus-diéta (tulajdonosi kérés 2026-11-28, docs/specs/2026-11-28-kontextus-dieta.md): a mindig betöltődő vezérlőfájl és a
 * skillek mérete korlátos, és minden Claude-skill hivatkozik a „Felejthető lépés = szkript” szabályra. A méret LF-normalizált
 * UTF-8 bájt (a git így tárolja). Túllépésnél az előzményt / indoklást költöztesd docs/-ba vagy a skill references/ mappájába.
 */

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const CONTROL_LIMIT = 12 * 1024;
const SKILL_LIMIT = 15 * 1024;
const RULE_LINE =
  "> Felejthető lépés = szkript, automatikusan: ismétlődő kézi lépést szkriptbe + hookba/kapuba kötni; a futás végét a Stop hook (`loop.mjs auto` + `check`) zárja — lásd ~/.claude/CLAUDE.md.";

const bytes = (path: string) => Buffer.byteLength(readFileSync(path, "utf8").replace(/\r\n/g, "\n"), "utf8");
const skillFiles = (dir: string) =>
  existsSync(join(ROOT, dir))
    ? readdirSync(join(ROOT, dir))
        .map((name) => `${dir}/${name}/SKILL.md`)
        .filter((rel) => existsSync(join(ROOT, rel)))
    : [];

test("kontextus-diéta: a vezérlőfájlok legfeljebb 12 KB-osak", () => {
  for (const rel of ["AGENTS.md", "CLAUDE.md"]) {
    if (!existsSync(join(ROOT, rel))) continue;
    const size = bytes(join(ROOT, rel));
    assert.ok(size <= CONTROL_LIMIT, `${rel}: ${size} bájt > ${CONTROL_LIMIT} — előzményt / indoklást docs/-ba, mutatóval`);
  }
});

test("kontextus-diéta: minden SKILL.md legfeljebb 15 KB-os", () => {
  const files = [".agents/skills", ".claude/skills", ".hermes/skills"].flatMap(skillFiles);
  assert.ok(files.length > 0, "előfeltétel: van vizsgált skill");
  for (const rel of files) {
    const size = bytes(join(ROOT, rel));
    assert.ok(size <= SKILL_LIMIT, `${rel}: ${size} bájt > ${SKILL_LIMIT} — a részleteket a skill references/ mappájába`);
  }
});

test("kontextus-diéta: minden Claude-skill a frontmatter után hivatkozik a „Felejthető lépés = szkript” szabályra", () => {
  const files = [".agents/skills", ".claude/skills"].flatMap(skillFiles);
  assert.ok(files.length > 0, "előfeltétel: van vizsgált skill");
  for (const rel of files) {
    const text = readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
    const fm = /^---\n[\s\S]*?\n---\n/.exec(text);
    assert.ok(fm, `${rel}: hiányzik a frontmatter`);
    const firstBodyLine = text.slice(fm[0].length).split("\n").find((line) => line.trim() !== "");
    assert.equal(firstBodyLine, RULE_LINE, `${rel}: a frontmatter utáni első sor nem a hivatkozó sor`);
  }
});

/*
 * MD-HIGIENIA 2 (docs/specs/2026-11-29-md-higienia-duplikatumok.md): az SQL feladat-DB és az AGENTS.md / .cursor/rules az egyetlen
 * forrás — a régi Cursor-szabálygyűjtemény és a kézi backlog csak rövid mutató, a régi szöveg a docs/archive/ alatt.
 */
const POINTER_LIMIT = 2 * 1024;
const TRAP_INDEX_LIMIT = 12 * 1024;

test("MD-higiénia: a .cursorrules rövid mutató az AGENTS.md-re", () => {
  const rel = ".cursorrules";
  if (!existsSync(join(ROOT, rel))) return;
  const size = bytes(join(ROOT, rel));
  assert.ok(size <= POINTER_LIMIT, `${rel}: ${size} bájt > ${POINTER_LIMIT} — a szabály az AGENTS.md-ben / .cursor/rules-ban él`);
  assert.match(readFileSync(join(ROOT, rel), "utf8"), /AGENTS\.md/, `${rel}: hiányzik a mutató az AGENTS.md-re`);
});

test("MD-higiénia: a memory BACKLOG.md nem vezet nyitott tételt (a feladat-DB az egyetlen backlog)", () => {
  const rel = "memory/projects/websuli/BACKLOG.md";
  if (!existsSync(join(ROOT, rel))) return;
  const open = readFileSync(join(ROOT, rel), "utf8")
    .split(/\r?\n/)
    .filter((line) => /^\s*- \[ \]/.test(line));
  assert.deepEqual(open, [], `${rel}: nyitott tétel az MD-ben — vedd fel: scripts/kovetelmeny/feladat.py uj`);
});

test("MD-higiénia: a csapdakatalógus (docs/agent-csapdak.md) rövid index, legfeljebb 12 KB", () => {
  const rel = "docs/agent-csapdak.md";
  const size = bytes(join(ROOT, rel));
  assert.ok(size <= TRAP_INDEX_LIMIT, `${rel}: ${size} bájt > ${TRAP_INDEX_LIMIT} — részletek a docs/archiv/agent-csapdak-reszletek.md-be`);
});
