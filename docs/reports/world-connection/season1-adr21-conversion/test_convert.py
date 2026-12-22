import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from convert import HERE, OUTPUT, REGISTER, Rejected, validate_country


def run_cli(*args):
    return subprocess.run(
        [sys.executable, "-B", str(HERE / "convert.py"), *map(str, args)],
        check=False, text=True, capture_output=True,
    )


class ConversionTest(unittest.TestCase):
    def setUp(self):
        with (REGISTER / "opening-data.jsonl").open(encoding="utf-8") as register:
            self.rows = [json.loads(next(register)) for _ in range(7)]

    def test_replay_committed_package(self):
        result = run_cli(HERE / "review-package", "--verify")
        self.assertEqual(result.returncode, 0, result.stderr)
        reported = json.loads(result.stdout)
        self.assertEqual(reported["records"], 490)
        self.assertFalse(reported["originalPackageRechecked"])

    def test_reject_missing_required_quantity(self):
        self.rows[1]["openingData"]["facilities"][0]["capacity"] = None
        with self.assertRaisesRegex(Rejected, "REQUIRED_QUANTITY.*capacity"):
            validate_country(self.rows, 1)

    def test_reject_wrong_region_relationship(self):
        self.rows[1]["openingData"]["facilities"][0]["regionId"] = "visual-territory-70-E1"
        with self.assertRaisesRegex(Rejected, "REGION_RELATION"):
            validate_country(self.rows, 1)

    def test_reject_reassigned_category_or_historical_status(self):
        self.rows[1]["recordId"] = self.rows[0]["recordId"]
        with self.assertRaisesRegex(Rejected, "RECORD_COVERAGE"):
            validate_country(self.rows, 1)
        self.rows[0]["formalAuthorization"]["originalVersion"] = "hypothetical"
        with self.assertRaisesRegex(Rejected, "HISTORICAL_STATUS_CHANGED"):
            validate_country(self.rows, 1)

    def test_reject_tampered_replay(self):
        with tempfile.TemporaryDirectory() as temp:
            package = Path(temp) / "review-package"
            shutil.copytree(HERE / "review-package", package)
            with (package / OUTPUT).open("ab") as stream:
                stream.write(b"\n")
            result = run_cli(package, "--verify")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stderr)["failures"], [
            {"code": "REPLAY_MISMATCH", "location": OUTPUT},
        ])

    def test_reject_wrong_original_without_creating_output(self):
        with tempfile.TemporaryDirectory() as temp:
            package = Path(temp)
            incoming = package / "parent/source-package/incoming-manifest.json"
            incoming.parent.mkdir(parents=True)
            incoming.write_text("{}", encoding="utf-8")
            output = package / "output"
            result = run_cli(output, "--original-package", package)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(output.exists())
        self.assertEqual(json.loads(result.stderr)["failures"], [
            {"code": "INPUT_SHA256_MISMATCH", "location": "parent/source-package/incoming-manifest.json"},
        ])
