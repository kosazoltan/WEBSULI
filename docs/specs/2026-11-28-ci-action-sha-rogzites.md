# Terv: CI — a GitHub Actions lépések SHA-ra rögzítve, a CI-workflow jogosultsága szűk (P-050)

## Mért tény (2026-11-28)

- `.github/workflows/*.yml`: 22 `uses:` sor, mind mozgó címkén (`actions/checkout@v4` ×8, `setup-node@v4` ×8,
  `upload-artifact@v4` ×3, `github-script@v7` ×2, `download-artifact@v4` ×1). A címke átírható — ellátásilánc-kockázat.
- A `ci.yml`-ben nincs `permissions:` blokk (a többi workflowban van): a `GITHUB_TOKEN` az alapértelmezett jogot kapja.
  A `ci.yml` nem ír a repóba / PR-ba (nincs `github-script`, `gh pr`, `gh api`).

## Cél

- Minden `uses:` teljes commit-SHA-ra rögzítve, a címke megjegyzésben (`# v4`) — a jelenlegi címke mai SHA-ja, viselkedés nem változik.
- `ci.yml` legfelső szinten `permissions: contents: read`.

## Nem cél

- Főverzió-emelés (pl. checkout v7) — külön szelet.

## Elfogadás

- `rg "uses: [^ ]+@v[0-9]" .github/workflows` üres; `actionlint` hibátlan; a CI zöld.
