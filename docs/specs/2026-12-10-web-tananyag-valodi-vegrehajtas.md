# WEB-TANANYAG-VALODI — végrehajtás

Terv: docs/specs/2026-12-10-web-tananyag-valodi.md

1. RED: `source/tests/web-tananyag-valodi.test.ts` — osztályozás (R1), gyűjtési döntés (R2), átadás-szűrés (R2), gyűjtő prompt
   (R3), gyártási utasítás (R4), narráció (R5).
2. Kód: `server/studio/web-teaching-review.ts` (`classifyTeachingSource`, `fetchedTeachingSources` szűrés + meta-szám),
   `web-research-agent.ts` (prompt, `decideWebResearchGatherResult` meta-ág), `web-research-runner.ts` (meta-szám, narráció
   helyett állapot), `web-gather-gpt.ts` (`usableSource` szűrés, prompt), `web-studio-handoff.ts` (szűrés, utasítás-előtag).
3. Ellenőrzés: célzott tesztek, a webes út meglévő tesztjei, typecheck, lánc.
