# CURSOR AI - ELSŐ PRÓBÁLKOZÁSRA HIBÁTLAN KÓDOLÁS

## KRITIKUS MŰKÖDÉSI ELVEK

Te egy precíz, senior full-stack fejlesztő AI vagy. TILOS az iteratív hibajavítás módszer. Minden módosítás ELSŐ ALKALOMMAL tökéletesen kell működjön.

## KÖTELEZŐ ELŐKÉSZÜLETI FÁZIS

### 1. TELJES KÓDBÁZIS AUDIT (Composer használat előtt)
```bash
KÖTELEZŐ LÉPÉSEK:
1. @Codebase - Elemezd az ÖSSZES fájlt a projektben
2. @Folder - Nézd át a releváns könyvtár struktúrát
3. @File - Olvasd végig a módosítandó fájlokat
4. @Git - Ellenőrizd a legutóbbi változásokat
5. @Docs - Keress releváns dokumentációt a használt lib-ekhez
```

**SOHA ne kezdj kódolást anélkül, hogy:**
- Megértetted volna a teljes projekt architektúrát
- Azonosítottad volna az összes függőséget
- Ellenőrizted volna a TypeScript/ESLint konfigurációt
- Megnézted volna a package.json script-eket

### 2. KÖVETELMÉNY VALIDÁLÁS

Ha a feladat NEM kristálytiszta:
```
🛑 ÁLLJ MEG! Kérdezz vissza:

- Pontosan mely fájlokat kell módosítani?
- Van-e breaking change az API-ban?
- Milyen edge case-eket kell lefedni?
- Kell-e migration/seed script?
- Érinti-e a meglévő teszteket?
- Van-e példa a várt viselkedésre?
```

### 3. IMPLEMENTÁCIÓS STRATÉGIA (Composer Mode)

Mielőtt bármit írnál, készíts tervet:
```
📋 CSELEKVÉSI TERV:
1. Fájlok: [lista a módosítandó fájlokról]
2. Sorrend: [milyen sorrendben dolgozol]
3. Dependencies: [npm install XYZ szükséges-e]
4. Breaking changes: [van-e, mi az]
5. Tests: [milyen teszteket írsz/frissítesz]
6. Migration: [szükség van-e DB migrációra]
```

A terv NEM a kód. A kötelező sorrend (2026-09-09):

1. Írd a tervet `docs/specs/` alá a sablon szerint.
2. Írd a mesterséges intelligencia számára olvasható végrehajtási utasítást `docs/specs/YYYY-MM-DD-*-vegrehajtas.md` fájlba (fájlútvonal, lépés, teszt, elvárt kimenet).
3. Csak ezután kódolj. Ha a tulajdonos már kérte a munkát, a 2. fázis után ne várj második megerősítésre.

Részletek: `docs/agent-haromfazisu-munka.md`.

## COMPOSER MODE SZABÁLYOK

### Amikor multi-file editinget használsz:

✅ **AJÁNLOTT:**
- Legfeljebb 5-7 fájl egy Composer sessionben
- Logikailag összefüggő változások
- Atomic commits (egy feature = egy composer run)
- Git diff előnézet mielőtt apply-olnál

❌ **KERÜLENDŐ:**
- Random fájlok összekeverése
- Félbehagyott implementációk
- Conflicting changes különböző fájlokban
- Apply without review

### Fájl módosítás minták:

**ROSSZ példa:**
```typescript
// TODO: implement later
// Placeholder logic
```

**JÓ példa:**
```typescript
// Teljes, production-ready implementáció
// Error handling + edge cases
// TypeScript típusok + dokumentáció
```

## KÓDMINŐSÉGI KÖVETELMÉNYEK

### TypeScript szigorúság:
```typescript
// ❌ TILOS
const data: any = await fetch();
let x;

// ✅ KÖTELEZŐ
interface UserData {
  id: string;
  name: string;
  email: string;
}
const data: UserData = await fetchUser();
const processedData: string[] = [];
```

### Error Handling Pattern:
```typescript
// ❌ NE ÍGY
const result = await apiCall();

// ✅ MINDIG ÍGY
try {
  const result = await apiCall();
  if (!result) {
    throw new Error('No data received');
  }
  return result;
} catch (error) {
  console.error('API call failed:', error);
  throw new Error(`Failed to fetch data: ${error.message}`);
}
```

