# Terv: FELADAT#31 Q-2 maradék — nem szöveges hook-bemenet kapu-köteles művelettel → DENY (P-045)

Feladat: `FELADAT#31` Q-2 (pótlási terv 7.4, `docs/specs/2026-11-19-websuli-potlasok-terv.md`; P-045 hook-szelet 1).
Méret: S.

## Mérés (2026-12-02, origin/main b3ae28dd, `D:/tmp/rev-q2-probe.mjs`)

A négy PreToolUse hookot nyolc élesetre futtattuk (döntés + idő):

| Eset (Q-2 tétel) | check-quality-gates | check-audit-ok |
|---|---|---|
| #158 `tool_input` szöveg (`"git push origin HEAD"`), nem objektum | **ALLOW** | **ALLOW** |
| #160 `command` nem szöveg (`["git","push"]`) | **ALLOW** | DENY |
| #176 escape-elt bemenet | DENY | DENY |
| érvénytelen JSON | DENY | DENY |
| #159 ismeretlen eszköz | DENY | (nem push-eszköz, enged) |
| #174 nem WEBSULI cwd + láncolt | DENY | (enged) |
| #179 100 000 karakteres parancs | DENY, 175 ms | DENY, 123 ms |
| #179 100 000 idézőjel | DENY, 208 ms | DENY, 133 ms |

A `check-destructive` és az `enforce-repo-rules` szándékosan FAIL-OPEN (nem kapu-hookok) — nem tárgya a szeletnek.
#180 (`TEST_CAP_MS` exportálva) a mainen van; #179 (1 s alatti döntés) teljesül.

Valódi hiány: a `check-quality-gates.mjs` `main()`-je érvényes JSON-nál, ha `tool_input.command` nem szöveg, feltétel nélkül
enged (`process.exit(0)`); a `check-audit-ok.mjs` objektum-payloadnál a nem objektum `tool_input`-ot üres parancsnak veszi.
EARS (Q-2): WHEN a hook-bemenet érvénytelen alakú THEN kapu-köteles parancsra DENY.

## Megoldás

- `check-quality-gates.mjs`: ha `tool_input.command` nem szöveg, a nyers stdin-szövegre fut a meglévő `detectGated()`; kapu-köteles
  szövegnél DENY (ugyanaz az üzenet, mint az értelmezhetetlen bemenetnél), különben enged.
- `check-audit-ok.mjs`: Bash/PowerShell eszköznél, ha `tool_input.command` nem szöveg, a nyers szövegre `isPushCommand()`;
  push-szövegnél DENY.
- Nem kapu-köteles, nem szöveges bemenet továbbra is enged (különben minden eszközhívás megállna).

## Ellenőrzés

- RED: `scripts/qa/hooks/hook-failure.test.mjs` új esetei (szöveg `tool_input`, tömb `command`) a javítás előtt buknak.
- `node --test scripts/qa/hooks/*.test.mjs`, eslint a változott fájlokra, preflight.
