import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";

// forras-regex-indok: the CSS touch-target values and the admin branches of WelcomeCard / UserFileList stay source checks —
// CSS values need a browser (the e2e measures the rendered size), the admin branches hang on auth/query hooks. The game grid
// below is a behaviour test (static render), S9 docs/specs/2026-12-07-forras-regex-tesztek.md.
(globalThis as { React?: typeof React }).React = React;

// Spec 2026-11-03-udvozlo-jatekkartyak-szulo: az üdvözlő kártya és a játékkártyák a fejléc üvegnyelvén (minta nélkül); az admin
// (szülő) mindig az összes tananyaggal nyit.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a játékrács (renderelve): mind a 7 játék közös game-card kártyán, 3 nehézség-link, nincs régi glass-card", async () => {
  const { default: HomePracticeGames } = await import("../client/src/components/HomePracticeGames");
  const html = renderToStaticMarkup(createElement(Router, { ssrPath: "/", children: createElement(HomePracticeGames) }));
  const classes = [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
  assert.equal(classes.filter((c) => c.includes("game-card")).length, 7);
  assert.equal(classes.filter((c) => c.includes("game-diff")).length, 3);
  assert.deepEqual(classes.filter((c) => c.includes("game-diff")).map((c) => c.find((x) => x.startsWith("game-diff--"))), ["game-diff--easy", "game-diff--normal", "game-diff--hard"]);
  assert.equal(classes.some((c) => c.includes("glass-card")), false);
});

test("az üdvözlő kártya nem a régi cikcakkos glass-card stílusú; az érintési célok", () => {
  const welcome = read("client/src/components/WelcomeCard.tsx");
  assert.doesNotMatch(welcome, /glass-card/);
  assert.match(welcome, /className="home-panel welcome-panel/);
  const css = read("client/src/index.css");
  // SPEC-VÁLTOZÁS 2026-11-15 (docs/specs/2026-11-15-jatekok-mobil-szobank.md M2; végrehajtás S13/2): a nehézség-link
  // érintési célja 40 → legalább 48 px (a közös --game-touch-min). A követelmény szigorodik, nem lazul.
  assert.match(css, /\.game-diff \{[^}]*min-height: var\(--game-touch-min\);/);
  assert.match(css, /--game-touch-min: 48px;/);
  assert.match(css, /\.welcome-edit-btn \{[^}]*min-height: 44px;/);
});

test("admin: a lista „Mind”-del nyit, az üdvözlés a fiók nevével, az ajánló évfolyam nélkül, sorozat és évfolyamválasztó nélkül", () => {
  const list = read("client/src/components/UserFileList.tsx");
  assert.match(list, /useState<number \| null>\(\(\) => \(!isAdmin && hasGrade\(learnerGrade\)/);
  assert.match(list, /if \(isAdmin\) \{[\s\S]*?setSelectedClassroom\(null\);/);
  const welcome = read("client/src/components/WelcomeCard.tsx");
  // review #389: adminnál a böngészőben tárolt (gyerek)név sem tartalék; a bélyegkép sikeres újratöltéskor újra látszik
  assert.match(welcome, /const name = isAdmin \? resolveLearnerName\(account, null, override\) : profile\?\.firstName \?\? accountName;/);
  assert.match(welcome, /onLoad=\{\(e\) => \{ e\.currentTarget\.style\.visibility = ""; \}\}/);
  assert.match(welcome, /const pickGrade = isAdmin \? null : grade;/);
  assert.match(welcome, /const streakText = isAdmin \? null :/);
  assert.match(welcome, /\{!isAdmin && \(\s*<select/);
});
