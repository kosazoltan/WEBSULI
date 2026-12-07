---
id: procedural_development_20261207_html_szovegcsere
type: procedural
domain: development
created: 2026-12-07
source: docs/specs/2026-12-07-html-szovegcsere-eszkoz.md
tags: [content-fix, legacy-html, html_files, szovegcsere, accent-fix, 0-usd]
project: websuli
---

# Régi HTML-anyag szövegcseréje (0 USD, modellhívás nélkül)

- Mikor: a tananyag CSAK `html_files.content`-ben él (nincs `lessons` sor), és a magyar szöveg hibás (pl. ékezet nélküli).
  A Stúdió-leckék szövegét NEM ez írja (`apply-text-fix.mts` / `applyStructuredImprovement`).
- Miért külön út: a régi HTML általános író útja (`applyImprovedFileToOriginal`) `verifyLessonMethodHtml`-lel kapuz, amin a
  régi anyagok szerkezetileg buknak; a kapu megkerülése tilos. Ez az út csak szövegliterált cserélhet.
- Eszköz (`source/`): `npx tsx scripts/content-fix/apply-html-text-fix.mts <fixes.json> [<admin-id>] --dry` → diff, írás nélkül;
  éles: `bash D:/tmp/withlivedb.sh env PGOPTIONS='-c default_transaction_read_only=off' npx.cmd tsx
  scripts/content-fix/apply-html-text-fix.mts <fixes.json> <admin-id> --backup-dir <dir>`.
- Bemenet: `[{fileId, find, replace, label?}]`. Minden `find` pontosan egyszer forduljon elő (kontextussal tedd egyedivé,
  átfedés nélkül); csak szövegcsomópont / attribútumérték / script-sztringliterál változhat; a DOM-aláírás azonos marad.
- Írás: `storage.applyHtmlTextFix` (sor-zár, tartalom-hash = a száraz futásé, mentés `material_improvement_backups`-ba,
  visszaolvasás). Helyi mentés + naplósor: `<backup-dir>/apply-html-text-fix.log`.
- Csapda: a D:/tmp-be mentett pillanatkép CRLF lehet, az élő tartalom LF — a find-listát az élőn igazold (`--dry`).
