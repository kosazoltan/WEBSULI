# gate:merge — a kihagyott (skipped) azonos nevű check nem fedi el a sikerest (MERGE-SKIPPED-CHECK)

## Mért hiba (2026-12-10, #872, kétszer egymás után)

`gate:merge` „kötelező ellenőrzések a jelenlegi fejen | FAIL | Háromfázisú rend: skipped; Lint & Typecheck: skipped”, miközben
a fej `CI` futása (48603342803) `success`. A `CI (docs)` workflow (ci-docs.yml) nem-dokumentum PR-nál UGYANAZOKKAL a
jobnevekkel `skipped` check-runokat hoz létre; a `requiredChecks` azonos névnél a legnagyobb id-jűt veszi, és ha a kihagyott
check-run id-je a nagyobb, a sikeres futást elfedi. A sorrend futásonként véletlen → időszakos, de adott fejre determinisztikus.

## Követelmény

- R1 Azonos nevű check-runok közül a `skipped` csak akkor dönt, ha NINCS nem-kihagyott futás; egyébként a legutóbbi nem-kihagyott
  számít (a GitHub főág-védelme a kihagyott kötelező checket nem tekinti bukásnak).
- R2 Ha minden azonos nevű futás `skipped` → továbbra is probléma (fail-closed, változatlan).
- R3 A legutóbbi nem-kihagyott bukott futás továbbra is FAIL.

## Elfogadás

- `pre-merge-gate.test.mjs`: [success id 1, skipped id 2] → nincs probléma; [skipped] → „skipped”; [success 1, failure 2, skipped 3] → „failure”.
