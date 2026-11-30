import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * LANC-TRAP-UTKOZES (docs/specs/2026-11-30-trap-union-merge.md): a hozzáfűzős Markdown-naplók (TRAP, archívum, memória-index)
 * `merge=union`-nal olvadnak helyben, hogy a párhuzamos PR-ok záró hurka ne ütközzön a fájl végén. Union CSAK ezekre: YAML /
 * JSON / kód unióval csendben duplikált kulcsot vagy érvénytelen tartalmat kapna. A `.hermes/` és `memory/` alatt nincs
 * `\r\r\n` sorvég (a régi `trap compact` hibája; a git az ilyen fájlt binárisnak látja).
 */

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const UNION_FILES = [".hermes/projekt/TRAP.md", ".hermes/projekt/archiv/TRAP-archiv.md", "memory/index.qmd"];

const walk = (dir: string): string[] =>
  existsSync(join(ROOT, dir))
    ? readdirSync(join(ROOT, dir)).flatMap((name) => {
        const rel = `${dir}/${name}`;
        if (name === "vector" || name === "node_modules") return [];
        return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
      })
    : [];

const unionLines = () =>
  readFileSync(join(ROOT, ".gitattributes"), "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && /\bmerge=union\b/.test(l))
    .map((l) => l.split(/\s+/)[0]);

test("a hozzáfűzős Markdown-naplók merge=union attribútumot kapnak", () => {
  assert.deepEqual([...unionLines()].sort(), [...UNION_FILES].sort());
});

test("merge=union nem vonatkozik YAML / JSON / kódfájlra", () => {
  for (const pattern of unionLines()) {
    assert.match(pattern, /\.(md|qmd)$/, `union csak Markdown lehet: ${pattern}`);
  }
});

test("a .hermes/ és memory/ szövegfájljaiban nincs \\r\\r\\n sorvég", () => {
  const bad = [...walk(".hermes"), ...walk("memory")]
    .filter((rel) => /\.(md|qmd|ya?ml)$/.test(rel))
    .filter((rel) => readFileSync(join(ROOT, rel)).includes("\r\r\n"));
  assert.deepEqual(bad, []);
});
