import importlib.util
from pathlib import Path
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "ci/next-beta-version.py"
SPEC = importlib.util.spec_from_file_location("next_beta_version", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)
next_beta = MODULE.next_beta


class NextBetaVersionTest(unittest.TestCase):
    def test_first_beta(self):
        self.assertEqual(next_beta("release/3.0", ["v2.34.57"], []), ("v3.0.0-beta.1", ""))

    def test_increments_numerically(self):
        tags = ["v3.0.0-beta.2", "v3.0.0-beta.10", "v3.0.0-beta.9", "v3.1.0-beta.40"]
        self.assertEqual(
            next_beta("release/3.0", tags, ["v2.34.57"]), ("v3.0.0-beta.11", "v3.0.0-beta.10")
        )

    def test_rerun_keeps_existing_beta(self):
        self.assertIsNone(next_beta("release/3.0", ["v3.0.0-beta.1"], ["v3.0.0-beta.1"]))

    def test_stops_after_stable_release(self):
        self.assertIsNone(next_beta("release/3.0", ["v3.0.0-beta.4", "v3.0.0"], []))

    def test_rejects_other_branches(self):
        for branch in ("main", "release/3", "release/3.0/x", "feat/chat"):
            with self.subTest(branch), self.assertRaises(ValueError):
                next_beta(branch, [], [])


if __name__ == "__main__":
    unittest.main()
