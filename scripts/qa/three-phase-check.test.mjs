import test from 'node:test';
import assert from 'node:assert/strict';
import { decideThreePhase, upstreamPrefix } from './three-phase-check.mjs';

// docs/specs/2026-10-15-haromfazis-ci-ellenorzes.md (E1–E4), docs/specs/2026-10-15-review-236-237-javitas.md (E1–E2)

const PLAN = 'docs/specs/2026-10-15-x.md';
const EXEC = 'docs/specs/2026-10-15-x-vegrehajtas.md';
const code = (n) => Array.from({ length: n }, (_, i) => ({ path: `source/server/studio/f${i}.ts`, added: 10, deleted: 2 }));
const io = { readFileAt: (p) => (p === EXEC ? `Terv: \`${PLAN}\`.` : null), existsAt: (p) => p === PLAN };

test('E1: 3 kódfájl végrehajtási utasítás nélkül → bukás', () => {
  const r = decideThreePhase({ files: code(3), commits: [{ sha: 'a'.repeat(40), files: code(3).map((f) => f.path) }], ...io });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Nincs végrehajtási utasítás/);
});

test('E2: a végrehajtási utasítás a kód utáni commitban → bukás (sorrend)', () => {
  const files = [...code(3), { path: EXEC, added: 20, deleted: 0 }];
  const r = decideThreePhase({ files, commits: [{ sha: 'c'.repeat(40), files: code(3).map((f) => f.path) }, { sha: 'd'.repeat(40), files: [EXEC] }], ...io });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Sorrend: a kód \(ccccccc\)/);
});

// Dokumentált spec-változás (review #236): a kivétel a szabály szerinti egysoros javítás (korábban ≤ 20 sor).
test('E3: egysoros javítás (1 fájl, 1+1 sor) → átmegy figyelmeztetéssel', () => {
  const files = [{ path: 'source/server/studio/f0.ts', added: 1, deleted: 1 }];
  const r = decideThreePhase({ files, commits: [{ sha: 'e'.repeat(40), files: [files[0].path] }], ...io });
  assert.equal(r.ok, true);
  assert.ok(r.warning);
});

test('review #236: 1 fájl, 2 hozzáadott sor végrehajtási utasítás nélkül → bukás', () => {
  const files = [{ path: 'source/server/studio/f0.ts', added: 2, deleted: 0 }];
  const r = decideThreePhase({ files, commits: [{ sha: 'e'.repeat(40), files: [files[0].path] }], ...io });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Nincs végrehajtási utasítás/);
});

test('review #236: az első kódcommit idején üres utasítás (utólag kitöltve) → bukás', () => {
  const files = [...code(3), { path: EXEC, added: 20, deleted: 0 }, { path: PLAN, added: 30, deleted: 0 }];
  const commits = [{ sha: '5'.repeat(40), files: [EXEC] }, { sha: '6'.repeat(40), files: code(3).map((f) => f.path) }, { sha: '7'.repeat(40), files: [EXEC, PLAN] }];
  const filledLater = { readFileAt: (p, sha) => (p === EXEC ? (sha === '6'.repeat(40) ? '' : `Terv: \`${PLAN}\`.`) : null), existsAt: (p, sha) => p === PLAN && sha !== '6'.repeat(40) };
  const r = decideThreePhase({ files, commits, ...filledLater });
  assert.equal(r.ok, false);
  assert.match(r.reason, /első kódcommit \(6666666\) idején/);
});

test('a végrehajtási utasítás nem hivatkozik létező tervre → bukás', () => {
  const files = [...code(3), { path: EXEC, added: 20, deleted: 0 }];
  const r = decideThreePhase({ files, commits: [{ sha: 'f'.repeat(40), files: [EXEC, ...code(3).map((f) => f.path)] }], readFileAt: () => 'nincs hivatkozás', existsAt: () => false });
  assert.equal(r.ok, false);
  assert.match(r.reason, /nem hivatkozik létező tervfájlra/);
});

