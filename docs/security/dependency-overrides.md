# npm felülírás-leltár (overrides / resolutions)

Útmutató: [`FUGGOSEG-BIZTONSAGI-UTMUTATO.md`](FUGGOSEG-BIZTONSAGI-UTMUTATO.md) 1. és 2.2 pont. A `package.json`-ban nincs komment,
ezért minden rögzítés oka, CVE-je és megszüntetési feltétele itt áll. Gépi ellenőrzés: `npm run security:overrides`
(`scripts/security/overrides-audit.mjs`, a `gate:full` `overrides` jobja) — FAIL, ha egy rögzítés hiányzik innen, árva (nincs
a lockban), vagy a lockban egy szülő kért alsó határa alá / régebbi főverzióra húz; WARN a pontos (`1.2.3`) rögzítésre és a
szülő tartományán túli felfelé rögzítésre. Keretrendszer- vagy szülőcsomag-emelés után kötelező lefuttatni.

Gyökér `package.json`: nincs `overrides` / `resolutions`. Minden rögzítés a `source/package.json`-ban van.
Mérés: 2026-12-03, OSV-lekérdezés a szülő által egyébként hozott verzióra; a rögzített verzióra 0 OSV-találat.

| Csomag | Rögzítés | Miért (CVE / GHSA) — szülő | Megszüntethető, ha |
|---|---|---|---|
| `axios` | `1.23.0` | A `google-tts-api@2.0.2` `axios ^0.21.0`-t kér; a 0.21.4-re 23 OSV-tétel, köztük HIGH: CVE-2025-27152 (GHSA-jr5f-v2jv-69x6), CVE-2026-25639 (GHSA-43fc-jf86-j433), CVE-2026-44495 (GHSA-3g43-6gmg-66jw) … Felfelé rögzítés (0.21 → 1.x), 05212d7d. 2026-12-26: `1.20.0` → `1.23.0`, mert az 1.21.1-ig terjedő változatokra GHSA-6746-99mh-37fc és GHSA-26pv-57r2-4g6r (HIGH) érkezett. Pontos pin: újabb 1.x javítókiadást visszatart — WARN. | a `google-tts-api` kiváltva / ≥ 1.x axiost kér; addig `^1.20.0`-ra lazítható (külön PR, lock-ellenőrzéssel) |
| `underscore` | `^1.13.8` | `mammoth` / `lop` / `duck` `^1.13.1`; az 1.13.7-re CVE-2026-27601 (GHSA-qpx9-hpmf-5gmw, HIGH). 5b55fe0a. | a szülők alsó határa ≥ 1.13.8 (ma `^1.13.1`) — akkor törölhető |
| `uuid` | `^11.1.1` | A `svix` `uuid ^10.0.0`-t kér; a 10.0.0-ra CVE-2026-41907 / CVE-2026-41988 (GHSA-w5hq-g745-h8pq, MODERATE). Felfelé rögzítés (10 → 11). 5b55fe0a. | a `svix` ≥ 11.1.1-es uuid-ot hoz |
| `@xmldom/xmldom` | `^0.9.8` | A `mammoth` `^0.8.6`-ot kér; a 0.8.11-re 15 OSV-tétel, többségük HIGH (pl. CVE-2026-34601 GHSA-wh4c-j3r5-mjhp, CVE-2026-41672 GHSA-j759-j44w-7fr8). Felfelé rögzítés (0.8 → 0.9); a gyökér `dependencies` is `^0.9.8`. 5b55fe0a, 075f7506. | a `mammoth` ≥ 0.9.8-at kér |
| `minimatch` | `readdir-glob > minimatch: ^11.0.13` | A #903 óta a `readdir-glob@3.0.0` által kért `^10.2.2` helyett a beágyazott példány `11.0.13`. A 2026-12-03-i mérés erre a későbbi rögzítésre nem vonatkozik. | ha a szülő már legalább a javított verziót kéri, és a lock újraellenőrzése sikeres |
| `ws` | `engine.io-client > ws: ^8.23.1` | Az `engine.io-client` `ws ~8.21.0`-t kér; a 8.21.3-ra CVE-2026-140009 (GHSA-37g9-w4hg-h9qr, HIGH, pong DoS). #793 (SEC-04b-1). | az `engine.io-client` ≥ 8.23.1-es ws-t enged |

## Törölt rögzítések

| Csomag | Rögzítés | Miért törölve |
|---|---|---|
| tar | `^7.5.22` | 2026-12-03: a #813 (PDF-néző-csere) óta nincs `tar` a lockban (a `@mapbox/node-pre-gyp` / canvas lánc megszűnt) — árva rögzítés, `overrides-audit` FAIL. |
