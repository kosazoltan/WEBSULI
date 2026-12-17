# Függőség-biztonsági útmutató MI-fejlesztőügynököknek

> Tulajdonosi utasítás, 2026-12-03 — szó szerinti másolat. A WEBSULI-beli megvalósítás (kapuk, szkriptek, napi
> szkennelés, SBOM, felülírás-leltár): [`README.md`](README.md).

**Cél:** minden repóban naprakészek és ismert sebezhetőségtől mentesek legyenek a függőségek, és ez gépi bizonyítékkal igazolható legyen.
**Hatókör:** minden ügynök **kizárólag a saját repójában** dolgozik. Másik repó, közös fájl, szervezeti vagy fiókbeállítás nem módosítható; ha ott hibát lát, csak jelenti.
**Nyelv:** a tulajdonosnak szóló jelentések magyarul készülnek.

---

## 0. Alapelvek (nem alku tárgya)

1. **Az ügynök állítása nem bizonyíték.** Bizonyíték a szkenner kimenete (exit kód, találatszám), a feloldott függőségfa és a zöld tesztfutás.
2. **Csak a saját repó.** Ha a hiba egy közös csomagban vagy egy másik repóban van, a jelentés így szól: „repó X, csomag Y, CVE Z, javított verzió V”.
3. **A tesztet tilos átírni a zöldért.** Ha egy verzióemelés után teszt bukik, a kódot kell igazítani, vagy a verziót kell visszafogni. A tesztet gyengíteni, törölni vagy kihagyni tilos.
4. **Allowlist helyett valódi javítás.** Egy CVE-t csak akkor szabad elnyomni (`.trivyignore`, `audit-ci` allowlist, `osv-scanner` ignore), ha **nincs** javított verzió. Ekkor kötelező a lejárati dátum és az indoklás.
5. **Titok nem kerülhet kódba, naplóba, chatbe vagy commitba.** A tokenek (registry, GitHub) csak környezeti változóból jöhetnek.
6. **Kicsi, önálló PR.** A biztonsági verzióemelés külön PR legyen, ne keveredjen funkcióval vagy refaktorral.

---

## 1. A tipikus kritikus találatok és a mögöttük álló hibaosztály

Egy friss backend-audit (Java / Spring Boot / Maven) jellemző találatai. Más ökoszisztémában ugyanezek a mintázatok jönnek elő más nevekkel.

| Csomag | Súlyosság | Hibaosztály | Javított vonal |
|---|---|---|---|
| `io.netty:netty-handler` | CRITICAL | Hálózati réteg, SNI-útválasztás megkerülése | 4.2.17+ |
| `com.fasterxml.jackson.core:jackson-core` / `jackson-databind` | HIGH | JSON-feldolgozás (DoS / deszerializáció) | 2.21.7+ / 2.21.6+ |
| `org.springframework:spring-webmvc` | HIGH | Webréteg (nézet-renderelés, RCE-kockázat) | 7.0.9+ |
| `com.google.guava:guava` | HIGH | **Tranzitív** függőség egy kliens-SDK alatt, régi verzióval | 33.7.2-jre+ |

### A legfontosabb tanulság: az elavult „CVE-javító” rögzítés maga lesz a sebezhetőség

Mind a négy találatnak ugyanaz volt a gyökere:

- **Elavult verzió-felülírás.** Egy korábbi CVE-javítás rögzítette a verziót (Maven property, `resolutions`, `overrides`, `constraints`). Amikor a keretrendszer BOM-ja / szülő csomagja újabbra lépett, **a régi rögzítés lefelé húzta a verziót**, a BOM értéke alá. A „javítás” így új, már ismert sebezhetőséget hozott be.
- **Elfelejtett tranzitív függőség.** Egy SDK régi tranzitív függőséget hozott. Mivel közvetlenül senki nem használja, senki nem figyelte.
- **Csendes főverzió-downgrade.** Egyes rögzítések **főverziót** is visszafogtak (például egy security-könyvtár 6.x-en ragadt a BOM 7.x helyett, egy tesztkönyvtár 1.x-en a 2.x helyett). Ez nem mindig ad CVE-találatot, de karbantartási és biztonsági kockázat.

**Szabály:** minden verzió-felülírás mellé megjegyzés kell: miért van, melyik CVE miatt, és mikor szüntethető meg. Minden keretrendszer-frissítés után a felülírásokat felül kell vizsgálni. Ha a BOM már egyenlő vagy újabb verziót hoz, a felülírást **törölni** vagy emelni kell.

---

## 2. Felderítés: hogyan keresd meg

### 2.1 Szkennerek (helyben futnak, a CI-ra nem terhelnek költséget)

