// docs/specs/2026-11-29-lanc-gyokerok.md 6. pont: a gyors előellenőrzés a nehéz-zár ELŐTT — ugyanazok a gyors kapulépések.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from './lib.mjs';
import { PREFLIGHT_STEPS, botClassHints, preflightTests } from './preflight.mjs';

test('preflightTests: a repó-szintű őr-tesztek a configból (no-lookbehind), csak létező fájl', () => {
  const cfg = loadConfig();
  const t = preflightTests(cfg, () => true);
  assert.ok(t.includes('tests/no-lookbehind-client.test.ts'));
  assert.deepEqual(preflightTests(cfg, () => false), []);
  assert.deepEqual(preflightTests({}, () => true), []);
});

test('PREFLIGHT_STEPS: lint gyors mód + három-fázis + PR-leírás + őr-tesztek', () => {
  for (const s of ['lint (gyors mód)', 'háromfázisú rend (three-phase-check)', 'PR-leírás sablon', 'repó-szintű őr-tesztek', 'bot-hibaosztály emlékeztető']) assert.ok(PREFLIGHT_STEPS.includes(s), s);
});

test('botClassHints: regex / újrapróba / env a forrásban jelez; tesztfájlban és docs-ban nem', () => {
  const added = [
    { file: 'source/shared/lesson-clip.ts', line: 1, text: 'export const CLIP_SELF_INTRO = /\\b(?:a nevem|bemutatom)\\b/iu;' },
    { file: 'source/server/clips.ts', line: 2, text: 'if (row.attempts >= CLIP_MAX_ATTEMPTS) continue;' },
    { file: 'source/server/flags.ts', line: 3, text: 'const on = process.env.HOME_MASCOT === "on";' },
    { file: 'source/tests/x.test.ts', line: 4, text: 'const re = /abc/; retry();' },
    { file: 'docs/specs/a.md', line: 5, text: 'regex /x/; retry' },
    { file: 'source/server/math.ts', line: 6, text: 'const half = total / 2; const q = a / b;' },
  ];
  const ids = botClassHints(added).map((h) => h.id);
  assert.deepEqual(ids.sort(), ['regex', 'topologia', 'ujraproba'].sort());
  assert.deepEqual(botClassHints([]), []);
});
