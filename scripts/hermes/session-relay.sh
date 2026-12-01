#!/usr/bin/env bash
# WEBSULI session relay on Hermes (session-relay blueprint §6.11, Hermes-specific; owner rules 2026-11-29 / 2026-12-01).
# Run ONLY after a large finished package (gates green, merged, pushed, deployed) or on an explicit owner request.
#   1) guard: no running PR chain / merge (their results would land in the old session)
#   2) hygiene check (zaro-hurok check) -> one-line summary
#   3) handoff write + check (Hermes-agent handoff.py: required sections + machine state) -> PASS or stop
#   4) single-writer lock for the old session (folytonossag plugin reads egyiro.lock)
#   5) start a NEW Desktop-visible session (scripts/hermes/uj-session.mjs: gateway session.create + prompt.submit,
#      cwd = repo) with scripts/hermes/session-start.md -> must print ok:true with stored_messages >= 1
#   6) archive every WEBSULI session that started before the new one (this old session included; restorable)
# Never via cron: a cron-started session is invisible in the Desktop (owner, 2026-12-01).
# Usage: bash scripts/hermes/session-relay.sh <agent-notes.md> [--no-start]
set -u -o pipefail
notes=${1:?usage: session-relay.sh <agent-notes.md> [--no-start]}
nostart=""; [ "${2:-}" = "--no-start" ] && nostart=1
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && git rev-parse --path-format=absolute --git-common-dir | sed 's#/\.git$##')"
projekt=websuli
H=D:/repo/Hermes-agent/scripts
base="${LOCALAPPDATA}/hermes/projekt-tudas/$projekt"

# 1) guard
if powershell -NoProfile -Command "@(Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -match 'lanc-futtat\\.sh|merge-one\\.sh' }).Count" 2>/dev/null | grep -qv '^0'; then
  echo "HIBA: PR-lánc fut — a relé csak a lánc vége után (exit 7)"; exit 7; fi

# 2) hygiene
hyg=$(node "$H/zaro-hurok.mjs" check --repo "$repo" 2>/dev/null | python3 "$H/session-valtas/higienia-osszegzo.py")
echo "higiénia: $hyg"

# 3) handoff + check
out=$(python3 "$H/session-valtas/handoff.py" --repo "$repo" --projekt "$projekt" --input "$notes" --higienia "$hyg") || {
  echo "HIBA: handoff nem készült: $out"; exit 2; }
echo "handoff: $out"
chk=$(python3 "$H/session-valtas/handoff.py" --repo "$repo" --projekt "$projekt" --check --since "$(date -u -d '-10 min' +%Y-%m-%dT%H:%M:%SZ)")
echo "handoff-check: $chk"; [ "$chk" = PASS ] || exit 8

# 4) single-writer lock (old session id from the folytonossag plugin)
old_sid=$(cat "${LOCALAPPDATA}/hermes/projekt-tudas/_utolso-session.txt" 2>/dev/null || true)
printf '%s\n%s\n' "$old_sid" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$base/egyiro.lock"
rm -f "$base/lecsengo"
[ -n "$nostart" ] && { echo "új session indítása kihagyva (--no-start)"; exit 0; }

# 5) new visible session (its step 0 archives every older session with --keep-newest = itself)
prompt="${TMPDIR:-$LOCALAPPDATA/hermes/cache/scratch}/session-start-$$.md"
latest="$base/handoff/LATEST.md"
sed -e "s#{{HANDOFF}}#$(printf '%s' "$latest" | sed 's#\\#/#g')#g" "$here/session-start.md" > "$prompt"
res=$(node "$here/uj-session.mjs" --cwd "$(cygpath -w "$repo" 2>/dev/null || echo "$repo")" --prompt-file "$prompt" --timeout-s 180)
echo "új session: $res"
printf '%s' "$res" | grep -q '"ok":true' || { echo "HIBA: az új session nem indult — a régi session folytatja (exit 9)"; exit 9; }

# 6) archive the older sessions (this one included): the new session is the newest interactive WEBSULI session
if ! bash "$here/session-archive.sh" --keep-newest; then
  echo "HIBA: az új session fut, de a régiek archiválása bukott — kézzel: bash scripts/hermes/session-archive.sh --keep-newest (exit 10)"
  exit 10
fi
echo "OK: az új session fut a Desktopban — ez a session NEM ír tovább (záró jelentés után kész)."
