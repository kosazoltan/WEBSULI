#!/usr/bin/env bash
# P-028 S3b-4 — a forrás-fedettségi kapu AUTOMATIKUS tiltóra kapcsolása (docs/specs/2026-12-02-p028-s3b4-auto-elesites.md).
# Tulajdonosi döntés 2026-12-02: ha a 0 USD-s (csak olvasó, LLM nélküli) újramérés ≥ 80%, a Render env
# STUDIO_SOURCE_COVERAGE_GATE=enforce lesz; fizetős újramérés magától SOHA nem indul. Napi, LLM nélküli cronból fut.
# Lépések: (1) már enforce? → kész; (2) a függő PR-ok (#810 SK1c, #815 S3b-2, #817 S3b-3, #818 S3b-4) beolvadtak ÉS egy élő
# deploy mindet tartalmazza — a --since ennek a deploynak az ideje; (3) mérés az élő DB-n (csak olvasva); (4) ≥ 80% → env PUT,
# visszaolvasás, deploy-őr (a PUT nem indíthat deployt; autoDeploy=no, a változás a következő ütemezett deployjal él);
# (5) állapotfájl + feladat-DB esemény csak állapotváltozáskor. Titok (kulcs, DB-cím) soha nem kerül kimenetbe.
# Kapcsolók: FEDETTSEG_DRY=1 (nem ír env-et, állapotfájlt, DB-eseményt), FEDETTSEG_REPO, FEDETTSEG_LIVEDB, FEDETTSEG_DEPS,
# FEDETTSEG_GUARD_WAIT_S (a deploy-őr várakozása, alap 60 s; csak teszthez rövidítendő).
set -u
REPO=${FEDETTSEG_REPO:-D:/repo/WEBSULI}
LIVEDB=${FEDETTSEG_LIVEDB:-D:/tmp/withlivedb.sh}
DRY=${FEDETTSEG_DRY:-0}
SVC=srv-d6h9oq9drdic73cied30
GH_REPO=kosazoltan/WEBSULI
DEPS=${FEDETTSEG_DEPS:-"810 815 817 818"}  # felülírás csak próbafutáshoz (FEDETTSEG_DRY=1)
GUARD_WAIT=${FEDETTSEG_GUARD_WAIT_S:-60}
KEY_NAME=STUDIO_SOURCE_COVERAGE_GATE
STATE="${LOCALAPPDATA:-$HOME}/hermes/cache/websuli-fedettseg-auto.json"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# Natív (Windows) python3 a MSYS /tmp útvonalat nem látja — vegyes alakra fordítjuk (bash és python is olvassa).
command -v cygpath >/dev/null 2>&1 && TMP=$(cygpath -m "$TMP")

