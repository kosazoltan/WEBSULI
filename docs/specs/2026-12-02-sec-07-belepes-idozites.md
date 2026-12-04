# SEC-07 — Admin-belépés: állandó idejű jelszó-ellenőrzés (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-07, alacsony).

## Probléma
`server/auth.ts` LocalStrategy: ismeretlen e-mail (vagy jelszó nélküli, Google-os fiók) esetén azonnal „Hibás email vagy
jelszó”, ismert címnél `bcrypt.compare` fut (költség 10 → kb. 50–100 ms). A válaszidőből kitalálható, mely címhez tartozik
jelszavas (admin) fiók, ami a célzott jelszópróbálgatást segíti.

## Döntés
- Új tiszta segéd: `server/lib/password-check.ts` `verifyPassword(password, storedHash, compare)` — ha nincs tárolt hash,
  egy induláskor egyszer, véletlen jelszóból képzett, azonos költségű (10) ál-hash-sel is lefut az összevetés, és `false`-t ad.
- A LocalStrategy ezt hívja; a válasz szövege és a naplózás változatlan.
- A fiókonkénti (e-mail-kulcsú) próbálkozás-korlát nem része e szeletnek (a Google-belépés + admin-engedélylista miatt
  alacsony kockázat; a meglévő IP-korlát marad).

## Elfogadás
- Hiányzó hash esetén is pontosan egy bcrypt-összevetés fut, azonos költségű hash-sel, eredmény `false`.
- Meglévő hash esetén a valódi összevetés eredménye.
