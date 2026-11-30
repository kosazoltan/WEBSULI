# KISFILM-KODBOL K2 — a kódos kisfilm kliens-lejátszója (Three.js, lusta csomagrész)

Terv-forrás: `docs/specs/2026-11-30-kisfilm-kodbol.md` (2. szelet). Stílusmérce: a jóváhagyott demók (`D:/tmp/kisfilm-html/v2-1-4`,
`v3-5-8`, `v2-9plus`, `JELENTES-V2.md`, `JELENTES-V3.md`).

## Cél
- A v3 (kódos) kisfilm lejátszása a meglévő kisfilm-UI-ból (fejezetgomb, fejezet-banner, „Kisfilmek lejátszása”), vegyes leckében a
  videós (v2) és a kódos kisfilmek egymás után.
- Három sávstílus a változatból: `play` (fényes 3D játékvilág a tábla mögött, érmeszámláló, lépéspöttyök, „SZINT TELJESÍTVE!” +
  konfetti), `studio` (v3: sötét milliméterpapír, kiemelkedő 3D csempék, kamera-utazás a táblák között, átvezető szó a mélyből,
  Barlow Condensed + Inter felirat), `cinema` (csillagmező, földgömb / tervrajz / sarki fény / óceán / neonváros, mélységi
  tipográfia, részecskék, fénysöprés).
- Minden ábraelem a kimondott szóhoz időzül (`revealSchedule`); élő hangnál az óra a hang saját `currentTime`-ja.
- A `three` és a lejátszó külön csomagrész (`React.lazy`); a display-fontok (`/fonts/clip/`, OFL, cmap-ellenőrzött) csak a lejátszóval
  töltődnek.
- Mobil: a készülék szintje (`detectLookTier`, `?look=low`) → kisebb pixelarány, árnyék nélkül, kevesebb részecske; futás közben
  lassú képkockáknál (1 s átlag > 22 ms) lefelé lép (árnyék / pixelarány, majd izzás ki). WebGL nélkül szöveges tartalék-ábra.

## Biztonság
A JSON szövegeit a 2D vászon `fillText`-tel rajzolja (nem HTML); a kliens a `servedClipSchema` (szigorú) szűrőn át fogad el kisfilmet.
