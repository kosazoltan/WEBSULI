// docs/specs/2026-12-28-auto-csapdakereses.md K1–K6: önműködő csapdakeresés hibánál és tömörítés után.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { failureOf, fileTraps, headline, loadTraps, openErrors, readJournal, redact, respond, search } from './trap-search.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const SCRIPT = fileURLToPath(new URL('./trap-search.mjs', import.meta.url));
const NOW = Date.parse('2026-12-29T10:00:00Z');
const put = (root, rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
function project() {
  const root = mkdtempSync(join(tmpdir(), 'csapda-'));
  put(root, '.hermes/projekt/TRAP.md', [
    '| dátum | tünet | gyökérok | megoldás | forrás/commit | skill |', '| --- | --- | --- | --- | --- | --- |',
    '| 2026-12-28T08:00:00.000Z | A zebracsík-fordító ZebraError hibával leáll | rossz csíkszélesség | állítsd be a csikszelesseg értéket | x | nincs |',
    ...Array.from({ length: 40 }, (_, i) => `| 2026-11-01T08:00:00.000Z | mellékes eset szam${i}x | egyéb ok${i}y | teendő${i}z | x | nincs |`), ''].join('\n'));
  put(root, 'docs/archiv/agent-csapdak-reszletek.md', '# x\n\n## C-07 — Pingvinszállító elakad (2026-11-03)\n- **Tünet:** a pingvinszallito `IceTimeout` üzenettel megáll.\n- **Gyökérok:** olvadó jég.\n- **Megelőzés:** hűtsd le a raktárat.\n');
  put(root, 'kanban/experience.d/k.yaml', 'cards:\n  - id: "k1"\n    status: rule\n    date: "2026-12-01"\n    observed: "A teknosindito TurtleLock miatt vár"\n    fix: "oldd fel a zárat"\n    rule: "indítás előtt zárellenőrzés"\n');
  return root;
}
const fail = (error, command = 'npm test', extra = {}) => ({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command }, error, ...extra });

test('K1: mindhárom helyről betölt, és a hibához illőt adja; idegen hibára nincs találat', () => {
  const root = project(), traps = loadTraps(root);
  assert.equal(traps.length, 43);
  const first = (q) => search(traps, q)[0]?.trap.id;
  assert.equal(first('Exit code 1\nZebraError: zebracsík fordító leállt'), 'TRAP 2026-12-28');
  assert.equal(first('IceTimeout pingvinszállító'), 'C-07');
  assert.equal(first('TurtleLock: teknosindito'), 'kártya k1');
  assert.deepEqual(search(traps, 'KeyError: alma'), []);
  assert.deepEqual(search(traps, 'csak egy közös szó: pingvinszállító'), [], 'egyetlen közös szó kevés');
});

test('K1: a valódi csapdatáblán a mai hibák megtalálják a saját bejegyzésüket, ismétlés nélkül', () => {
  const traps = loadTraps(repoRoot), ids = (q) => search(traps, q).map((h) => `${h.trap.id} ${h.trap.what}`);
  assert.ok(traps.length > 500, `betöltött csapdák: ${traps.length}`);
  assert.match(ids('Author identity unknown\nfatal: unable to auto-detect email address')[0], /identitás/);
  assert.match(ids('Error: You installed esbuild for another platform, @esbuild/win32-arm64 is present')[0], /architektúrára/);
  const own = ids('[pre-push-gate] FAIL nem követett fájl\n?? source/node_modules\nbukó tesztfájl(ok): gitignore-guard.test.ts');
  assert.match(own[0], /gitignore-guard/);
  assert.equal(own.filter((x) => /gitignore-guard/.test(x) && /20 perc/.test(x)).length, 1, 'ugyanaz a csapda egyszer');
});

test('K2: mi számít hibának', () => {
  const ran = (command, stdout) => ({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr: '' } });
  assert.ok(failureOf(fail('Exit code 1\nTypeError: x')));
  // Csővezeték mögött a kilépési kód elvész, a kimenet viszont elárulja a bukást.
  for (const text of ['ok 1 - a\nnot ok 2 - b', '# fail 3', '== pre-push-gate: BUKOTT — javítsd', '  2 failed\n  5 passed', 'src/a.ts(1,2): error TS2322: nem jó']) assert.ok(failureOf(ran('npm test | tail', text)), text);
  assert.ok(failureOf(ran('tail -3 /tmp/gate.log', '== pre-push-gate: BUKOTT')), 'napló olvasása');
  for (const p of [ran('npm test', '# fail 0\n# pass 9'), ran('cat docs/a.md', 'a kapu BUKOTT'), ran('git log', 'fix: BUKOTT teszt'), fail('Exit code 1', 'grep x y'), fail('Exit code 1\ndiff --git a b', 'git diff --exit-code'),
    fail('megszakítva', 'npm test', { is_interrupt: true }), { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {} }]) assert.equal(failureOf(p), null, JSON.stringify(p));
});

