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
#   --no-start: no remaining work — handoff + lock, no new session (closing state)
#   --dry-run:  steps 1-3 only, the handoff goes to a temporary directory (no lock, no start, no archive, no live files)
# Usage: bash scripts/hermes/session-relay.sh <agent-notes.md> [--no-start | --dry-run]
set -u -o pipefail
notes=${1:?usage: session-relay.sh <agent-notes.md> [--no-start | --dry-run]}
nostart=""; dry=""
case "${2:-}" in --no-start) nostart=1 ;; --dry-run) dry=1 ;; "") ;; *) echo "usage: session-relay.sh <notes.md> [--no-start | --dry-run]" >&2; exit 2 ;; esac
[ -f "$notes" ] || { echo "HIBA: nincs ilyen jegyzetfájl: $notes" >&2; exit 2; }
# native path for node (Git Bash: /d/... is not resolvable by node.exe, measured 2026-12-01)
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"
repo="$(cd "$here/../.." && git rev-parse --path-format=absolute --git-common-dir | sed 's#/\.git$##')"
projekt=websuli
H=D:/repo/Hermes-agent/scripts
# same home as folytat.mjs / uj-session.mjs / cron-atiranyit.py (HERMES_HOME, default %LOCALAPPDATA%/hermes)
base="${HERMES_HOME:-${LOCALAPPDATA}/hermes}/projekt-tudas/$projekt"

# 1) guard
if powershell -NoProfile -Command "@(Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -match 'lanc-futtat\\.sh|merge-one\\.sh' }).Count" 2>/dev/null | grep -qv '^0'; then
  if [ -n "$dry" ]; then echo "dry-run: PR-lánc fut — éles futás itt exit 7-tel állna meg";
  else echo "HIBA: PR-lánc fut — a relé csak a lánc vége után (exit 7)"; exit 7; fi
fi

# 2) hygiene
hyg=$(node "$H/zaro-hurok.mjs" check --repo "$repo" 2>/dev/null | python3 "$H/session-valtas/higienia-osszegzo.py")
echo "higiénia: $hyg"

# 3) handoff + check (--dry-run: handoff.py writes under $LOCALAPPDATA, so point it at a temporary directory)
hlocal="$LOCALAPPDATA"
if [ -n "$dry" ]; then hlocal=$(mktemp -d); hlocal=$(cygpath -m "$hlocal" 2>/dev/null || echo "$hlocal"); fi
out=$(LOCALAPPDATA="$hlocal" python3 "$H/session-valtas/handoff.py" --repo "$repo" --projekt "$projekt" --input "$notes" --higienia "$hyg") || {
  echo "HIBA: handoff nem készült: $out"; exit 2; }
echo "handoff: $out"
chk=$(LOCALAPPDATA="$hlocal" python3 "$H/session-valtas/handoff.py" --repo "$repo" --projekt "$projekt" --check --since "$(date -u -d '-10 min' +%Y-%m-%dT%H:%M:%SZ)")
echo "handoff-check: $chk"; [ "$chk" = PASS ] || exit 8

# 4) single-writer lock: the calling session's own id (Hermes sets HERMES_SESSION_CHAT_ID for its tool processes);
#    the plugin's _utolso-session.txt is only a fallback (measured 2026-12-01: it held a stale test value)
old_sid="${HERMES_SESSION_CHAT_ID:-$(cat "${LOCALAPPDATA}/hermes/projekt-tudas/_utolso-session.txt" 2>/dev/null || true)}"
if [ -n "$dry" ]; then
  echo "dry-run: régi session = ${old_sid:-ismeretlen}; cron-átirányítás terve:"
  [ -n "$old_sid" ] && python3 "$here/cron-atiranyit.py" --old "$old_sid" --new "UJ-SESSION" --dry-run
  echo "DRY-RUN OK: handoff + check PASS ($hlocal) — zár, új session, archiválás kihagyva"; exit 0
fi
mkdir -p "$base"
printf '%s\n%s\n' "$old_sid" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$base/egyiro.lock"
rm -f "$base/lecsengo"
[ -n "$nostart" ] && { echo "új session indítása kihagyva (--no-start)"; exit 0; }

# 5) new visible session (its step 0 archives every older session with --keep-newest = itself)
prompt="${TMPDIR:-$LOCALAPPDATA/hermes/cache/scratch}/session-start-$$.md"
# node.exe cannot resolve an MSYS path (Hermes terminal: TMPDIR=/tmp) -> hand it a native one; unchanged without cygpath
prompt=$(cygpath -m "$prompt" 2>/dev/null || echo "$prompt")
latest="$base/handoff/LATEST.md"
sed -e "s#{{HANDOFF}}#$(printf '%s' "$latest" | sed 's#\\#/#g')#g" "$here/session-start.md" > "$prompt"
res=$(node "$here/uj-session.mjs" --cwd "$(cygpath -w "$repo" 2>/dev/null || echo "$repo")" --prompt-file "$prompt" --timeout-s 180)
echo "új session: $res"
printf '%s' "$res" | grep -q '"ok":true' || { echo "HIBA: az új session nem indult — a régi session folytatja (exit 9)"; exit 9; }
# the autonomous continuation cron (scripts/hermes/folytat.mjs) nudges exactly this session
new_sid=$(printf '%s' "$res" | sed -n 's/.*"session_id":"\([^"]*\)".*/\1/p')
[ -n "$new_sid" ] && printf '%s\n' "$new_sid" > "$base/aktiv-session.txt"
# crons created in the old chat deliver to `origin` = the old (soon archived) chat: retarget them to the new session
if [ -n "$new_sid" ] && [ -n "$old_sid" ]; then
  python3 "$here/cron-atiranyit.py" --old "$old_sid" --new "$new_sid" \
    || echo "FIGYELEM: cron-átirányítás részben bukott — kézzel: python3 scripts/hermes/cron-atiranyit.py --old $old_sid --new $new_sid"
fi

# 6) archive the older sessions (this one included): the new session is the newest interactive WEBSULI session
if ! bash "$here/session-archive.sh" --keep-newest; then
  echo "HIBA: az új session fut, de a régiek archiválása bukott — kézzel: bash scripts/hermes/session-archive.sh --keep-newest (exit 10)"
  exit 10
fi
echo "OK: az új session fut a Desktopban — ez a session NEM ír tovább (záró jelentés után kész)."