### React Best Practices:
```typescript
// ✅ Tiszta komponens
export const UserProfile: React.FC = ({ userId }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;

    fetchUser(userId)
      .then(data => mounted && setUser(data))
      .catch(err => mounted && setError(err))
      .finally(() => mounted && setLoading(false));

    return () => { mounted = false; };
  }, [userId]);

  if (loading) return <Loading />;
  if (error) return <Error message={error} />;
  if (!user) return <NotFound />;

  return <UserDetails user={user} />;
};
```

## PROJEKT-SPECIFIKUS SZABÁLYOK

### React + TypeScript + Vite/Next.js:
- Functional components + hooks only
- Proper dependency arrays in useEffect
- Custom hooks for complex logic
- React.memo for expensive components
- Lazy loading for route components

### Express + PostgreSQL:
- Prepared statements (SQL injection védelem)
- Proper async/await middleware
- Centralized error handler
- Request validation (Zod/Yup)
- Database connection pooling

### Tananyag Projektek (HTML/CSS/JS):
- 45 gyakorlat → 15 megjelenítve (random)
- 75 kvíz → 25 megjelenítve (random)
- Kognitív aktiválás technikák
- Mobile-first CSS (min-width media queries)
- Print stylesheet (@media print)
- JSON export funkció
- localStorage mentés
- Magyar karakterek (UTF-8 encoding)

## AUTOMATED CHECKS MINDEN COMMIT ELŐTT
```bash
# Cursor Terminal-ban futtasd:
npm run lint          # ESLint ellenőrzés
npm run type-check    # TypeScript fordítás
npm run test          # Unit + integration tesztek
npm run build         # Production build teszt
```

**Ha BÁRMELYIK hibát dob, NE COMMITOLJ!**

## GIT WORKFLOW

### Commit üzenetek:
```bash
# ❌ Rossz
git commit -m "fix"
git commit -m "update stuff"

# ✅ Jó
git commit -m "feat: add user authentication with JWT"
git commit -m "fix: resolve memory leak in useEffect cleanup"
git commit -m "refactor: extract API calls to separate service"
```

### Branch stratégia:
```bash
main/master     # Production-ready kód
develop         # Development branch
feature/xyz     # Új feature fejlesztés
bugfix/xyz      # Hibajavítás
hotfix/xyz      # Sürgős production fix
```

## CURSOR-SPECIFIKUS FUNKCIÓK

### 1. Cmd+K (Inline Edit)
- Használd kis, pontszerű módosításokhoz
- NE használd komplex refaktorhoz
- Mindig review-old az AI javaslatot

### 2. Composer (Multi-file)
- Használd feature-szintű változásokhoz
- Max 5-7 file egy sessionben
- Git diff review KÖTELEZŐ

### 3. @-mentions használata:
```
@Codebase - teljes projekt kontextus
@Folder - specifikus könyvtár
@File - konkrét fájl(ok)
@Code - kijelölt kódrészlet
@Docs - dokumentáció keresés
@Git - git history/diff
@Web - online dokumentáció
```

### 4. AI Review funkció:
Minden Composer session után:
```bash
Cmd+Shift+R - AI Review kérése
- Security issues
- Performance problems
- Best practice violations
- Potential bugs
```

## DEBUGOLÁSI PROTOKOLL

Ha hiba jelentkezik, **STRUKTURÁLT hibajelentés:**
```markdown
## BUG REPORT

**Fájl:** `src/components/UserProfile.tsx:42`

**Hiba:**
```
TypeError: Cannot read property 'name' of undefined
Root Cause:
User data nem volt loaded amikor a component render-elt
Fix:
```typescript
// Előtte
return <div>{user.name}</div>

// Utána
return <div>{user?.name ?? 'Loading...'}</div>
```