test('K3: a találat a teendővel együtt az ügynök elé kerül; találat nélkül a rögzítésre emlékeztet', () => {
  const root = project();
  const hit = respond(fail('Exit code 1\nZebraError: zebracsík fordító'), root, NOW);
  assert.match(hit, /már rögzített hiba[\s\S]*Megoldás: állítsd be a csikszelesseg/);
  assert.match(respond(fail('Exit code 1\nKeyError: alma'), root, NOW), /nincs rögzített csapda\. Új vagy megismételt hibánál/);
  assert.equal(respond(fail('Exit code 1', 'grep a b'), root, NOW), null);
  assert.ok(hit.length < 4000);
});

test('K4: tömörítés után a szabály és a be nem írt hibák visszatérnek; bejegyzés után eltűnnek', () => {
  const root = project(), start = (source) => respond({ hook_event_name: 'SessionStart', source }, root, NOW);
  assert.doesNotMatch(start('startup'), /Még nincs csapdába írva/);
  respond(fail('Exit code 1\nKeyError: alma'), root, NOW - 60_000);
  respond(fail('Exit code 1\nKeyError: alma'), root, NOW - 50_000);
  respond(fail('Exit code 1\nRangeError: korte'), root, NOW - 40_000);
  assert.equal(readJournal(root).length, 2, 'fél órán belüli ismétlés egyszer');
  assert.match(start('compact'), /43 rögzített csapda[\s\S]*Még nincs csapdába írva[\s\S]*RangeError: korte[\s\S]*KeyError: alma[\s\S]*legfrissebb csapdák[\s\S]*zebracsík/);
  assert.equal(openErrors(root, loadTraps(root), NOW + 80 * 3_600_000).length, 0, '72 óra után nem nyaggat');
  put(root, '.hermes/projekt/TRAP.md', `${readFileSync(join(root, '.hermes/projekt/TRAP.md'), 'utf8')}| ${new Date(NOW - 10_000).toISOString()} | KeyError alma | ok | javítás | x | nincs |\n`);
  assert.doesNotMatch(start('compact'), /Még nincs csapdába írva/);
});

test('K5: titok és e-mail-cím nem kerül a naplóba', () => {
  const root = project(), at = '@', key = ['sk', 'live', 'abcdefgh12345678'].join('_'), mail = `valaki${at}pelda.hu`;
  const error = `Exit code 1\nError: postgres://user:jelszo123${at}db.pelda.hu/x STRIPE_SECRET_KEY=${key} ${mail} Bearer abc.def`;
  respond(fail(error, `curl -H "Authorization: Bearer titkos99" --user ${mail}`), root, NOW);
  const saved = readFileSync(join(root, '.gate/hiba-naplo.jsonl'), 'utf8');
  for (const secret of ['jelszo123', key, mail, 'abc.def', 'titkos99']) assert.ok(!saved.includes(secret) && !redact(error).includes(secret), secret);
  assert.match(headline('Exit code 1\nvalami\nTypeError: x is not a function: y'), /^TypeError/);
});

test('K6: valódi folyamatként sem tilt: hibás bemenetre és hiányzó táblára is 0 a kilépési kód', () => {
  const root = project(), empty = mkdtempSync(join(tmpdir(), 'csapda-ures-'));
  const run = (input, dir) => spawnSync(process.execPath, [SCRIPT], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  const ok = run(JSON.stringify(fail('Exit code 1\nZebraError: zebracsík fordító')), root), out = JSON.parse(ok.stdout);
  assert.deepEqual([ok.status, out.hookSpecificOutput.hookEventName, 'permissionDecision' in out.hookSpecificOutput], [0, 'PostToolUseFailure', false]);
  assert.match(out.hookSpecificOutput.additionalContext, /ZebraError/);
  for (const [input, dir] of [['nem json', root], ['', root], [JSON.stringify(fail('Exit code 1\nTypeError: a: b')), empty]]) assert.equal(run(input, dir).status, 0);
  assert.equal(run(JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: 'a' } }), root).stdout, '');
  assert.ok(existsSync(join(root, '.gate/hiba-naplo.jsonl')));
});

