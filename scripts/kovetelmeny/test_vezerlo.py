"""VEZERLO-REGISZTER-DB — a vezérlő-leltár (vezerlo.py) tesztjei ideiglenes adatbázison és hamis repón.

Futtatás (a repó gyökeréből, bytecode nélkül):
    python -B -m unittest discover -s scripts/kovetelmeny -p "test_*.py"
Minden adat fiktív (nyilvános repó): név, valódi e-mail-cím, titok nem szerepelhet.
"""
from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import vezerlo as V  # noqa: E402

SKILL = "---\nname: proba-skill\ndescription: Mikor: gyakorlóbank mérése és javítása.\n---\n\n# Próba\n"


class Vezerlo(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="vezerlo-teszt-"))
        self.db = str(self.dir / "kov.db")
        self.repo = self.dir / "repo"
        files = {
            ".agents/skills/proba-skill/SKILL.md": SKILL,
            ".claude/skills/proba-skill/SKILL.md": SKILL,
            "scripts/qa/kapu.mjs": "#!/usr/bin/env node\n// Kiadás előtti kapu: séma és tiltott minták ellenőrzése.\nconsole.log(1)\n",
            "source/scripts/measure/meres.mts": "/**\n * Futásköltség-alapvonal mérése (csak olvas).\n */\nexport {}\n",
            "scripts/ops/takarit.sh": "#!/usr/bin/env bash\n# Munkafa-higiénia: árva junctionök törlése.\nset -e\n",
            "scripts/kovetelmeny/seged.py": '"""Feladat-nyilvántartás segéd: lista exportja."""\n',
            ".claude/settings.json": json.dumps({"hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "node scripts/qa/hooks/check-destructive.mjs"}]}]}}),
            "AGENTS.md": "# WEBSULI ügynök-szabályok\n\n## Befejezési mandátum\n\nszöveg\n",
        }
        for rel, body in files.items():
            p = self.repo / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(body, encoding="utf-8")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def index(self):
        c = V.connect(self.db)
        try:
            return V.index_repo(c, str(self.repo))
        finally:
            c.close()

    def rows(self, fajta=None):
        c = V.connect(self.db)
        try:
            return V.listing(c, fajta)
        finally:
            c.close()

    def test_negy_fajta_indexelodik_es_idempotens(self):
        r = self.index()
        self.assertEqual(r["torolt"], 0)
        fajtak = {x["fajta"] for x in self.rows()}
        self.assertEqual(fajtak, {"skill", "szkript", "hook", "leiras"})
        skills = self.rows("skill")
        self.assertEqual([(s["nev"], s["ut"]) for s in skills],
                         [("proba-skill", ".agents/skills/proba-skill/SKILL.md"), ("proba-skill", ".claude/skills/proba-skill/SKILL.md")])
        self.assertIn("gyakorlóbank", skills[0]["leiras"])
        szk = {s["ut"]: s["leiras"] for s in self.rows("szkript")}
        self.assertEqual(szk["scripts/qa/kapu.mjs"], "Kiadás előtti kapu: séma és tiltott minták ellenőrzése.")
        self.assertEqual(szk["source/scripts/measure/meres.mts"], "Futásköltség-alapvonal mérése (csak olvas).")
        self.assertEqual(szk["scripts/ops/takarit.sh"], "Munkafa-higiénia: árva junctionök törlése.")
        self.assertEqual(szk["scripts/kovetelmeny/seged.py"], "Feladat-nyilvántartás segéd: lista exportja.")
        hook = self.rows("hook")[0]
        self.assertEqual(hook["nev"], "PreToolUse:Bash")
        self.assertIn("check-destructive.mjs", hook["leiras"])
        self.assertIn("Befejezési mandátum", [x["nev"] for x in self.rows("leiras")])
        again = self.index()
        self.assertEqual((again["uj"], again["frissult"], again["torolt"]), (0, 0, 0))
        self.assertEqual(again["valtozatlan"], len(self.rows()))

    def test_modositas_es_torles(self):
        self.index()
        (self.repo / "scripts/ops/takarit.sh").unlink()
        (self.repo / "scripts/qa/kapu.mjs").write_text("// Új leírás: kapu.\n", encoding="utf-8")
        r = self.index()
        self.assertEqual((r["frissult"], r["torolt"]), (1, 1))
        szk = {s["ut"]: s["leiras"] for s in self.rows("szkript")}
        self.assertNotIn("scripts/ops/takarit.sh", szk)
        self.assertEqual(szk["scripts/qa/kapu.mjs"], "Új leírás: kapu.")

    def test_kereses_rangsorol_es_szur(self):
        self.index()
        c = V.connect(self.db)
        try:
            hits = V.search(c, "junctionök")
            self.assertEqual(hits[0]["ut"], "scripts/ops/takarit.sh")
            self.assertEqual([h["fajta"] for h in V.search(c, "gyakorlóbank", fajta="skill")], ["skill", "skill"])
            self.assertEqual(V.search(c, "gyakorlóbank", fajta="hook"), [])
        finally:
            c.close()

    def test_titok_maszkolva(self):
        (self.repo / "scripts/qa/titok.mjs").write_text("// Belépés: password=pelda-ertek-123\n", encoding="utf-8")
        self.index()
        szk = {s["ut"]: s["leiras"] for s in self.rows("szkript")}
        self.assertNotIn("pelda-ertek-123", szk["scripts/qa/titok.mjs"])


if __name__ == "__main__":
    unittest.main()
