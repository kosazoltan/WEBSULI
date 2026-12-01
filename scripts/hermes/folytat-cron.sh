#!/usr/bin/env bash
# Script-only Hermes cron body for the autonomous continuation (docs/specs/2026-12-01-session-relay-autonom.md).
# Runs scripts/hermes/folytat.mjs and prints ONLY when a session was nudged or something failed — a quiet tick
# (skip / would-nudge / db-ok) prints nothing, so the cron delivers nothing.
# Usage: bash scripts/hermes/folytat-cron.sh [folytat.mjs args, e.g. --idle-min 20]
set -u -o pipefail
# native path for node (Git Bash: /d/... is not resolvable by node.exe, measured 2026-12-01)
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"
res=$(node "$here/folytat.mjs" "$@" 2>&1)
rc=$?
case "$res" in
  *'"action":"skip"'*|*'"action":"would-nudge"'*|*'"action":"db-ok"'*) [ "$rc" -eq 0 ] && exit 0 ;;
esac
printf 'WEBSULI folytat (rc=%s): %s\n' "$rc" "$res"
exit 0