```bash
# Általános (minden ökoszisztéma), csak javítható HIGH/CRITICAL, bukó exit kóddal
trivy fs --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 <könyvtár>

# Lockfile-alapú, OSV-adatbázis (a trivy kiegészítője)
osv-scanner scan --recursive <könyvtár>

# Titokszivárgás (függőség-PR-ban is)
gitleaks detect --source . --no-banner
```

Ökoszisztémánként:

| Ökoszisztéma | Felderítés | Függőségfa / ki húzza be |
|---|---|---|
| Maven | `trivy fs backend` | `./mvnw dependency:tree -Dincludes=<group>:<artifact>` |
| Gradle | `trivy fs .` | `./gradlew dependencyInsight --dependency <név>` |
| npm | `npm audit --omit=dev --audit-level=high` | `npm ls <csomag>` / `npm explain <csomag>` |
| pnpm / yarn | `pnpm audit` / `yarn npm audit` | `pnpm why <csomag>` / `yarn why <csomag>` |
| Python | `pip-audit` | `pipdeptree -r -p <csomag>` |
| Go | `govulncheck ./...` | `go mod why -m <modul>` |
| Rust | `cargo audit` | `cargo tree -i <crate>` |
| .NET | `dotnet list package --vulnerable --include-transitive` | ugyanaz |
| Konténer | `trivy image <kép>` | alapkép-frissítés |

### 2.2 A felülírások leltára (hibaosztály-szintű keresés, nem csak a jelentett példány)

Ne csak a szkenner által jelentett csomagot nézd. **Minden** verzió-rögzítést listázz ki, és vesd össze a szülő BOM / keretrendszer értékével:

```bash
# Maven: a property-felülírások és a ténylegesen feloldott verziók
grep -nE '<[a-z0-9.-]+\.version>' pom.xml
./mvnw help:effective-pom -Doutput=effective-pom.xml   # mit kényszerít ténylegesen

# npm: overrides / resolutions
jq '.overrides, .resolutions' package.json
```

Minden rögzítésnél három kérdés:

1. A szülő BOM / keretrendszer újabbat hozna?
2. Főverzió-ugrás van köztük?
3. Él még a megjegyzésben megadott ok?

---

## 3. Javítás: hogyan javítsd

### 3.1 Döntési sorrend (a legkisebb kockázattól a nagyobb felé)

1. **Felülírás törlése vagy emelése a BOM értékére.** Ha a keretrendszer BOM-ja már javított verziót hoz, a felülírás törölhető vagy a BOM-értékre emelhető. Ez a legtisztább megoldás.
2. **Azonos fő-/alverzión belüli javító kiadás** (patch, például 7.0.8 → 7.0.10). Ez akkor jó, ha a BOM alapértéke alverzió-ugrás lenne (7.0 → 7.1), amit külön feladatként érdemes vinni.
3. **Tranzitív függőség rögzítése a függőségkezelőben** (Maven `dependencyManagement`, npm `overrides`, Gradle `constraints`), megjegyzéssel és CVE-azonosítóval.
4. **A behúzó közvetlen függőség frissítése**, ha az újabb verziója már a javított tranzitívot hozza.
5. **Fő-/alverzió-ugrás** (például security-könyvtár 6 → 7, tesztkönyvtár 1 → 2). Ez **külön PR**, saját teszteléssel és migrációs jegyzettel, soha nem „mellékesen”.
6. **Elnyomás** csak akkor, ha nincs javított verzió. Kötelező az indoklás és a lejárati dátum, és felül kell vizsgálni, ha megjelenik a javított verzió.

### 3.2 Megjegyzésminta a rögzítéshez

```xml
<!-- CVE-AAAA-NNNNN fix (<rövid leírás>, javítva X.Y.Z-ben): régi -> új.
     Megszüntethető, ha a szülő BOM legalább X.Y.Z-t hoz. -->
<valami.version>X.Y.Z</valami.version>
```

### 3.3 Ellenőrzés javítás után (mindegyik kötelező, kimenettel)

1. A szkenner újrafuttatva **0 javítható HIGH/CRITICAL** találatot ad, exit 0-val.
2. A függőségfa igazolja a ténylegesen feloldott új verziót (a property önmagában nem bizonyíték, mert egy másik felülírás felülbírálhatja).
3. A build zöld.
4. **A teljes teszt-suite zöld helyben**: unit, integrációs és E2E, ahol van ilyen. Egy függőségemelés futásidejű viselkedést változtathat (szerializáció, HTTP, TLS).
5. Lockfile frissítve és commitolva. npm-nél `--legacy-peer-deps` nélkül, hogy a peer-ütközés ne maradjon rejtve.

