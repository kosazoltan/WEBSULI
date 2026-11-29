# FP-TELEMETRIA-KI — a FingerprintJS statisztika-kérésének kikapcsolása (P-017)

## Háttér (élő QA-kör, 2026-11-29)

A mobil PDF-oldalon a Playwright konzolhibát és egy 503-as kérést rögzített:
`GET https://m1.openfpcdn.io/fingerprintjs/v5.0.1/npm-monitoring → 503`. Ez a `@fingerprintjs/fingerprintjs`
`load()` függvényének alapértelmezett „telepítési statisztika” kérése (a betöltések ~0,1%-ában, mintavételezve).
A WebSuli-nak nem kell: harmadik félhez menő, a tanulónak láthatatlan kérés, és ha a végpont hibázik, a böngésző
konzolhibát ír (zaj az élő QA-ban és a hibafigyelésben).

## Döntés

- `client/src/lib/fingerprintCache.ts`: `FingerprintJS.load(FP_LOAD_OPTIONS)`, ahol `FP_LOAD_OPTIONS = { monitoring: false }`.
  A v5 típusdefiníciója a `monitoring` mezőt nem hirdeti, de a könyvtár kódja olvassa (`options.monitoring ?? true`) —
  ezért a konstans saját, bővített típust kap (nincs `any`).
- Az azonosító (visitorId) számítása nem változik: a `monitoring` csak a statisztika-kérést kapcsolja.

## Elfogadás

- F1: `FP_LOAD_OPTIONS.monitoring === false`, és a `getFingerprint` ezzel hívja a `load`-ot (teszt).
- F2: a telepített könyvtár kódja valóban a `monitoring` opcióra kapuzza az `npm-monitoring` kérést (teszt a
  `node_modules` forrásán — könyvtárfrissítéskor jelez, ha az opció megszűnik).
- F3: élőben a nyilvános oldalakon nincs `openfpcdn.io` kérés (Playwright, beolvadás után).
