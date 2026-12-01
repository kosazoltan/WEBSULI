#!/usr/bin/env bash
# Archive every WEBSULI Hermes session that STARTED before a given time (session-relay blueprint §6.11 step 4:
# only one live session per repo). Uses the supported `hermes sessions archive` (soft-hide, restorable).
# A session belongs to WEBSULI when its working directory is under the repo OR its title mentions WEBSULI
# (Desktop chats opened from the home folder keep cwd = home — measured 2026-12-01, so cwd alone misses them).
# Usage: bash scripts/hermes/session-archive.sh --before "<ISO 'YYYY-MM-DD HH:MM'>" [--dry-run]
set -u
before="" ; dry=""
while [ $# -gt 0 ]; do
  case "$1" in
    --before) before="$2"; shift 2 ;;
    --dry-run) dry="--dry-run"; shift ;;
    *) echo "usage: session-archive.sh --before '<YYYY-MM-DD HH:MM>' [--dry-run]" >&2; exit 2 ;;
  esac
done
[ -n "$before" ] || { echo "HIBA: --before kötelező (a megtartandó session indulása előtti időpont)" >&2; exit 2; }
repo="${WEBSULI_REPO:-D:\\repo\\WEBSULI}"
confirm="--yes"; [ -n "$dry" ] && confirm=""
for filter in "--cwd=$repo" "--title=websuli"; do  # the title filter is case-insensitive (measured 2026-12-01)
  hermes sessions archive "${filter%%=*}" "${filter#*=}" --before "$before" --include-open $dry $confirm 2>&1 | grep -E "match|rchived" | head -1
done
