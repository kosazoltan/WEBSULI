#!/usr/bin/env python3
"""WEBSULI vezérlő-regiszter (VEZERLO-REGISZTER-DB) a helyi követelmény-adatbázisban (kovetelmenyek.db, repón kívül).

A tulajdonosi utasítás (#38, 2026-12-01): a skillek, szkriptek, hookok és vezérlő leírások leltára SQL-ben, FTS5-keresővel —
hogy a munka a releváns vezérlőt keresse meg és csak azt töltse be. Terv: docs/specs/2026-12-02-vezerlo-regiszter-db.md.

Parancsok (mindegyik `--json`-nal is):
  index [--repo <út>]                       a repó vezérlőinek (újra)indexelése — idempotens (tartalom-hash)
  kereses <szöveg> [--fajta F] [--limit N]  FTS5-keresés (rangsorolt)
  lista [--fajta F]                         a leltár
Fajták: skill | szkript | hook | leiras. Minden leírás maszkolva kerül a DB-be (maszk.py); az SQL ?-paraméteres.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import feladat as F  # noqa: E402
from maszk import mask  # noqa: E402

FAJTAK = ("skill", "szkript", "hook", "leiras")
SKILL_ROOTS = (".agents/skills", ".claude/skills", ".hermes/skills")
SCRIPT_ROOTS = ("scripts", "source/scripts")
SCRIPT_EXT = {".mjs", ".js", ".ts", ".mts", ".py", ".sh"}
RULE_DOCS = ("AGENTS.md", "docs/agent-szabalyok.md", "docs/minosegkapuk.md")
SKIP_DIRS = {"node_modules", "__pycache__", "fixtures", ".git"}
LEIRAS_MAX = 400

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS vezerlok(
  id INTEGER PRIMARY KEY, fajta TEXT NOT NULL CHECK(fajta IN ({F._in(FAJTAK)})), ut TEXT NOT NULL, nev TEXT NOT NULL,
  leiras TEXT NOT NULL DEFAULT '', hash TEXT NOT NULL, frissitve TEXT NOT NULL, UNIQUE(fajta, ut, nev));
CREATE VIRTUAL TABLE IF NOT EXISTS vezerlok_fts USING fts5(nev, leiras, ut, content='vezerlok', content_rowid='id', tokenize='unicode61');
"""


def connect(path: str) -> sqlite3.Connection:
    c = F.connect(path)
    c.executescript(SCHEMA)
    c.commit()
    return c


def _first_comment(text: str) -> str:
    """A szkript első érdemi fejléc-megjegyzése (shebang, üres sor, `set -e`, import nélkül)."""
    # Review #764: a shebang line may precede the module docstring.
    text = re.sub(r"^#![^\n]*\n", "", text, count=1)
    lines = text.splitlines()
    doc = re.match(r'\s*(?:"""|\'\'\')(.*?)(?:"""|\'\'\'|$)', text, re.S)
    if doc and doc.group(1).strip():
        return doc.group(1).strip().splitlines()[0].strip()
    for raw in lines[:40]:
        line = raw.strip()
        if not line or line.startswith("#!"):
            continue
        m = re.match(r"^(?://+|#+|/\*\*?|\*)\s?(.*?)(?:\*/)?$", line)
        if not m:
            break
        body = m.group(1).strip()
        if body and not body.startswith("@") and body not in ("*", "/"):
            return body
    return ""


def _skill(text: str) -> tuple[str, str] | None:
    m = re.match(r"^---\r?\n(.*?)\r?\n---", text, re.S)
    if not m:
        return None
    meta = dict(re.findall(r"^(name|description):\s*(.+)$", m.group(1), re.M))
    return (meta.get("name", "").strip(), meta.get("description", "").strip()) if meta.get("name") else None


HOOK_SCRIPT = re.compile(r"[\w./-]+\.(?:mjs|cjs|js|ts|mts|sh|py|ps1)\b")


def _hook_label(cmd: str) -> str:
    """Stable per-command key part (review #764): the script name, else a short hash of the command."""
    m = HOOK_SCRIPT.search(cmd)
    return m.group(0).rsplit("/", 1)[-1] if m else hashlib.sha256(cmd.encode("utf-8")).hexdigest()[:8]


