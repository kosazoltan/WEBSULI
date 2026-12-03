#!/usr/bin/env bash
# P-028 S3b-4 — a forrás-fedettségi kapu AUTOMATIKUS tiltóra kapcsolása (docs/specs/2026-12-02-p028-s3b4-auto-elesites.md).
# Tulajdonosi döntés 2026-12-02: ha a 0 USD-s (csak olvasó, LLM nélküli) újramérés ≥ 80%, a Render env
# STUDIO_SOURCE_COVERAGE_GATE=enforce lesz; fizetős újramérés magától SOHA nem indul. Napi, LLM nélküli cronból fut.
# Lépések: (1) már enforce? → kész; (2) a függő PR-ok (#810 SK1c, #815 S3b-2, #817 S3b-3, #818 S3b-4) beolvadtak ÉS egy élő
# deploy mindet tartalmazza — a --since ennek a deploynak az ideje; (3) mérés az élő DB-n (csak olvasva); (4) ≥ 80% → env PUT,
# visszaolvasás, deploy-őr (a PUT nem indíthat deployt; autoDeploy=no, a változás a következő ütemezett deployjal él);
# (5) állapotfájl + feladat-DB esemény csak állapotváltozáskor. Titok (kulcs, DB-cím) soha nem kerül kimenetbe.
# Kapcsolók: FEDETTSEG_DRY=1 (nem ír env-et, állapotfájlt, DB-eseményt), FEDETTSEG_REPO, FEDETTSEG_LIVEDB, FEDETTSEG_DEPS.
set -u
REPO=${FEDETTSEG_REPO:-D:/repo/WEBSULI}
LIVEDB=${FEDETTSEG_LIVEDB:-D:/tmp/withlivedb.sh}
DRY=${FEDETTSEG_DRY:-0}
SVC=srv-d6h9oq9drdic73cied30
GH_REPO=kosazoltan/WEBSULI
DEPS=${FEDETTSEG_DEPS:-"810 815 817 818"}  # felülírás csak próbafutáshoz (FEDETTSEG_DRY=1)
KEY_NAME=STUDIO_SOURCE_COVERAGE_GATE
STATE="${LOCALAPPDATA:-$HOME}/hermes/cache/websuli-fedettseg-auto.json"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# Natív (Windows) python3 a MSYS /tmp útvonalat nem látja — vegyes alakra fordítjuk (bash és python is olvassa).
command -v cygpath >/dev/null 2>&1 && TMP=$(cygpath -m "$TMP")

K=$(grep -E "^RENDER_API_KEY=" "${LOCALAPPDATA:-$HOME}/hermes/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"\r')
[ -n "$K" ] || { echo "HIBA: nincs Render API-kulcs a hermes .env-ben"; exit 2; }
api() { curl -s -H "Authorization: Bearer $K" -H "Accept: application/json" "$@"; }
# Windowson a python3 kimenete CRLF — minden értéket \r nélkül veszünk át (különben pl. "unset\r" ≠ "unset").
py() { python3 "$@" | tr -d '\r'; }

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
api "https://api.render.com/v1/services/$SVC/deploys?limit=100" > "$TMP/deploys.json"
SINCE=""
while read -r dep_id commit finished; do
  [ -n "$commit" ] || continue
  all=1
  for m in $MERGES; do git -C "$REPO" merge-base --is-ancestor "$m" "$commit" 2>/dev/null || { all=0; break; }; done
  if [ $all = 1 ]; then SINCE=$finished; break; fi
done < <(py -c "
import json,sys
d=[x['deploy'] for x in json.load(open(sys.argv[1]))]
d=[x for x in d if x.get('status') in ('live','deactivated') and (x.get('commit') or {}).get('id')]
for x in sorted(d, key=lambda x: x.get('finishedAt') or x.get('createdAt') or ''):
  print(x['id'], x['commit']['id'], x.get('finishedAt') or x.get('createdAt'))" "$TMP/deploys.json")
[ -n "$SINCE" ] || finish "VÁR-DEPLOY" "a függő PR-ok beolvadtak, de még egyik élő deploy sem tartalmazza mindet"

# (3) mérés (0 USD, csak olvasva, a fő checkout kódján)
[ -f "$REPO/source/scripts/measure/source-coverage-auto.mts" ] || finish "VÁR-SZKRIPT" "a mérőszkript még nincs a fő checkoutban"
(cd "$REPO/source" && bash "$LIVEDB" node --import tsx scripts/measure/source-coverage-auto.mts --since "$SINCE" --current "$CUR") > "$TMP/measure.out" 2>&1
RES=$(grep -E '^\{"since"' "$TMP/measure.out" | tail -1)
[ -n "$RES" ] || finish "HIBA-MERES" "a mérés nem adott eredményt ($(tail -1 "$TMP/measure.out" | cut -c1-120))"
read -r ACTION REASON < <(py -c "import json,sys; r=json.loads(sys.argv[1]); print(r['decision']['action'], r['decision']['reason'])" "$RES")
[ "$ACTION" = enforce ] || finish "VÁR-ARÁNY" "$REASON (since $SINCE)"

# (4) env PUT + visszaolvasás + deploy-őr
[ "$DRY" = 1 ] && finish "SZÁRAZ-ENFORCE-LENNE" "$REASON (since $SINCE)"
before=$(api "https://api.render.com/v1/services/$SVC/deploys?limit=1" | py -c "import json,sys; print(json.load(sys.stdin)[0]['deploy']['id'])")
code=$(curl -s -o "$TMP/put.json" -w '%{http_code}' -X PUT -H "Authorization: Bearer $K" -H "Content-Type: application/json" \
  -d '{"value":"enforce"}' "https://api.render.com/v1/services/$SVC/env-vars/$KEY_NAME")
[ "$code" = 200 ] || finish "HIBA-PUT" "Render env PUT HTTP $code"
back=$(api "https://api.render.com/v1/services/$SVC/env-vars/$KEY_NAME" | py -c "import json,sys; print(json.load(sys.stdin).get('value',''))")
[ "$back" = enforce ] || finish "HIBA-VISSZAOLVASAS" "visszaolvasva: '$back'"
sleep 60
after=$(api "https://api.render.com/v1/services/$SVC/deploys?limit=1" | py -c "import json,sys; print(json.load(sys.stdin)[0]['deploy']['id'])")
guard="a PUT nem indított deployt ($before)"
[ "$before" = "$after" ] || guard="FIGYELEM: új deploy jelent meg a PUT után ($before → $after)"
echo "FEDETTSEG-KAPU ENFORCE BEÁLLÍTVA — $REASON; a következő ütemezett deployjal él; $guard"
finish "ENFORCE-BEALLITVA" "$KEY_NAME=enforce ($REASON, since $SINCE); $guard; a következő ütemezett deployjal él"