K=$(grep -E "^RENDER_API_KEY=" "${LOCALAPPDATA:-$HOME}/hermes/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"\r')
[ -n "$K" ] || { echo "HIBA: nincs Render API-kulcs a hermes .env-ben"; exit 2; }
api() { curl -s -H "Authorization: Bearer $K" -H "Accept: application/json" "$@"; }
# Windowson a python3 kimenete CRLF — minden értéket \r nélkül veszünk át (különben pl. "unset\r" ≠ "unset").
# A python3 hibakódja megmarad (csővezetékben a tr elnyelné, és a hiba üres értékként csúszna tovább).
py() { local o; o=$(python3 "$@") || return 1; printf '%s\n' "${o//$'\r'/}"; }

prev_status=$(py -c "import json,sys; print(json.load(open(sys.argv[1])).get('status',''))" "$STATE" 2>/dev/null || true)
finish() { # $1 = status, $2 = detail
  echo "$1 — $2"
  [ "$DRY" = 1 ] && exit 0  # száraz futás: se állapotfájl, se feladat-DB
  mkdir -p "$(dirname "$STATE")"
  python3 -c "import json,sys,datetime; json.dump({'at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'status': sys.argv[2], 'detail': sys.argv[3]}, open(sys.argv[1],'w'), ensure_ascii=False)" "$STATE" "$1" "$2"
  if [ "$1" != "$prev_status" ]; then
    (cd "$REPO" && python scripts/kovetelmeny/feladat.py esemeny P-028-S3B4 "fedettseg-auto (napi, 0 USD): $1 — $2") >/dev/null || echo "FIGYELEM: a feladat-DB esemény nem íródott"
  fi
  exit 0
}

# (1) jelenlegi mód
api "https://api.render.com/v1/services/$SVC/env-vars?limit=100" > "$TMP/env.json"
CUR=$(py -c "
import json,sys
d=json.load(open(sys.argv[1]))
print(next((e['envVar']['value'] for e in d if e['envVar']['key']==sys.argv[2]), 'unset'))" "$TMP/env.json" "$KEY_NAME") || { echo "HIBA: Render env nem olvasható"; exit 3; }
[ "$CUR" = enforce ] && finish "MÁR-ENFORCE" "$KEY_NAME=enforce a Renderen"

# (2) függőségek: beolvadt PR-ok + élő deploy, amely mindet tartalmazza
MERGES=""
for pr in $DEPS; do
  line=$(gh pr view "$pr" -R "$GH_REPO" --json state,mergeCommit -q '.state + " " + (.mergeCommit.oid // "")' 2>/dev/null)
  case "$line" in MERGED\ ?*) MERGES="$MERGES ${line#MERGED }" ;; *) finish "VÁR-FÜGGŐSÉG" "#$pr még nincs beolvasztva (${line:-ismeretlen})" ;; esac
done
git -C "$REPO" fetch -q origin main 2>/dev/null
api "https://api.render.com/v1/services/$SVC/deploys?limit=100" > "$TMP/deploys.json" || finish "HIBA-DEPLOY" "a Render deploy-lista nem kérhető le"
# Csak a JELENLEG AKTÍV (live) deploy számít (rollback után egy régi, deaktivált deploy nem igazolja az élő kódot). Kimenet: az
# aktív deploy, majd a nála régebbi, élesbe került deployok (újabbtól régebbig) "commit időbélyeg" sorokban; az első érvénytelen
# időbélyegű régebbi deploynál megáll (szűkebb, biztonságos ablak). Hibás/üres/nem-lista válasz, hiányzó aktív deploy, commit
# vagy érvényes ISO időbélyeg → nem nulla kilépés + (ASCII) ok a stderr-en → HIBA-DEPLOY (sosem VÁR-DEPLOY, sosem érvénytelen --since).
py -c "
import json,sys,datetime
try:
  raw=json.load(open(sys.argv[1], encoding='utf-8'))
  d=[x['deploy'] for x in raw] if isinstance(raw, list) else None
except Exception as e:
  sys.exit('deploy list is not valid JSON (%s)' % type(e).__name__)
if d is None: sys.exit('deploy list is not a list (API error?)')
def ts(x):
  t=x.get('finishedAt') or x.get('createdAt')
  try: return t if isinstance(t,str) and datetime.datetime.fromisoformat(t.replace('Z','+00:00')).tzinfo else None
  except ValueError: return None
live=[x for x in d if x.get('status')=='live']
if len(live)!=1: sys.exit('number of live deploys: %d' % len(live))
L=live[0]; lc=(L.get('commit') or {}).get('id'); lt=ts(L)
if not lc or not lt: sys.exit('live deploy %s has no commit or no valid ISO timestamp' % L.get('id'))
print(lc, lt)
key=lambda t: datetime.datetime.fromisoformat(t.replace('Z','+00:00'))
older=[x for x in d if x is not L and x.get('status')=='deactivated']
older.sort(key=lambda x: key(ts(x)) if ts(x) else datetime.datetime.max.replace(tzinfo=datetime.timezone.utc), reverse=True)
for x in older:
  c=(x.get('commit') or {}).get('id'); t=ts(x)
  if not c or not t: break
  if key(t) < key(lt): print(c, t)
