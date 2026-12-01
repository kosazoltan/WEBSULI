import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * MD-HIGIENIA 2 (docs/specs/2026-11-29-md-higienia-duplikatumok.md): az SQL feladat-DB és az AGENTS.md / .cursor/rules az egyetlen
 * forrás — a régi Cursor-szabálygyűjtemény és a kézi backlog csak rövid mutató, a régi szöveg a docs/archive/ alatt.
 * Szándékosan NEM *-guard.test.ts: csak három rögzített fájlt olvas, így a main elmozdulása (C-61) nem érinti.
 */

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const bytes = (path: string) => Buffer.byteLength(readFileSync(path, "utf8").replace(/\r\n/g, "\n"), "utf8");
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