def check_repo(repo: str) -> Path:
    """Review #764: a mistyped `--repo` must not look like an empty repository (that would delete the whole registry)."""
    root = Path(repo)
    if not root.is_dir() or not ((root / "AGENTS.md").is_file() or (root / ".git").exists()):
        raise ValueError(f"nem WEBSULI-repógyökér: {repo}")
    return root


def collect(repo: str, failed: set | None = None) -> list[dict]:
    """A repó vezérlői: `{fajta, ut, nev, leiras}` (az `ut` a repóhoz relatív, `/` elválasztóval).

    `failed`: azok a forrás-utak, amelyeket nem sikerült olvasni — az indexelő ezek korábbi sorait megőrzi (review #764)."""
    root = Path(repo)
    failed = failed if failed is not None else set()
    out: list[dict] = []
    rel = lambda p: p.relative_to(root).as_posix()  # noqa: E731
    for base in SKILL_ROOTS:
        for p in sorted((root / base).glob("*/SKILL.md")) if (root / base).is_dir() else []:
            sk = _skill(p.read_text(encoding="utf-8", errors="replace"))
            if sk:
                out.append({"fajta": "skill", "ut": rel(p), "nev": sk[0], "leiras": sk[1]})
    for base in SCRIPT_ROOTS:
        d = root / base
        if not d.is_dir():
            continue
        for p in sorted(d.rglob("*")):
            if not p.is_file() or p.suffix not in SCRIPT_EXT or SKIP_DIRS & set(p.relative_to(root).parts):
                continue
            if re.search(r"\.(test|spec)\.\w+$|^test_", p.name):
                continue
            try:
                text = p.read_text(encoding="utf-8", errors="replace")[:20000]
            except OSError:
                failed.add(rel(p))
                continue
            out.append({"fajta": "szkript", "ut": rel(p), "nev": p.name, "leiras": _first_comment(text)})
    settings = root / ".claude" / "settings.json"
    if settings.is_file():
        try:
            hooks = json.loads(settings.read_text(encoding="utf-8")).get("hooks", {})
            if not isinstance(hooks, dict):
                raise ValueError("hooks")
        except (ValueError, OSError, AttributeError):
            failed.add(".claude/settings.json")
            hooks = {}
        for event, groups in sorted(hooks.items()):
            for g in groups if isinstance(groups, list) else []:
                matcher = (g.get("matcher", "*") if isinstance(g, dict) else "*") or "*"
                for h in g.get("hooks", []) if isinstance(g, dict) else []:
                    cmd = h.get("command", "") if isinstance(h, dict) else ""
                    if not cmd:
                        continue
                    # Review #764: one row per command — several groups may share the same event + matcher.
                    out.append({"fajta": "hook", "ut": ".claude/settings.json", "nev": f"{event}:{matcher} {_hook_label(cmd)}",
                                "leiras": cmd})
    for doc in RULE_DOCS:
        p = root / doc
        if not p.is_file():
            continue
        try:
            body = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            failed.add(doc)
            continue
        for m in re.finditer(r"^(#{1,2})\s+(.+?)\s*$", body, re.M):
            out.append({"fajta": "leiras", "ut": doc, "nev": m.group(2)[:200], "leiras": f"{doc} — {m.group(2)}"})
    # azonos (fajta, ut, nev) kulcs egyszer (pl. ismétlődő címsor)
    seen, uniq = set(), []
    for r in out:
        k = (r["fajta"], r["ut"], r["nev"])
        # Review #764: identifier fields are not masked but rejected (feladat.py `_ident`): a sensitive name / path is skipped.
        try:
            F._ident("nev", r["nev"])
            F._ident("ut", r["ut"])
        except F.AllapotHiba:
            continue
        if k not in seen:
            seen.add(k)
            r["leiras"] = mask(r["leiras"])[:LEIRAS_MAX]
            uniq.append(r)
    return uniq