" "$TMP/deploys.json" > "$TMP/deploys.txt" 2> "$TMP/deploys.err" \
  || finish "HIBA-DEPLOY" "a Render deploy-lista nem használható: $(tail -1 "$TMP/deploys.err" | tr -d '\r' | cut -c1-120)"
# SINCE = az aktív deployig megszakítás nélkül, minden függőséget tartalmazó deploy-sorozat legkorábbi tagja.
SINCE=""
while read -r commit finished; do
  all=1
  for m in $MERGES; do git -C "$REPO" merge-base --is-ancestor "$m" "$commit" 2>/dev/null || { all=0; break; }; done
  [ $all = 1 ] || break
  SINCE=$finished
done < "$TMP/deploys.txt"
[ -n "$SINCE" ] || finish "VÁR-DEPLOY" "a függő PR-ok beolvadtak, de az aktív (live) deploy még nem tartalmazza mindet"

# (3) mérés (0 USD, csak olvasva, a fő checkout kódján)
[ -f "$REPO/source/scripts/measure/source-coverage-auto.mts" ] || finish "VÁR-SZKRIPT" "a mérőszkript még nincs a fő checkoutban"
(cd "$REPO/source" && bash "$LIVEDB" node --import tsx scripts/measure/source-coverage-auto.mts --since "$SINCE" --current "$CUR") > "$TMP/measure.out" 2>&1
RES=$(grep -E '^\{"since"' "$TMP/measure.out" | tail -1)
[ -n "$RES" ] || finish "HIBA-MERES" "a mérés nem adott eredményt ($(tail -1 "$TMP/measure.out" | cut -c1-120))"
read -r ACTION REASON < <(py -c "import json,sys; r=json.loads(sys.argv[1]); print(r['decision']['action'], r['decision']['reason'])" "$RES")
[ "$ACTION" = enforce ] || finish "VÁR-ARÁNY" "$REASON (since $SINCE)"

# (4) env PUT + visszaolvasás + deploy-őr
[ "$DRY" = 1 ] && finish "SZÁRAZ-ENFORCE-LENNE" "$REASON (since $SINCE)"
latest_deploy() { api "https://api.render.com/v1/services/$SVC/deploys?limit=1" | py -c "import json,sys; print(json.load(sys.stdin)[0]['deploy']['id'] or '')" 2>/dev/null; }
before=$(latest_deploy) && [ -n "$before" ] || finish "HIBA-DEPLOY" "a deploy-őr nem olvasta a legutóbbi deployt a PUT előtt — env változatlan"
code=$(curl -s -o "$TMP/put.json" -w '%{http_code}' -X PUT -H "Authorization: Bearer $K" -H "Content-Type: application/json" \
  -d '{"value":"enforce"}' "https://api.render.com/v1/services/$SVC/env-vars/$KEY_NAME")
[ "$code" = 200 ] || finish "HIBA-PUT" "Render env PUT HTTP $code"
back=$(api "https://api.render.com/v1/services/$SVC/env-vars/$KEY_NAME" | py -c "import json,sys; print(json.load(sys.stdin).get('value',''))")
[ "$back" = enforce ] || finish "HIBA-VISSZAOLVASAS" "visszaolvasva: '$back'"
sleep "$GUARD_WAIT"
after=$(latest_deploy) && [ -n "$after" ] || finish "HIBA-DEPLOY" "$KEY_NAME=enforce beállítva ($REASON, since $SINCE), de a deploy-őr a PUT után nem olvasta a legutóbbi deployt (előtte: $before) — kézi ellenőrzés kell"
guard="a PUT nem indított deployt ($before)"
[ "$before" = "$after" ] || guard="FIGYELEM: új deploy jelent meg a PUT után ($before → $after)"
echo "FEDETTSEG-KAPU ENFORCE BEÁLLÍTVA — $REASON; a következő ütemezett deployjal él; $guard"
finish "ENFORCE-BEALLITVA" "$KEY_NAME=enforce ($REASON, since $SINCE); $guard; a következő ütemezett deployjal él"
