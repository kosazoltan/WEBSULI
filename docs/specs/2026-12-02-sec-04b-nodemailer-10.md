# SEC-04b-2 — nodemailer 9 → 10 (cím-allowlist megkerülés, DNS-gyorsítótár) (2026-12-02)

Szülő: SEC-04b (BIZTONSAGI-AUDIT, `docs/security/2026-12-02-biztonsagi-audit.md`, SEC-04 maradéka).

## Probléma (mért)
`npm audit --omit=dev` (2026-12-02): `nodemailer@9.1.1` **magas** (összesített) — „Nested structured recipient arrays
bypass the …” (`<10.0.2`), „Process-global DNS cache reuses TLS servername” (`>=5.0.0 <10.0.2`), „Quoted local-part …”.
Javítás csak a 10.x főverzióban (`fixAvailable: nodemailer@10.6.2, isSemVerMajor`).

Használat: egyetlen hely, `server/lib/error-mailer.ts` (`nodemailer.createTransport({ service: "gmail", auth })` →
`sendMail`) — a hibajelentő levél. A címzett / feladó env-ből jön, a tárgy és a törzs a hibaüzenetből (szanitizálva).

## Döntés
- `nodemailer` `^9.0.6` → `^10.6.2`. A 10.0.0 törő változásai (changelog): Node.js ≥ 20 (nálunk `engines.node = 24.x`),
  TypeScript-re írt ESM + CJS build, saját típusokkal. A `createTransport` / `sendMail` / `service: "gmail"` API változatlan.
- A `@types/nodemailer` (devDependency) eltávolítva: a 10.x saját `.d.ts`-t szállít; a kettő együtt ütköző típust adna.
- Őr-teszt (`tests/sec-04b-nodemailer.test.ts`): a lockfájlban a nodemailer ≥ 10.6.2, és egy hálózat nélküli
  `streamTransport` küldés (ugyanaz a default import, mint az `error-mailer.ts`-ben) a tárgyat / címzettet helyesen
  állítja össze; a `service: "gmail"` jól ismert szolgáltatás továbbra is `smtp.gmail.com`-ra old fel.

## Elfogadás
- `npm audit --omit=dev`: a nodemailer tétel eltűnik.
- tsc 0, check:test 0, az őr-teszt és a levélküldő tesztek zöldek, a saját `npm ci`-s `node_modules`-szal.
