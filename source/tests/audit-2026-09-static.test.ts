import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * AUDIT 2026-09-01 — statikus őrök olyan javításokra, amelyek DB nélkül nem futtathatók,
 * de a regressziójuk szövegszinten egyértelműen felismerhető.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("scheduledPublishing: a publikálás a html_files/user_id táblát frissíti (nem a nem létező \"htmlFiles\")", () => {
  const src = read("server/scheduledPublishing.ts");
  assert.ok(!/UPDATE\s+"htmlFiles"/.test(src), 'nincs UPDATE "htmlFiles"');
  assert.ok(!/SET\s+"userId"/.test(src), 'nincs SET "userId"');
  assert.match(src, /UPDATE\s+html_files/);
  assert.match(src, /SET\s+user_id\s*=/);
});

test("games_catalog: a kliens által használt összes gameId-nek van katalógus-sora a migrációkban", () => {
  const migrations = ["0002_add_game_scores.sql", "0003_games_wordladder_blockcraft.sql", "0007_games_catalog_asteroid_brainrot.sql", "0012_games_catalog_tornado_hunter.sql"]
    .map((f) => read(join("migrations", f)))
    .join("\n");
  for (const id of ["tsunami-english", "word-ladder-hu-en", "speed-quiz-math", "block-craft-quiz", "space-asteroid-quiz", "brain-rot-steal", "tornado-hunter-200"]) {
    assert.ok(migrations.includes(`'${id}'`), `games_catalog tartalmazza: ${id}`);
  }
});

// TG-P5a: a kapu szigorúbb lett — nemcsak üres, hanem bármely hiányos (nem teljes darabszámú) bank esetén sincs deaktiválás.
test("gameQuizGeneratorService: hiányos (vagy üres) bank esetén nem deaktiválja a régi kvízeket", () => {
  const src = read("server/gameQuizGeneratorService.ts");
  const guard = src.indexOf("if (!bank.complete)");
  const deactivate = src.indexOf(".set({ isActive: false })");
  assert.ok(guard > -1 && deactivate > -1);
  assert.ok(guard < deactivate, "az üres-lista kapu a deaktiválás ELŐTT van");
});

test("improveAsync: a stream 'error' chunk hibát dob (csonka HTML nem mentődik)", () => {
  const src = read("server/improveAsync.ts");
  assert.match(src, /if \(chunk\.type === 'error'\)\s*\{\s*throw new Error/);
  assert.match(src, /improvedHtml\.replace\(jsContent, \(\) => fixedJs\)/);
});

test("index.ts: SSE válasz nincs tömörítve; nagy body csak hitelesített adminnak (SEC-02)", () => {
  const src = read("server/index.ts");
  assert.match(src, /text\/event-stream/);
  // SEC-02 (docs/specs/2026-12-02-sec-02-nagy-body-auth.md): a hamisítható süti-előszűrő helyett a korai szakasz a nagy-body
  // útvonalak testét halasztja, a késői szakasz (a setupAuth után) csak adminnak ad nagy parsert.
  assert.match(src, /app\.use\(bodyParsers\.early\)/);
  const routes = read("server/app-routes.ts");
  assert.match(routes, /setupAuth\(app\);[\s\S]{0,400}?app\.use\(bodyParsers\.afterAuth\)/);
  const lib = read("server/lib/body-limits.ts");
  assert.doesNotMatch(lib, /hasSessionCookie\(req\)/);
});

test("migrate.ts: a TLS-tanúsítvány ellenőrzés prod-ban nincs kikapcsolva", () => {
  const src = read("server/migrate.ts");
  assert.ok(!src.includes("{ rejectUnauthorized: false }"), "nincs feltétel nélküli rejectUnauthorized:false");
  assert.match(src, /rejectUnauthorized: process\.env\.NODE_ENV === 'production'/);
});

// Spec 2026-10-18-admin-korszerusites: az EnhancedMaterialCreator (és két statikus tesztje) megszűnt — sehonnan nem volt importálva.
test("studio publishLesson invalidálja a html-files listacache-t", () => {
  // S4b: a közzététel adattára a régi lépésgépből a pipeline-store.ts-be költözött (változatlan lekérdezésekkel).
  const src = read("server/studio/pipeline-store.ts");
  assert.match(src, /getHtmlFilesCache/);
  assert.match(src, /invalidate\(\)/);
});

test("WebResearchAgentPanel előnézeti iframe nem kap allow-same-origin-t", () => {
  const src = read("client/src/components/studio/WebResearchAgentPanel.tsx");
  const sandboxes = src.match(/sandbox="[^"]*"/g) ?? [];
  assert.ok(sandboxes.length >= 1, "van előnézeti iframe");
  for (const s of sandboxes) {
    assert.ok(!s.includes("allow-same-origin"), `nincs allow-same-origin: ${s}`);
  }
});

test("spec 2026-09-19: a WebResearchAgentPanel a job.warnings mezőt figyelmeztető mezőként rendereli", () => {
  const src = read("client/src/components/studio/WebResearchAgentPanel.tsx");
  assert.match(src, /setWarnings\(job\.warnings \?\? \[\]\)/);
  assert.match(src, /data-testid="web-research-warnings"/);
  assert.match(src, /webReviewWarningLabel\(criterion\)/);
  assert.match(src, /setWarnings\(\[\]\)/, "új kérésnél törlődik");
});
