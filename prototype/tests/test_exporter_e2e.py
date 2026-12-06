import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from saudade.cli import main as cli_main
from saudade.elicitation import elicit_world_from_memory
from saudade.exporter import export_html_game
from saudade.si_loop import run_si_loop


class ExporterE2ETests(unittest.TestCase):
    def test_export_standalone_html_and_verify_js_syntax(self) -> None:
        spec = elicit_world_from_memory(
            "An underwater mermaid kingdom with glowing coral lanterns and sea shells."
        )
        loop_res = run_si_loop(spec)
        self.assertTrue(loop_res.converged)

        with tempfile.TemporaryDirectory() as tmp:
            out_html = Path(tmp) / "index.html"
            export_html_game(loop_res.spec, out_html)
            html_text = out_html.read_text(encoding="utf-8")

            self.assertIn('id="game-canvas"', html_text)
            self.assertIn("saudade-world-data", html_text)
            self.assertIn("Workshop Peer Reflection", html_text)

            # Extract embedded JSON and verify round-trip integrity
            m_json = re.search(
                r'<script id="saudade-world-data" type="application/json">(.*?)</script>',
                html_text,
                re.S,
            )
            self.assertIsNotNone(m_json)
            embedded = json.loads(m_json.group(1).replace("<\\/", "</"))
            self.assertEqual(embedded["id"], loop_res.spec["id"])
            self.assertEqual(len(embedded["venues"]), 3)
            self.assertNotIn("li.innerHTML =", html_text)

            # Extract inline game script and run `node --check` if Node is available
            scripts = re.findall(r"<script>(.*?)</script>", html_text, re.S)
            self.assertEqual(len(scripts), 1)
            node_bin = shutil.which("node")
            if node_bin:
                js_path = Path(tmp) / "game_check.js"
                js_path.write_text(scripts[0], encoding="utf-8")
                proc = subprocess.run([node_bin, "--check", str(js_path)], capture_output=True, text=True)
                self.assertEqual(proc.returncode, 0, msg=proc.stderr)

    def test_cli_end_to_end_with_hitl_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            hitl_file = tmp_dir / "hitl.json"
            hitl_file.write_text(
                json.dumps({"title": "Childhood Monsoon Courtyard", "mood": "afternoon"}),
                encoding="utf-8",
            )
            out_html = tmp_dir / "dist" / "index.html"
            out_spec = tmp_dir / "dist" / "world.json"

            code = cli_main(
                [
                    "--memory",
                    "Warm chai and rain on the stone courtyard at my grandparents home.",
                    "--image-caption",
                    "Raindrops on clay roof tiles",
                    "--hitl-json",
                    str(hitl_file),
                    "--out-html",
                    str(out_html),
                    "--out-spec",
                    str(out_spec),
                ]
            )
            self.assertEqual(code, 0)
            self.assertTrue(out_html.exists())
            self.assertTrue(out_spec.exists())
            saved = json.loads(out_spec.read_text(encoding="utf-8"))
            self.assertEqual(saved["title"], "Childhood Monsoon Courtyard")
            self.assertEqual(saved["mood"], "afternoon")


if __name__ == "__main__":
    unittest.main()
