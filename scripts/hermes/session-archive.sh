#!/usr/bin/env bash
# Archive every WEBSULI Hermes session that STARTED before a boundary (session-relay blueprint §6.11 step 4:
# only one live session per repo). Uses the supported `hermes sessions archive` (soft-hide, restorable).
# A session belongs to WEBSULI when its working directory is under the repo OR its title mentions WEBSULI
# (Desktop chats opened from the home folder keep cwd = home — measured 2026-12-01, so cwd alone misses them;
# the title filter is case-insensitive, measured).
# Boundary:
#   --before "<YYYY-MM-DD HH:MM:SS>"   explicit (seconds are honoured, measured 2026-12-01)
#   --keep-newest                      the start of the NEWEST interactive (Desktop/CLI, not cron/subagent) WEBSULI
#                                      session, read from state.db — that session is kept, everything older is archived
# Exit: 0 = all filters succeeded, 1 = a `hermes sessions archive` call failed (its full output is printed), 2 = usage.
# Usage: bash scripts/hermes/session-archive.sh (--before "<ts>" | --keep-newest) [--dry-run]
set -u -o pipefail
before="" ; dry="" ; keep=""
while [ $# -gt 0 ]; do
  case "$1" in
    --before) before="${2:-}"; shift 2 ;;
    --keep-newest) keep=1; shift ;;
    --dry-run) dry="--dry-run"; shift ;;
    *) echo "usage: session-archive.sh (--before '<YYYY-MM-DD HH:MM:SS>' | --keep-newest) [--dry-run]" >&2; exit 2 ;;
  esac
done
repo="${WEBSULI_REPO:-D:\\repo\\WEBSULI}"
if [ -n "$keep" ]; then
  before=$(python3 - "$repo" <<'EOF'
import datetime, os, sqlite3, sys
repo = sys.argv[1].lower()
home = os.environ.get("HERMES_HOME") or os.path.join(os.environ.get("LOCALAPPDATA", ""), "hermes")
db = sqlite3.connect(f"file:{os.path.join(home, 'state.db')}?mode=ro", uri=True)
row = db.execute(
    "SELECT max(started_at) FROM sessions WHERE archived = 0 AND source NOT IN ('cron', 'subagent')"
    " AND (lower(coalesce(cwd, '')) IN (?, ?) OR lower(coalesce(cwd, '')) LIKE ? OR lower(coalesce(cwd, '')) LIKE ?"
    " OR lower(coalesce(title, '')) LIKE '%websuli%')",
    (repo, repo + "\\", repo + "\\%", repo + "/%"),  # separator-bounded: WEBSULI-backup is not the repo
).fetchone()
if row and row[0]:
    print(datetime.datetime.fromtimestamp(float(row[0])).strftime("%Y-%m-%d %H:%M:%S"))
EOF
  ) || { echo "HIBA: a legújabb WEBSULI-session nem olvasható a state.db-ből" >&2; exit 1; }
  [ -n "$before" ] || { echo "HIBA: nincs élő interaktív WEBSULI-session (nincs mit megtartani)" >&2; exit 1; }
fi
[ -n "$before" ] || { echo "HIBA: --before vagy --keep-newest kötelező" >&2; exit 2; }
confirm="--yes"; [ -n "$dry" ] && confirm=""
fail=0
for filter in "--cwd=$repo" "--title=websuli"; do
  if ! out=$(hermes sessions archive "${filter%%=*}" "${filter#*=}" --before "$before" --include-open $dry $confirm 2>&1); then
    fail=1; echo "HIBA: hermes sessions archive ${filter} --before '$before':"; printf '%s\n' "$out"; continue
  fi
  printf '%s\n' "$out" | grep -E "match|rchived" | head -1 || printf '%s\n' "$out" | tail -1
done
exit $fail