test('csak dokumentum, teszt, szkript → átmegy', () => {
  const files = [{ path: 'docs/specs/a.md', added: 5, deleted: 0 }, { path: 'source/tests/a.test.ts', added: 50, deleted: 0 }, { path: 'source/server/studio/x.test.ts', added: 9, deleted: 0 }];
  assert.equal(decideThreePhase({ files, commits: [], ...io }).ok, true);
});

test('helyes PR: terv + végrehajtás az 1. commitban, kód a 2.-ban (vagy ugyanabban) → átmegy', () => {
  const files = [...code(3), { path: EXEC, added: 20, deleted: 0 }, { path: PLAN, added: 30, deleted: 0 }];
  const ok = decideThreePhase({ files, commits: [{ sha: '1'.repeat(40), files: [PLAN, EXEC] }, { sha: '2'.repeat(40), files: code(3).map((f) => f.path) }], ...io });
  assert.equal(ok.ok, true, ok.reason);
  const same = decideThreePhase({ files, commits: [{ sha: '3'.repeat(40), files: [PLAN, EXEC, ...code(3).map((f) => f.path)] }], ...io });
  assert.equal(same.ok, true);
});

// Q-3 (#144, docs/specs/2026-11-19-websuli-potlasok-terv-vegrehajtas.md): a mainen már meglévő (squash-beolvadt) commit kimarad.
test('Q-3: a mainen tartalmilag már meglévő kódcommit nem számít „első kódcommitnak” (squash-követő hamis bukás)', () => {
  const old = { sha: 'e'.repeat(40), files: ['source/server/studio/regi.ts'] };
  const files = [...code(2), { path: 'source/server/studio/regi.ts', added: 30, deleted: 0 }, { path: EXEC, added: 20, deleted: 0 }];
  const commits = [old, { sha: 'f'.repeat(40), files: [EXEC] }, { sha: '1'.repeat(40), files: code(2).map((f) => f.path) }];
  assert.equal(decideThreePhase({ files, commits, ...io }).ok, false, 'upstream nélkül a régi viselkedés (bukás)');
  const r = decideThreePhase({ files, commits, ...io, upstream: new Set([old.sha]) });
  assert.equal(r.ok, true, r.reason);
});

test('Q-3: ha CSAK mainen meglévő kódcommit van, nincs kódváltozás', () => {
  const old = { sha: 'e'.repeat(40), files: code(3).map((f) => f.path) };
  const r = decideThreePhase({ files: code(3), commits: [old], ...io, upstream: new Set([old.sha]) });
  assert.equal(r.ok, true);
  assert.match(r.reason, /Nincs kódváltozás/);
});

// Review #662: több commitból squash-olt előzmény és szóköz-eltérés — tartalom (blob) szerinti előtag.
test('review #662: két commitból squash-olt korábbi szelet mindkét commitja kimarad; a szóközben eltérő commit NEM', () => {
  const base = { 'a.ts': 'v2', 'b.ts': 'x' };
  const blobs = { c1: { 'a.ts': 'v1' }, c2: { 'a.ts': 'v2', 'b.ts': 'x' }, c3: { 'a.ts': 'v2', 'b.ts': 'x', 'c.ts': 'n' } };
  const blobAt = (f, sha) => (sha === 'BASE' ? base[f] : blobs[sha][f]) ?? null;
  const commits = [{ sha: 'c1', files: ['a.ts'] }, { sha: 'c2', files: ['a.ts', 'b.ts'] }, { sha: 'c3', files: ['c.ts'] }];
  assert.deepEqual([...upstreamPrefix(commits, blobAt)], ['c1', 'c2'], 'a squash-olt két commit felismerve, a saját commit marad');
  const ws = { 'a.ts': 'v2 ', 'b.ts': 'x' };
  const blobAt2 = (f, sha) => (sha === 'BASE' ? ws[f] : blobs[sha][f]) ?? null;
  assert.deepEqual([...upstreamPrefix(commits, blobAt2)], [], 'szóköz-eltérés → nem azonos, nem marad ki');
});