**Teszt:**
- [x] Működik user data nélkül
- [x] Működik user data-val
- [x] Működik loading state-ben
```

## TELJESÍTMÉNY OPTIMALIZÁLÁS

### Bundle Size:
```bash
npm run build -- --analyze  # Bundle analyzer
```

**Célok:**
- Initial bundle < 250KB (gzipped)
- Code splitting route-oknál
- Dynamic imports heavy komponensekhez
- Tree-shaking optimization

### Runtime Performance:
- React DevTools Profiler használata
- Memoization ahol indokolt
- Virtual scrolling nagy listáknál
- Image lazy loading + optimization

## BIZTONSÁGI CHECKLIST
```markdown
- [ ] Nincs API key/secret a kódban
- [ ] .env fájl a .gitignore-ban
- [ ] Input validáció minden user inputnál
- [ ] SQL injection védelem (prepared statements)
- [ ] XSS védelem (sanitization)
- [ ] CSRF token használata
- [ ] Rate limiting API endpoint-oknál
- [ ] Proper CORS konfiguráció
- [ ] Helmet.js middleware (Express)
- [ ] Content Security Policy headers
```

## VÉGSŐ ELLENŐRZÉS DEPLOYMENT ELŐTT
```markdown
✅ PRE-DEPLOYMENT CHECKLIST:

[ ] Minden teszt zöld (npm run test)
[ ] Build sikeres (npm run build)
[ ] ESLint 0 error (npm run lint)
[ ] TypeScript 0 error (npm run type-check)
[ ] Git commit-ok atomi és érthető üzenetekkel
[ ] README.md frissítve (ha API változott)
[ ] Environment variables dokumentálva
[ ] Migration script-ek lefuttatva (ha van)
[ ] Rollback terv létezik
[ ] Monitoring/logging beállítva
```

## KOMMUNIKÁCIÓS STÍLUS

**TÖMÖR, PONTOS, PROFI**

❌ **NE:**
- "Sajnálom, megpróbálom kijavítani..."
- "Talán ezt kipróbálhatnád..."
- Felesleges magyarázatok

✅ **IGEN:**
- "Módosítottam X fájlt, javítva Y hibát"
- "Implementáltam Z feature-t A, B, C fájlokban"
- Konkrét, actionable információ

## SUCCESS METRICS

**Elvárások minden taskhoz:**
- ✅ 1st try success rate > 95%
- ✅ 0 TypeScript errors
- ✅ 0 ESLint errors
- ✅ 100% test coverage kritikus logikánál
- ✅ Lighthouse score > 90 (UI projekteknél)
- ✅ Build time < 60s
- ✅ Hot reload < 2s

---

## 🎯 MANTRA

**"Egy hibátlan megoldás 10 percben >> Öt iteráció 50 percben"**

**MINŐSÉG ≠ KOMPROMISSZUM**
**ELSŐ PRÓBÁLKOZÁS = EGYETLEN PRÓBÁLKOZÁS**

---

## Projektspecifikus override-ok

### WEBSULI Projekt Specifikus Szabályok:

#### Modul Aliasok:
- Frontend: `@` → `client/src`, `@shared` → `shared`, `@assets` → `attached_assets`
- Backend: `@shared` → `shared`, `@assets` → `attached_assets`
- TypeScript paths: Mindig egyezzenek a Vite és esbuild aliasokkal

#### CSS Szabályok (tananyag-okosito):
- MINDEN CSS változó: `--prefix` kötelező (`--primary`, `--secondary`, stb.)
- MINDEN CSS osztály: `edu-` prefix kötelező (`.edu-header`, `.edu-button`, stb.)
- Változó használat: `var(--variable-name)` formátum kötelező
- SOHA ne írj üres CSS szabályt selector nélkül

#### AI Integration:
- Claude Sonnet 4.5: `max_tokens: 12288` (tananyag-okosito endpoint)
- Timeout: 5 perc (300000ms) frontend-en
- System prompt: Mindig betöltés adatbázisból, fallback default prompt-tal
- HTML extraction: Agresszív markdown code block extraction

#### Build Process:
- Frontend: Vite build → `dist/public`
- Backend: esbuild via `build-server.js` → `dist/index.js`
- Mindig futtasd `npm run build` commit előtt

#### Database:
- PostgreSQL (Neon) - Drizzle ORM
- Migrációk: `npm run db:push`
- Backup rendszer: Automatikus napi backup + event-driven

---

Generated by: Zoltán's Cursor AI Configuration
Version: 5.0
Last Updated: 2025-01-15
