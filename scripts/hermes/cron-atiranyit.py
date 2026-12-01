#!/usr/bin/env python3
"""Retarget Hermes cron deliveries from the old WEBSULI session to the new one (session relay, blueprint §6.11).

A cron created inside a Desktop chat delivers to `origin` = that chat. After the relay the old chat is archived, so the
watchdog / daily-guard reports would land in a hidden session. This rewrites every job whose delivery resolves to the old
chat (`origin` with origin.chat_id == old, or an explicit `<platform>:<old>` target) to `local:<new>` via the supported
`hermes cron edit <id> --deliver …` (other delivery targets of the job are kept).
Usage: python3 scripts/hermes/cron-atiranyit.py --old <session-id> --new <session-id> [--dry-run]
Output: one line per job (`ATIRANYITVA <id>: <old deliver> -> <new deliver>` or `TERV …` in --dry-run). Exit 0 / 1 when
a `hermes cron edit` failed / 2 usage.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys


def plan(jobs: list[dict], old: str, new: str) -> list[tuple[str, str, str]]:
    out = []
    for job in jobs:
        deliver = str(job.get("deliver") or "")
        origin_chat = str((job.get("origin") or {}).get("chat_id") or "")
        parts = [p.strip() for p in deliver.split(",") if p.strip()]
        changed = False
        for i, p in enumerate(parts):
            if (p.lower() == "origin" and origin_chat == old) or p.endswith(f":{old}"):
                parts[i] = f"local:{new}"
                changed = True
        if changed:
            out.append((str(job["id"]), deliver, ",".join(dict.fromkeys(parts))))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--old", required=True)
    ap.add_argument("--new", required=True)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    if not a.old.strip() or not a.new.strip() or a.old == a.new:
        print("HIBA: --old és --new kötelező és különböző", file=sys.stderr)
        return 2
    home = os.environ.get("HERMES_HOME") or os.path.join(os.environ.get("LOCALAPPDATA", ""), "hermes")
    path = os.path.join(home, "cron", "jobs.json")
    if not os.path.isfile(path):
        print("nincs cron/jobs.json — nincs mit átirányítani")
        return 0
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    jobs = data["jobs"] if isinstance(data, dict) else data
    rc = 0
    for job_id, before, after in plan(jobs, a.old, a.new):
        if a.dry_run:
            print(f"TERV {job_id}: {before} -> {after}")
            continue
        r = subprocess.run(["hermes", "cron", "edit", job_id, "--deliver", after], capture_output=True, text=True,
                           encoding="utf-8", errors="replace", shell=(os.name == "nt"))
        if r.returncode:
            rc = 1
            print(f"HIBA {job_id}: hermes cron edit rc={r.returncode}: {(r.stderr or r.stdout).strip()[-200:]}")
        else:
            print(f"ATIRANYITVA {job_id}: {before} -> {after}")
    return rc


if __name__ == "__main__":
    sys.exit(main())