// docs/specs/2026-12-29-f25-csapda-inditaskor.md: a keresés a feladat indításakor, szerkesztés előtt és befejezéskor is lefut.
const ask = (prompt) => ({ hook_event_name: 'UserPromptSubmit', prompt, session_id: 's1' });
test('F25-1: a feladat szövegére a tervezés előtt jön a korábbi hiba; idegen feladatra semmi', () => {
  const root = project();
  assert.match(respond(ask('Javítsd a zebracsík fordító csíkszélesség beállítását, hogy rendesen működjön'), root, NOW), /TERVBEN zárd ki[\s\S]*TRAP 2026-12-28[\s\S]*csikszelesseg/);
  assert.equal(respond(ask('Írj egy verset a tavaszról, legyen benne napsütés, patak és madárdal'), root, NOW), null);
  assert.match(respond(ask('Készülő videós kisfilm a leckéhez, server/lesson-clips.ts, napi keret és pótló'), repoRoot, NOW), /kisfilm/);
});

test('F25-2: a „folytasd” a git-ágból és az utolsó commitokból tudja, miről van szó', () => {
  const root = project(), git = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', `user.email=t${'@'}p.hu`, ...a], { cwd: root, stdio: 'ignore' });
  git('init', '-q', '-b', 'javitas/teknosindito'); git('add', '-A'); git('commit', '-q', '-m', 'fix: a TurtleLock feloldása');
  assert.match(respond(ask('folytasd'), root, NOW), /kártya k1/);
  assert.equal(respond(ask('folytasd'), mkdtempSync(join(tmpdir(), 'csapda-nemgit-')), NOW), null);
});

test('F25-3: szerkesztés előtt a fájl csapdái, munkamenetenként egyszer; csapdafájlnál és általános névnél csend', () => {
  const root = project();
  put(root, '.hermes/projekt/TRAP.md', `${readFileSync(join(root, '.hermes/projekt/TRAP.md'), 'utf8')}| 2026-12-20T08:00:00.000Z | a server/zebra-festo.ts kétszer számláz | dupla hívás | egyszeri zár | x | nincs |\n`);
  const edit = (file_path, session_id = 's1') => respond({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path }, session_id }, root, NOW);
  assert.match(edit('/x/source/server/zebra-festo.ts'), /zebra-festo\.ts[\s\S]*egyszeri zár/);
  assert.equal(edit('/x/source/server/zebra-festo.ts'), null, 'másodszor csend');
  assert.ok(edit('C:\\\\x\\\\server\\\\zebra-festo.ts', 's2'), 'új munkamenet, windowsos útvonal');
  for (const f of ['/x/docs/agent-csapdak.md', '/x/index.ts', '/x/nagy-zebra-festo.ts.bak', undefined]) assert.equal(edit(f, 's3'), null, String(f));
  assert.equal(fileTraps(loadTraps(root), '/x/zebra-festo.tsx').length, 0, 'hasonló név nem találat');
});

test('F25-4: be nem írt hibával egyszer visszaküld, rögzítés után és más munkamenetnél nem', () => {
  const root = project(), stop = (extra = {}) => respond({ hook_event_name: 'Stop', session_id: 's1', ...extra }, root, NOW);
  assert.equal(stop(), null);
  respond(fail('Exit code 1\nKeyError: alma', 'npm test', { session_id: 's1' }), root, NOW - 60_000);
  assert.equal(stop({ session_id: 's9' }), null);
  assert.equal(stop({ stop_hook_active: true }), null, 'nem lehet végtelen kör');
  assert.match(stop(), /nincs csapdába írva[\s\S]*KeyError: alma[\s\S]*TRAP\.md/);
  assert.equal(stop(), null, 'ugyanazért csak egyszer');
  respond(fail('Exit code 1\nRangeError: korte', 'npm test', { session_id: 's1' }), root, NOW - 30_000);
  assert.match(stop(), /RangeError/, 'új hibánál újra');
  put(root, '.hermes/projekt/TRAP.md', `${readFileSync(join(root, '.hermes/projekt/TRAP.md'), 'utf8')}| ${new Date(NOW - 1000).toISOString()} | rögzítve | ok | javítás | x | nincs |\n`);
  respond(fail('Exit code 1\nTypeError: szilva: x', 'npm test', { session_id: 's1' }), root, NOW - 5000);
  assert.equal(stop(), null);
});

test('F25-5: folyamatként a Stop visszaküldést ad, a kézi keresés sima szöveget', () => {
  const root = project();
  const run = (args, input = '') => spawnSync(process.execPath, [SCRIPT, ...args], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  run([], JSON.stringify(fail('Exit code 1\nKeyError: alma', 'npm test', { session_id: 's1' })));
  const out = JSON.parse(run([], JSON.stringify({ hook_event_name: 'Stop', session_id: 's1' })).stdout);
  assert.deepEqual([out.decision, /KeyError/.test(out.reason)], ['block', true]);
  assert.match(run(['--feladat', 'zebracsík', 'fordító', 'csíkszélesség', 'javítása', 'és', 'a', 'gyártás']).stdout, /^\[csapdák\] Ilyen feladatnál/);
});
