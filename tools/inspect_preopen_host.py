#!/usr/bin/env python3
"""Read-only host inventory for the registered Node. Always HOLD.

Run from the reviewed checkout. The optional inputs come from a separately
authenticated build record. Never set them from the file being checked.
No Docker or systemd client, subprocess, socket, config body or startup.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tarfile
import zlib

PAIR = Path(__file__).resolve().parents[1] / "deploy/registered-node/ci-pair.txt"
LIMIT = 1024 * 1024


class DigestReader:
    def __init__(self, stream):
        self.stream = stream
        self.count = 0
        self.hash = hashlib.sha256()

    def read(self, size):
        data = self.stream.read(size)
        self.count += len(data)
        self.hash.update(data)
        return data


def require(condition):
    if not condition:
        raise ValueError("unverified input")


def read_pair(path):
    data = path.read_bytes()
    require(re.fullmatch(rb"[0-9a-f]{40} [0-9a-f]{40} [0-9a-f]{40}\n", data))
    return data.decode("ascii").split()


def unique(items):
    obj = dict(items)
    require(len(obj) == len(items))
    return obj


def inspect_export(path, expected, pair):
    image, compressed, uncompressed = expected
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", image))
    require(all(re.fullmatch(r"[0-9a-f]{64}", d) for d in (compressed, uncompressed)))
    config_paths = {image[7:] + ".json", "blobs/sha256/" + image[7:]}
    files = {}
    require(stat.S_ISREG(path.lstat().st_mode))
    with path.open("rb") as src:
        packed = DigestReader(src)
        with gzip.GzipFile(fileobj=packed, mode="rb") as gz:
            raw = DigestReader(gz)
            # Stream the export once. Never extract layers onto the host.
            with tarfile.open(fileobj=raw, mode="r|", bufsize=LIMIT) as tf:
                for entry in tf:
                    name = entry.name
                    if name == "manifest.json" or name in config_paths:
                        require(entry.isfile() and 0 < entry.size <= LIMIT and name not in files)
                        files[name] = tf.extractfile(entry).read()
            while raw.read(LIMIT):
                pass
        require(packed.hash.hexdigest() == compressed and raw.hash.hexdigest() == uncompressed)
    manifest = json.loads(files["manifest.json"], object_pairs_hook=unique)
    require(isinstance(manifest, list) and len(manifest) == 1 and len(files) == 2)
    name = manifest[0]["Config"]
    require(name in config_paths and hashlib.sha256(files[name]).hexdigest() == image[7:])
    obj = json.loads(files[name], object_pairs_hook=unique)
    cfg = obj["config"]
    labels = cfg["Labels"]
    require(labels["org.opencontainers.image.revision"] == pair[0])
    require(labels["io.econmind.companion.revision"] == pair[1])
    require((obj["os"], obj["architecture"], cfg["User"]) == ("linux", "amd64", "node"))
    require(cfg["Entrypoint"] == ["node", "apps/world-api/dist/registered-main.js"])
    require(cfg["Cmd"] == ["/run/econmind/node.json"])
    return dict(image_id=image, export_sha256=compressed, export_bytes=packed.count,
                tar_sha256=uncompressed, tar_bytes=raw.count)


def listener(proc):
    # Report any conflicting TCP listener in this network namespace, even a
    # wildcard bind. A missing kernel table gives no proof of an idle port.
    for table in ("net/tcp", "net/tcp6"):
        lines = (proc / table).read_text(encoding="ascii").splitlines()
        require(lines and "local_address" in lines[0])
        for row in lines[1:]:
            fields = row.split()
            if fields[3] == "0A" and int(fields[1].split(":")[1], 16) == 4101:
                return True
    return False


def inspect(args, pair_file=PAIR, proc=Path("/proc")):
    out = dict(release="HOLD", service_health="NOT_VERIFIED", loaded_image="NOT_VERIFIED",
               export="NOT_VERIFIED", listener_4101=None, config_metadata="NOT_VERIFIED")
    try:
        pair = read_pair(pair_file)
        out.update(world=pair[0], companion=pair[1], migrations_tree=pair[2])
        out["linux_amd64"] = (os.uname().sysname, os.uname().machine) == ("Linux", "x86_64")
        out["systemd_pid1"] = (proc / "1/comm").read_text().strip() == "systemd"
        try:
            out["listener_4101"] = listener(proc)
        except (OSError, ValueError, IndexError):
            pass
        if args.config_dir:
            try:
                folder = Path(args.config_dir)
                require(folder.is_absolute() and stat.S_ISDIR(folder.lstat().st_mode))
                info = (folder / "node.json").lstat()
                require(stat.S_ISREG(info.st_mode) and info.st_size > 0 and not info.st_mode & 0o022)
                out["config_metadata"] = "REGULAR_FILE_ONLY"
            except (OSError, ValueError):
                out["config_metadata"] = "MISSING_OR_UNSUITABLE"
        evidence = (args.image_id, args.export_sha256, args.tar_sha256)
        if args.archive or any(evidence):
            require(args.archive and all(evidence))
            out.update(inspect_export(Path(args.archive), evidence, pair))
            out["export"] = "MATCHES_SUPPLIED_DIGESTS"
    except (OSError, EOFError, zlib.error, tarfile.TarError, KeyError, ValueError,
            IndexError, TypeError, RecursionError, OverflowError):
        out["error"] = "INPUT_MISSING_OR_MISMATCHED"
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    for option in ("config-dir", "archive", "image-id", "export-sha256", "tar-sha256"):
        parser.add_argument("--" + option)
    report = inspect(parser.parse_args())
    print(json.dumps(report, sort_keys=True))
    # Inventory cannot establish custody, approval, DB state or service readiness.
    raise SystemExit(2)