---

## 4. Folyamat lépésről lépésre (ügynök-recept)

```text
1. Saját repó, tiszta fa; új ág / worktree: fix/deps-cve-<dátum>
2. Felderítés: trivy (+ osv-scanner / ökoszisztéma-audit) -> mentett kimenet, találatszám
3. Minden találathoz: csomag, jelenlegi verzió, javított verzió, ki húzza be (fa)
4. Felülírás-leltár: minden rögzítés összevetése a BOM-mal (hibaosztály-szinten)
5. Javítás a 3.1 sorrend szerint; minden rögzítés mellé CVE-megjegyzés
6. Ellenőrzés a 3.3 szerint (szkenner 0, fa, build, teljes helyi suite)
7. Egy commit: "fix(deps): <csomagok> CVE bumps", a törzsben a szkenner előtte/utána számai
8. Kis PR, külön a funkcióktól; a PR-leírásban a bizonyítékok
9. Amit nem javítottál (fő-/alverzió-ugrás, idegen repó): jelentés és külön feladat
10. Tanulság rögzítése: mi okozta, és hogyan akadályozható meg gépileg
```

---

## 5. Megelőzés: tartósan friss és támadhatatlan állapot

- **Gépi kapu push / PR előtt:** a `trivy fs --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1` bukása blokkolja a pusht. Ami szkripttel eldönthető, azt ne az ügynök döntse el.
- **Rendszeres szkennelés:** naponta legfeljebb egyszer, olcsón, és nem minden commitra a CI-ban. A nehéz futások helyben mennek.
- **Dependabot / Renovate csoportosítva:** fő-/alverzió-ugrásonként és ökoszisztémánként csoportos PR-ok, ne PR-zuhatag. A biztonsági frissítés elsőbbséget kap.
- **Felülírás-audit keretrendszer-frissítéskor:** a szülő BOM / keretrendszer minden emelése után kötelező a 2.2-es leltár. Gépesíthető úgy, hogy egy szkript jelzi, ha egy rögzítés a BOM értéke alatt van.
- **Lockfile kötelező, és ellenőrzött:** reprodukálható build; `npm ci`, `mvn` rögzített pluginverziókkal.
- **SBOM** (CycloneDX) kiadásonként, a kiadott artefaktumhoz csatolva. Utólag így megmondható, mi volt benne.
- **Konténer-alapkép** frissítése és szkennelése (`trivy image`), minimal / distroless kép, ahol lehet.
- **Ellátási lánc:** csak hivatalos registry, integritás-hash (lockfile), új csomag felvétele előtt a karbantartottság és a népszerűség ellenőrzése (typosquatting ellen). Ismeretlen forrásból szkriptet futtatni tilos.
- **Titokszkennelés** (`gitleaks`) a pre-commit hookban.

---

## 6. Jelentésminta a tulajdonosnak (magyarul)

```text
Függőség-biztonsági javítás - <repó>
Előtte: trivy HIGH/CRITICAL javítható: 9 (6 HIGH, 3 CRITICAL)
Utána:  0  (trivy exit 0)
Javítva:
  - netty-handler 4.2.15 -> 4.2.20 (CVE-..., CRITICAL)
  - jackson-core/databind 2.21.5 -> 2.21.8 (CVE-..., HIGH)
  - spring-webmvc 7.0.8 -> 7.0.10 (CVE-..., HIGH)
  - guava 33.1.0 -> 33.7.2 (tranzitív, CVE-..., HIGH)
Ellenőrzés: build PASS, teljes helyi suite PASS/FAIL (<parancs>), függőségfa igazolva
Nem javítva / külön feladat: <főverzió-downgrade-ek, idegen repó tételei>
Kockázat: <mi változhat futásidőben>
```

---

## 7. Ellenőrzőlista (a PR előtt mindegyik ✔)

- [ ] Csak a saját repóban módosítottam
- [ ] Szkenner előtte / utána számokkal, utána 0 javítható HIGH/CRITICAL
- [ ] Minden rögzítésnél CVE-megjegyzés és megszüntetési feltétel
- [ ] Felülírás-leltár lefutott (nincs BOM alá húzó rögzítés)
- [ ] A függőségfa igazolja az új verziókat
- [ ] Build és teljes helyi teszt-suite zöld; teszt nem gyengült
- [ ] Lockfile frissítve
- [ ] Nincs titok a diffben (`gitleaks`)
- [ ] Fő-/alverzió-ugrás és idegen repó tételei jelentve, külön feladatként
- [ ] Tanulság rögzítve, és ha gépileg kényszeríthető, kapuba építve
