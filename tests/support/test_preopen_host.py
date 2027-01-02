"""Synthetic fixtures only. No agents, daemon, database or credentials."""
import argparse
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

module = importlib.util.spec_from_file_location(
    "preopen", Path(__file__).resolve().parents[2] / "tools/inspect_preopen_host.py"
)
host = importlib.util.module_from_spec(module)
module.loader.exec_module(host)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class HostTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.pins = self.root / "pair"
        self.pins.write_text(" ".join(c * 40 for c in "abc") + "\n")
        self.proc = self.root / "proc"
        (self.proc / "net").mkdir(parents=True)
        (self.proc / "1").mkdir()
        (self.proc / "1/comm").write_text("systemd\n")
        for name in ("tcp", "tcp6"):
            (self.proc / "net" / name).write_text("sl local_address rem_address st\n")
        self.args = argparse.Namespace(config_dir=None, archive=None, image_id=None,
                                       export_sha256=None, tar_sha256=None)

    def export(self, classic=False, companion="b" * 40, user="node"):
        body = json.dumps({
            "os": "linux", "architecture": "amd64",
            "config": dict(User=user, Entrypoint=["node", "apps/world-api/dist/registered-main.js"],
                           Cmd=["/run/econmind/node.json"], Labels={
                               "org.opencontainers.image.revision": "a" * 40,
                               "io.econmind.companion.revision": companion,
                           }, Env=["SYNTHETIC_CANARY"]),
        }).encode()
        name = digest(body) + ".json" if classic else "blobs/sha256/" + digest(body)
        manifest = json.dumps([{"Config": name}]).encode()
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w") as tf:
            for key, data in [(name, body), ("manifest.json", manifest)]:
                info = tarfile.TarInfo(key)
                info.size = len(data)
                tf.addfile(info, io.BytesIO(data))
        raw = buf.getvalue()
        archive = gzip.compress(raw, mtime=0)
        self.args.archive = self.root / "image.tar.gz"
        self.args.archive.write_bytes(archive)
        self.args.image_id = "sha256:" + digest(body)
        self.args.export_sha256 = digest(archive)
        self.args.tar_sha256 = digest(raw)
        return len(archive), len(raw)

    def check(self):
        r = host.inspect(self.args, self.pins, self.proc)
        self.assertEqual("HOLD", r["release"])
        self.assertEqual("NOT_VERIFIED", r["loaded_image"])
        self.assertEqual("NOT_VERIFIED", r["service_health"])
        self.assertNotIn("SYNTHETIC_CANARY", json.dumps(r))
        return r

    def test_inventory_is_not_health(self):
        self.assertIs(self.check()["listener_4101"], False)
        self.assertEqual(self.check()["export"], "NOT_VERIFIED")
        path = self.proc / "net/tcp6"
        path.write_text(path.read_text() + "1: 0000:1005 0000:0000 0A\n")
        self.assertIs(self.check()["listener_4101"], True)
        path.write_text("unknown\n")
        self.assertIsNone(self.check()["listener_4101"])

    def test_config_only_stats(self):
        self.args.config_dir = self.root
        self.assertEqual("MISSING_OR_UNSUITABLE", self.check()["config_metadata"])
        (self.root / "node.json").write_bytes(b"SYNTHETIC_CANARY")
        self.assertEqual("REGULAR_FILE_ONLY", self.check()["config_metadata"])

    def test_both_export_layouts(self):
        for classic in (False, True):
            size = self.export(classic)
            result = self.check()
            self.assertEqual("MATCHES_SUPPLIED_DIGESTS", result["export"])
            self.assertEqual(size, (result["export_bytes"], result["tar_bytes"]))

    def test_crossed_or_missing_hashes(self):
        for field in ("tar_sha256", "export_sha256", "image_id"):
            self.export()
            setattr(self.args, field, "sha256:" + "e" * 64 if field == "image_id" else "e" * 64)
            self.assertIn("error", self.check())
        self.export()
        self.args.tar_sha256 = None
        self.assertIn("error", self.check())

    def test_wrong_pair_or_user_despite_matching_export(self):
        self.export(companion="c" * 40)
        self.assertIn("error", self.check())
        self.export(user="root")
        self.assertIn("error", self.check())

    def test_damaged_export_or_pin(self):
        self.export()
        self.args.archive.write_bytes(self.args.archive.read_bytes()[:-2])
        self.assertIn("error", self.check())
        self.pins.write_text("SYNTHETIC_CANARY\n")
        self.assertIn("error", self.check())


if __name__ == "__main__":
    unittest.main()