// 12-11 (mért, #806 j5b2): több main-beolvasztás után a `log --reverse` sorrendjében egy KÉSŐBBI commit nem leszármazottja egy
// korábbinak (párhuzamos ág). Ennek fáján a korábbi commit által hozzáadott fájl hiányzik — a base-ben sincs → null === null, az
// előtag hamisan átnyúlt a saját terv- / végrehajtási commiton, és a kapu „Nincs végrehajtási utasítás” hibát adott.
test('nemlineáris történet: az előtag nem nyúlik át olyan commiton, amelynek nem leszármazottja a következő', () => {
  const base = { 'a.ts': 'v1' };
  // s1 = a main-be squash-olt szelet (lineáris), d1 = saját végrehajtási dok., x1 = egy párhuzamos vonal commitja (d1 nincs a fáján)
  const blobs = { s1: { 'a.ts': 'v1' }, d1: { 'a.ts': 'v1', 'docs/specs/x-vegrehajtas.md': 'v' }, x1: { 'a.ts': 'v1' } };
  const blobAt = (f, sha) => (sha === 'BASE' ? base[f] : blobs[sha][f]) ?? null;
  const commits = [{ sha: 's1', files: ['a.ts'] }, { sha: 'd1', files: ['docs/specs/x-vegrehajtas.md'] }, { sha: 'x1', files: ['a.ts'] }];
  const anc = { s1: [], d1: ['s1'], x1: ['s1'] };
  const isAncestor = (a, b) => anc[b].includes(a);
  assert.deepEqual([...upstreamPrefix(commits, blobAt)], ['s1', 'd1', 'x1'], 'leszármazás-ellenőrzés nélkül a hiba reprodukálva');
  assert.deepEqual([...upstreamPrefix(commits, blobAt, isAncestor)], ['s1', 'x1'], 'a saját végrehajtási commit (d1) vizsgált marad; csak a base-azonos ős-lánc marad ki');
});

// Review #889 (Vercel, Codex): két párhuzamos, külön-külön base-azonos lánc — mindkettő kimarad, nem csak az utolsó.
test('párhuzamos base-azonos láncok: mindkét lánc kimarad (nem csak az utolsó)', () => {
  const base = { 'a.ts': 'v1', 'b.ts': 'v1' };
  const blobs = { s: { 'a.ts': 'v1' }, x: { 'a.ts': 'v1', 'b.ts': 'v1' } };
  const blobAt = (f, sha) => (sha === 'BASE' ? base[f] : blobs[sha][f]) ?? null;
  const commits = [{ sha: 's', files: ['a.ts'] }, { sha: 'x', files: ['a.ts', 'b.ts'] }];
  const isAncestor = () => false; // párhuzamos vonalak: s nem őse x-nek
  assert.deepEqual([...upstreamPrefix(commits, blobAt, isAncestor)].sort(), ['s', 'x']);
});

// Review #889 (Sourcery): az ős a leszármazott UTÁN áll a log-sorrendben (dátum-eltérés) — az ős-lánc így is a kimaradók közé kerül.
test('az ős a leszármazott után áll a sorrendben: a teljes tartományból épül a lánc', () => {
  const base = { 'a.ts': 'v1', 'b.ts': 'v1' };
  const blobs = { child: { 'a.ts': 'v1', 'b.ts': 'v1' } };
  const blobAt = (f, sha) => (sha === 'BASE' ? base[f] : blobs[sha]?.[f]) ?? null;
  const commits = [{ sha: 'child', files: ['a.ts'] }, { sha: 'parent', files: ['b.ts'] }];
  const isAncestor = (a, b) => b === 'child' && a === 'parent';
  assert.deepEqual([...upstreamPrefix(commits, blobAt, isAncestor)].sort(), ['child', 'parent']);
});