def index_repo(c: sqlite3.Connection, repo: str) -> dict:
    """Idempotens újraindexelés: új / frissült / törölt / változatlan darabszám."""
    check_repo(repo)
    now = F.now()
    have = {(r["fajta"], r["ut"], r["nev"]): (r["id"], r["hash"]) for r in c.execute("SELECT id,fajta,ut,nev,hash FROM vezerlok")}
    stats = {"uj": 0, "frissult": 0, "torolt": 0, "valtozatlan": 0}
    current = set()
    failed: set = set()
    for r in collect(repo, failed):
        key = (r["fajta"], r["ut"], r["nev"])
        current.add(key)
        h = hashlib.sha256(r["leiras"].encode("utf-8")).hexdigest()[:16]
        if key not in have:
            c.execute("INSERT INTO vezerlok(fajta,ut,nev,leiras,hash,frissitve) VALUES(?,?,?,?,?,?)", (*key, r["leiras"], h, now))
            stats["uj"] += 1
        elif have[key][1] != h:
            c.execute("UPDATE vezerlok SET leiras=?, hash=?, frissitve=? WHERE id=?", (r["leiras"], h, now, have[key][0]))
            stats["frissult"] += 1
        else:
            stats["valtozatlan"] += 1
    for key, (rid, _h) in have.items():
        if key not in current and key[1] not in failed:
            c.execute("DELETE FROM vezerlok WHERE id=?", (rid,))
            stats["torolt"] += 1
    c.execute("INSERT INTO vezerlok_fts(vezerlok_fts) VALUES('rebuild')")
    c.commit()
    return stats


def _rows(cur) -> list[dict]:
    return [dict(r) for r in cur.fetchall()]


def listing(c: sqlite3.Connection, fajta: str | None = None) -> list[dict]:
    if fajta:
        return _rows(c.execute("SELECT fajta,ut,nev,leiras,frissitve FROM vezerlok WHERE fajta=? ORDER BY ut,nev", (fajta,)))
    return _rows(c.execute("SELECT fajta,ut,nev,leiras,frissitve FROM vezerlok ORDER BY fajta,ut,nev"))


def search(c: sqlite3.Connection, query: str, *, fajta: str | None = None, limit: int = 20) -> list[dict]:
    """FTS5-keresés: a szavak idézve (a felhasználói szöveg nem FTS-szintaxis), VAGY-kapcsolattal, rangsor (bm25) szerint."""
    terms = [t for t in re.findall(r"\w+", query, re.UNICODE) if t]
    if not terms:
        return []
    match = " OR ".join('"' + t.replace('"', "") + '"' for t in terms)
    params: list = [match]
    sql = "SELECT v.fajta, v.ut, v.nev, v.leiras FROM vezerlok_fts f JOIN vezerlok v ON v.id=f.rowid WHERE vezerlok_fts MATCH ?"
    if fajta:
        sql += " AND v.fajta=?"
        params.append(fajta)
    sql += " ORDER BY rank, v.ut LIMIT ?"
    params.append(int(limit))
    return _rows(c.execute(sql, params))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="WEBSULI vezérlő-regiszter (skillek, szkriptek, hookok, vezérlő leírások)")
    ap.add_argument("--db", default=os.environ.get("KOVETELMENY_DB", str(F.DEFAULT_DB)))
    ap.add_argument("--json", action="store_true")
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("index")
    p.add_argument("--repo", default=str(HERE.parent.parent))
    p = sp.add_parser("kereses")
    p.add_argument("szoveg")
    p.add_argument("--fajta", choices=FAJTAK)
    p.add_argument("--limit", type=int, default=20)
    p = sp.add_parser("lista")
    p.add_argument("--fajta", choices=FAJTAK)
    a = ap.parse_args(argv)
    c = connect(a.db)
    try:
        if a.cmd == "index":
            try:
                res = index_repo(c, a.repo)
            except ValueError as e:
                print(f"HIBA: {e}", file=sys.stderr)
                return 2
            print(json.dumps(res, ensure_ascii=False) if a.json else
                  f"vezérlők: {res['uj']} új, {res['frissult']} frissült, {res['torolt']} törölt, {res['valtozatlan']} változatlan")
        else:
            rows = search(c, a.szoveg, fajta=a.fajta, limit=a.limit) if a.cmd == "kereses" else listing(c, a.fajta)
            if a.json:
                print(json.dumps(rows, ensure_ascii=False))
            else:
                for r in rows:
                    print(f"[{r['fajta']}] {r['ut']} — {r['nev']}: {r['leiras'][:140]}")
    finally:
        c.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
