# FP-TELEMETRIA-KI — a FingerprintJS statisztika-kérésének kikapcsolása (P-017)

## Háttér (élő QA-kör, 2026-11-29)

A mobil PDF-oldalon a Playwright konzolhibát és egy 503-as kérést rögzített:
`GET https://m1.openfpcdn.io/fingerprintjs/v5.0.1/npm-monitoring → 503`. Ez a `@fingerprintjs/fingerprintjs`
`load()` függvényének alapértelmezett „telepítési statisztika” kérése (a betöltések ~0,1%-ában, mintavételezve).
A WebSuli-nak nem kell: harmadik félhez menő, a tanulónak láthatatlan kérés, és ha a végpont hibázik, a böngésző
konzolhibát ír (zaj az élő QA-ban és a hibafigyelésben).

## Cél

A FingerprintJS ne küldjön harmadik félnek statisztika-kérést; az élő oldalakon emiatt ne legyen konzolhiba.

## Nem cél

- Az ujjlenyomat (visitorId) számításának, gyorsítótárának vagy a FingerprintJS cseréjének változtatása.
- Más harmadik fél kéréseinek (pl. analitika) átnézése.

## Érintett fájlok

`source/client/src/lib/fingerprintCache.ts`, új `source/tests/fingerprint-load-options.test.ts`.

## Edge case-ek

- Hívó módosítaná az exportált opciót → az objektum fagyasztott (`Object.freeze`), típusa `Readonly`.
- Könyvtárfrissítés megszünteti / megkerüli a `monitoring` opciót → az F2 viselkedési teszt bukik.
- A könyvtár 0,1%-os mintavétele → a teszt a `Math.random`-ot rögzíti, hogy a mintavett ág fusson.

## Döntés

- `client/src/lib/fingerprintCache.ts`: `FingerprintJS.load(FP_LOAD_OPTIONS)`, ahol `FP_LOAD_OPTIONS = { monitoring: false }`.
  A v5 típusdefiníciója a `monitoring` mezőt nem hirdeti, de a könyvtár kódja olvassa (`options.monitoring ?? true`) —
  ezért a konstans saját, bővített típust kap (nincs `any`).
- Az azonosító (visitorId) számítása nem változik: a `monitoring` csak a statisztika-kérést kapcsolja.

## Elfogadás (EARS)

- F1: `FP_LOAD_OPTIONS.monitoring === false`, az objektum fagyasztott, és a `getFingerprint` ezzel hívja a `load`-ot.
- F2: AMIKOR a telepített könyvtár `load(FP_LOAD_OPTIONS)`-szal fut (mintavett ágon), AKKOR nem nyit `npm-monitoring`
  kérést; alapértelmezett opciókkal (kontroll) igen — viselkedési teszt XMLHttpRequest-kémmel (review #690).
- F3: beolvadás után az élő kliens-bundle-ben a `load` hívás `monitoring:!1`-gyel fut, és a nyilvános oldalakon nincs
  `openfpcdn.io` kérés (Playwright).
