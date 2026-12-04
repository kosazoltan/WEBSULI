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
        self.assertTrue(hook["nev"].startswith("PreToolUse:Bash"), hook["nev"])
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


    # --- review #764 ---
    def test_azonos_matcher_minden_hookja_megmarad(self):
        hooks = {"PreToolUse": [
            {"matcher": "Bash", "hooks": [{"type": "command", "command": "node scripts/qa/hooks/check-destructive.mjs"}]},
            {"matcher": "Bash", "hooks": [{"type": "command", "command": "node scripts/qa/hooks/check-audit-ok.mjs"},
                                          {"type": "command", "command": "node scripts/qa/hooks/check-quality-gates.mjs"}]},
        ]}
        (self.repo / ".claude/settings.json").write_text(json.dumps({"hooks": hooks}), encoding="utf-8")
        self.index()
        leirasok = " ".join(h["leiras"] for h in self.rows("hook"))
        for script in ("check-destructive.mjs", "check-audit-ok.mjs", "check-quality-gates.mjs"):
            self.assertIn(script, leirasok)
        self.assertEqual(len(self.rows("hook")), 3)

    def test_rossz_repo_nem_torli_a_regisztert(self):
        self.index()
        before = len(self.rows())
        c = V.connect(self.db)
        try:
            with self.assertRaises(ValueError):
                V.index_repo(c, str(self.dir / "nincs-ilyen-repo"))
        finally:
            c.close()
        self.assertEqual(len(self.rows()), before)

    def test_hibas_settings_megorzi_a_hookokat(self):
        self.index()
        (self.repo / ".claude/settings.json").write_text("{ hibás json", encoding="utf-8")
        r = self.index()
        self.assertEqual(r["torolt"], 0)
        self.assertEqual(len(self.rows("hook")), 1)

    def test_shebang_utani_docstring(self):
        (self.repo / "scripts/kovetelmeny/sheb.py").write_text('#!/usr/bin/env python3\n"""Shebang utáni modulleírás."""\n', encoding="utf-8")
        self.index()
        szk = {s["ut"]: s["leiras"] for s in self.rows("szkript")}
        self.assertEqual(szk["scripts/kovetelmeny/sheb.py"], "Shebang utáni modulleírás.")

    def test_erzekeny_nev_nem_kerul_a_db_be(self):
        (self.repo / "AGENTS.md").write_text("# Szabályok\n\n## Belépés password=pelda-ertek-123\n", encoding="utf-8")
        self.index()
        self.assertFalse(any("pelda-ertek-123" in (x["nev"] + x["ut"] + x["leiras"]) for x in self.rows()))

    def test_kovetelmeny_db_kornyezeti_valtozo(self):
        import os
        env_db = str(self.dir / "env.db")
        old = os.environ.get("KOVETELMENY_DB")
        os.environ["KOVETELMENY_DB"] = env_db
        try:
            import contextlib, io
            with contextlib.redirect_stdout(io.StringIO()):
                V.main(["index", "--repo", str(self.repo)])
        finally:
            if old is None:
                os.environ.pop("KOVETELMENY_DB", None)
            else:
                os.environ["KOVETELMENY_DB"] = old
        c = V.connect(env_db)
        try:
            self.assertGreater(len(V.listing(c)), 0)
        finally:
            c.close()

if __name__ == "__main__":
    unittest.main()
