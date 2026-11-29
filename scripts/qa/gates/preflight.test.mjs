// docs/specs/2026-11-29-lanc-gyokerok.md 6. pont: a gyors előellenőrzés a nehéz-zár ELŐTT — ugyanazok a gyors kapulépések.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from './lib.mjs';
import { PREFLIGHT_STEPS, preflightTests } from './preflight.mjs';

test('preflightTests: a repó-szintű őr-tesztek a configból (no-lookbehind), csak létező fájl', () => {
  const cfg = loadConfig();
  const t = preflightTests(cfg, () => true);
  assert.ok(t.includes('tests/no-lookbehind-client.test.ts'));
  assert.deepEqual(preflightTests(cfg, () => false), []);
  assert.deepEqual(preflightTests({}, () => true), []);
});

test('PREFLIGHT_STEPS: lint gyors mód + három-fázis + PR-leírás + őr-tesztek', () => {
  for (const s of ['lint (gyors mód)', 'háromfázisú rend (three-phase-check)', 'PR-leírás sablon', 'repó-szintű őr-tesztek']) assert.ok(PREFLIGHT_STEPS.includes(s), s);
});
