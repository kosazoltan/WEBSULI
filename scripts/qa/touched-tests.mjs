#!/usr/bin/env node
/**
 * A módosított fájlokhoz tartozó egységtesztek gyors futtatása a 20 perces kapu ELŐTT (docs/specs/2026-12-28-erintett-tesztek.md, C-110).
 * Tartozik hozzá az a teszt, amelyik maga módosult, importálja a módosított fájlt, vagy a forrását szövegként olvassa — és minden
 * mappát bejáró teszt (`readdirSync`): az nem nevezi meg a fájlt, mégis bukhat rajta (C-113, mérve: 47 teszt, 51 mp).
 * TypeScript-változásnál előbb a két típusellenőrzés is lefut (C-121): a tsx futtató a tesztek típushibáját nem jelzi.
 * Használat a repó gyökeréből: node scripts/qa/touched-tests.mjs [alap] [--lista]   (alap: HEAD~1; a munkafa módosításai is számítanak)
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tiszta: a módosított fájlok (repó-útvonal) és a tesztek (név → tartalom) alapján az érintett tesztek nevei. */
export function touchedTests(changed, tests) {
  const files = changed.filter((f) => /\.(?:[cm]?[jt]sx?|css|json|sql|html|md)$/.test(f) || basename(f).startsWith("."));
  // Teljes forrásút („server/routes.ts”), kiterjesztés nélküli import („server/routes"”), illetve gyökérfájlnál a név.
  const needles = files.map((f) => {
    const path = f.replace(/^source\//, "").replace(/^client\/src\//, ""), bare = path.replace(/\.[cm]?[jt]sx?$/, "");
    return new RegExp(`(?:^|[/"'\`@.])${escape(path)}(?=["'\`])|/${escape(bare)}(?:\\.js)?["'\`]`, "m");
  });
  return Object.keys(tests).filter((name) => (files.length > 0 && /\breaddirSync\(/.test(tests[name])) || files.some((f) => f.endsWith(`/tests/${name}`)) || needles.some((n) => n.test(tests[name]))).sort();
}

/** Kell-e típusellenőrzés: forrás vagy teszt TypeScript-fájlja változott. */
export const needsTypecheck = (changed) => changed.some((f) => /^source\/.*\.tsx?$/.test(f));

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), base = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "HEAD~1";
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const changed = [...new Set([...git("diff", "--name-only", base), ...git("ls-files", "--others", "--exclude-standard")])];
  const dir = join(root, "source/tests");
  const tests = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".test.ts")).map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  const names = touchedTests(changed, tests);
  console.log(`${changed.length} módosított fájl, ${names.length} érintett teszt${names.length ? `: ${names.join(", ")}` : ""}`);
  if (process.argv.includes("--lista") || !names.length) return 0;
  if (!existsSync(join(root, "source/node_modules/tsx"))) { console.error("nincs source/node_modules"); return 1; }
  // Előbb az alkalmazás, utána a tesztek típusai; mindkettő kell, mert a `tsconfig.json` a teszteket kihagyja.
  if (needsTypecheck(changed)) for (const config of ["tsconfig.json", "tsconfig.test.json"]) {
    const run = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit", "-p", config], { cwd: join(root, "source"), stdio: "inherit" });
    if (run.status !== 0) { console.error(`típushiba (${config})`); return 1; }
  }
  return spawnSync(process.execPath, ["--import", "tsx", "--test", ...names.map((n) => `tests/${n}`)], { cwd: join(root, "source"), stdio: "inherit" }).status ?? 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main();
