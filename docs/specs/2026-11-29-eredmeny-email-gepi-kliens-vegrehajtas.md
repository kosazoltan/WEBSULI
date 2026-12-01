# Végrehajtás: gépi kliens eredménybeküldése levél nélkül

Terv: `docs/specs/2026-11-29-eredmeny-email-gepi-kliens.md`

1. RED: `tests/lesson-result-email-partial-db.integration.ts` — HeadlessChrome végleges, `X-Websuli-QA` pillanatkép + végleges.
2. Kód: `server/lesson-result-email.ts` — korai `automated` válasz a beküldési úton (UA vagy QA-fejléc); a #700 pillanatkép-
   ága ebbe olvad.
3. Skill: `websuli-kapulanc/references/elo-kepernyo-qa.md` — `X-Websuli-QA: 1` az élő futásokban.
4. Lánc, merge, deploy, élő próba (gépi UA-val `automated: true`).
