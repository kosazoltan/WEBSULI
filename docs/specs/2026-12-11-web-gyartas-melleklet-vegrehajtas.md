# WEB-GYARTAS-MELLEKLET — végrehajtás

Terv: docs/specs/2026-12-11-web-gyartas-melleklet.md

1. RED: `source/tests/web-research-attachments.test.ts` — séma (A5), keresési kérés (A1, A3), átadás a Stúdiónak (A2, A4),
   a Claude-keresés kép- / dokumentumblokkjai, a panel bekötése (forrásszöveg-ellenőrzés).
2. Kód:
   - `shared/web-research-attachments.ts` (új): séma, `searchMessageOf`, `attachmentFilesForStudio`, `attachmentImageBlocks`.
   - `server/studio/web-research-agent.ts`: `webResearchChatSchema` + `attachments`.
   - `server/studio/web-studio-handoff.ts`: keresés a bővített kéréssel, `deps.fetchLinks`, fájlok a `files` elején, utasítás.
   - `server/studio/web-research-runner.ts`: a Claude-keresés első felhasználói üzenete kép- / dokumentumblokkokkal;
     `fetchAttachmentLinks` (safe-fetch).
   - `server/studio/web-research-routes.ts`: `fetchLinks` bekötése.
   - `client/src/components/studio/WebResearchAgentPanel.tsx`: fájl- és linkmező, a kérés `attachments` mezője.
3. Ellenőrzés: célzott tesztek + a webes út meglévő tesztjei (`web-studio-handoff`, `web-research-*`), typecheck, lint, lánc.

A #907 átvételekor a közös fájlkiválasztást a Responses és az Anthropic kéréshez is használjuk. Az Astra mentési kulcsába a mellékletek SHA-256 lenyomata kerül. Helyi teszttel ellenőrizzük mindkét kérésalakot, a megváltozott fájl felismerését és a letöltések kötegenkénti összkeretét.
