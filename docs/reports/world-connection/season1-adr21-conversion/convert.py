"""Package and replay the selected Season 1 simulation files under ADR-21."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import tempfile


HERE = Path(__file__).resolve().parent
REGISTER = HERE.parent / "season1-opening-data-490"
REPOSITORY = HERE.parents[3]
sys.path.insert(0, str(REGISTER))
from build import CATEGORIES, FINGERPRINT, REVISION, ROOT, VERSION, build


RULE = "ADR-21_SEASON_1_SIMULATION_FILE_CONVERSION"
WORLD = "WORLD_POSTWAR_GCU_OPENING_20261029_V1"
SEED = "SEED_POSTWAR_GCU_OPENING_20261029_V1"
PARENT = "sha256:cfc55796562b44bd616f33082cbbafd9dbd43d58733a24ac550339cbc8376274"
COUNTRIES = {f"COUNTRY_{number:02d}" for number in range(1, 71)}
PINS = {
    "docs/architecture/decisions/ADR-21.md": "7765a96175b80dd734b2d771d93a6332a36044314717449d148941e728e4908e",
    "manifest.json": "dddb1085a53bf0879f3db883153e51324cbc90f209820a70b788a8ded5aae2f6",
    "opening-data.jsonl": "16dc2c038340fe959727758d2ecca8add768aff7e9d937d8293b2bee480a61ad",
    "CHECKSUMS.json": "88dd44478f97d2e8893a4f11b3aaf96e256bdb13248aca0d08f097fabe10d315",
}
ORIGINAL = {
    "parent/source-package/incoming-manifest.json": "6f0cc4fe3dfb8a2484a3e01a55b26db91c2bdf6097d1684900222fbaf97a4213",
    "parent/final-seed.json": "ee2f777126e9050ce7139e2d9d9e24d2ec7305de95b8380d3e4c35fc4edb314f",
    "child/candidate-seed.json": "835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f",
    "child/receipts.json": "7d37e721da1021b290d8a1464e4fec096046efe623c2a5d12ee719a28fba5ae6",
}
OUTPUT = "season1-production-simulation.jsonl"
SCHEMA = "season1-adr21-conversion-v1"
# Required scenario fields, in addition to byte-for-byte projection equivalence.
REQUIRED = {
    "countries": ("id name number governmentId operatorId", "population"),
    "entities": ("id countryId economyId role", ""),
    "facilities": ("id countryId regionId operatorId ownerId", "capacity"),
    "deposits": ("id countryId regionId commodityId", "recoverableRemaining runtimeExtractionPerDay"),
    "license-proposals": ("id countryId grantorId holderId status", ""),
    "water-allocations": ("regionId countryId basinId rightsStatus", "allocatedM3Day"),
    "power": ("id countryId status", "solarMW windMW averageDemandMW averageDeliveredMW"),
    "employment": ("countryId", "labourForce employed unemployed"),
    "population-services": ("id countryId regionId sourceStatus", "population"),
}


class Rejected(ValueError):
    def __init__(self, code, location):
        self.failure = {"code": code, "location": location}
        super().__init__(f"{code}: {location}")


def require(valid, code, location):
    if not valid:
        raise Rejected(code, location)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def check_file(root, location, expected):
    with (root / location).open("rb") as source:
        actual = hashlib.file_digest(source, "sha256").hexdigest()
    require(actual == expected, "INPUT_SHA256_MISMATCH", location)


def verify_original(package, register):
    for location, sha in ORIGINAL.items():
        check_file(package, location, sha)
    original_tables = package / "parent/source-package"
    check_file(original_tables, f"{ROOT}/CHECKSUMS.json", PINS["CHECKSUMS.json"])
    for source in register["sources"].values():
        check_file(original_tables, source["path"], source["sha256"])

    receipts = json.loads((package / "child/receipts.json").read_bytes())
    require(len(receipts) == 70 and {r["countryId"] for r in receipts} == COUNTRIES,
            "ORIGINAL_COUNTRY_COVERAGE", "child/receipts.json")
    for receipt in receipts:
        require((receipt["worldId"], receipt["seedId"], receipt["parentSeedFingerprint"])
                == (WORLD, SEED, PARENT), "ORIGINAL_RECEIPT_SCOPE", receipt["countryId"])


def validate_country(rows, number):
    short = f"{number:02d}"
    country, source_key = f"COUNTRY_{short}", f"visual-territory-{short}"
    tables = {}
    for row, (category, names, unknown) in zip(rows, CATEGORIES, strict=True):
        record_id = f"{country}:{category}"
        require((row["recordId"], row["countryId"], row["countryNumber"], row["category"], row["sourceCountryId"])
                == (record_id, country, number, category, source_key), "RECORD_COVERAGE", record_id)
        require(tuple(row["openingData"]) == names and row["sourceRefs"] == [
            {"table": name, "countryKey": source_key} for name in names
        ], "SOURCE_RELATION", record_id)
        require(row["unverifiedOrMissing"] == dict.fromkeys(unknown) and
                row["formalAuthorization"]["status"] == "待补" and
                all(value is None for key, value in row["formalAuthorization"].items() if key != "status"),
                "HISTORICAL_STATUS_CHANGED", record_id)
        for name, records in row["openingData"].items():
            text_fields, numeric_fields = REQUIRED[name]
            require(isinstance(records, list) and records, "MISSING_TABLE_RECORDS", f"{record_id}/{name}")
            for position, item in enumerate(records, 1):
                location = f"{record_id}/{name}/{position}"
                require(item.get("id" if name == "countries" else "countryId") == source_key,
                        "COUNTRY_RELATION", location)
                for field in text_fields.split():
                    require(isinstance(item.get(field), str) and item[field], "REQUIRED_TEXT", f"{location}/{field}")
                for field in numeric_fields.split():
                    require(type(item.get(field)) in (int, float) and item[field] >= 0,
                            "REQUIRED_QUANTITY", f"{location}/{field}")
            tables[name] = records

    profile, = tables["countries"]
    require(profile["number"] == short and all(row["countryName"] == profile["name"] for row in rows),
            "COUNTRY_NAME_RELATION", country)
    require(number != 70 or profile["name"] == "Rhea", "RHEA_COUNTRY_RELATION", country)
    regions, entities = set(profile["regionIds"]), {item["id"] for item in tables["entities"]}
    licences = {item["id"] for item in tables["license-proposals"]}
    require({profile["governmentId"], profile["operatorId"]} <= entities, "PROFILE_ENTITY_RELATION", country)
    for table in ("facilities", "deposits", "water-allocations", "population-services"):
        for item in tables[table]:
            require(item["regionId"] in regions, "REGION_RELATION", f"{country}/{table}/{item.get('id', item['regionId'])}")
    for facility in tables["facilities"]:
        location = f"{country}/facilities/{facility['id']}"
        require({facility["operatorId"], facility["ownerId"]} <= entities, "FACILITY_ENTITY_RELATION", location)
        require(facility["licenseIdProposal"] is None or facility["licenseIdProposal"] in licences,
                "FACILITY_LICENCE_RELATION", location)
        require(facility["runtimeOperational"] is False, "FACILITY_ACTIVATION", location)
    for licence in tables["license-proposals"]:
        require({licence["grantorId"], licence["holderId"]} <= entities,
                "LICENCE_ENTITY_RELATION", f"{country}/license-proposals/{licence['id']}")
    employment, = tables["employment"]
    require(employment["employed"] + employment["unemployed"] == employment["labourForce"],
            "EMPLOYMENT_TOTAL", country)


def encode(record, pretty=False):
    options = {"indent": 2} if pretty else {"separators": (",", ":")}
    return (json.dumps(record, ensure_ascii=False, allow_nan=False, **options) + "\n").encode()


def convert(converted_at, original=None):
    rule_path = "docs/architecture/decisions/ADR-21.md"
    # Pin the Prettier-formatted checkout separately from the original ADR
    # bytes recorded in the already-frozen conversion manifest.
    check_file(REPOSITORY, rule_path, "1ba712b5694916c467ef1944fdad7b3d1017d04aaf75cc81d7339ce182e30a4e")
    for name in ("manifest.json", "opening-data.jsonl"):
        check_file(REGISTER, name, PINS[name])
    register = json.loads((REGISTER / "manifest.json").read_bytes())
    check_file(REPOSITORY / ROOT, "CHECKSUMS.json", PINS["CHECKSUMS.json"])
    for source in register["sources"].values():
        check_file(REPOSITORY, source["path"], source["sha256"])
    if original is not None:
        verify_original(original, register)

    # Reuse #220's existing source-table projection, including intentional omissions.
    with tempfile.TemporaryDirectory() as temp:
        generated = Path(temp)
        build(REPOSITORY / ROOT, generated)
        for name in ("manifest.json", "opening-data.jsonl"):
            check_file(generated, name, PINS[name])
        lines = (generated / "opening-data.jsonl").read_bytes().splitlines()
    rows = [json.loads(line) for line in lines]
    require(len(rows) == 490, "RECORD_COUNT", "opening-data.jsonl")
    for index in range(70):
        start = index * len(CATEGORIES)
        validate_country(rows[start:start + len(CATEGORIES)], index + 1)

    output = b"".join(encode({**row, "conversion": {
        "basis": RULE, "sourceLine": index, "sourceLineSha256": digest(line),
    }}) for index, (row, line) in enumerate(zip(rows, lines, strict=True), 1))
    manifest = {
        "schemaVersion": SCHEMA,
        "classification": "SEASON_1_PRODUCTION_SIMULATION_FILES_FOR_RELEASE_REVIEW",
        "convertedAt": converted_at,
        "scope": {"season": 1, "worldId": WORLD, "seedId": SEED, "seedFingerprint": FINGERPRINT},
        "rule": {"id": RULE, "path": rule_path, "sha256": PINS[rule_path],
                 "commit": "b2a05c951245d815ee7f3611ac52c50480585e88", "validThrough": "SEASON_1_END"},
        "source": {
            "packageVersion": VERSION, "sourceCommit": REVISION,
            "registerCommit": "f6159767e75df1d0d579acc58f5a68a91370feec",
            "registerManifestSha256": PINS["manifest.json"], "registerDataSha256": PINS["opening-data.jsonl"],
            "sourceChecksumsSha256": PINS["CHECKSUMS.json"], "tables": register["sources"],
        },
        "openingLineage": {
            "parentSeedFingerprint": PARENT, "originalFilesSha256": ORIGINAL,
            "officialLoaderEvidence": "https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47340285850/job/145066060662",
            "officialLoaderEvidenceScope": "EXACT_ARCHIVED_SEED_AND_70_RECEIPTS",
        },
        "output": {"path": OUTPUT, "sha256": digest(output), "bytes": len(output), "records": len(rows)},
        "validation": {
            "status": "PASS", "countryCount": 70, "categoriesPerCountry": len(CATEGORIES),
            "categoryCounts": dict(Counter(row["category"] for row in rows)),
            "sourceRecordCount": sum(len(items) for row in rows for items in row["openingData"].values()),
            "historicalPendingPreserved": len(rows), "failures": [],
        },
        "release": {
            "status": "AWAITING_PROTECTED_RELEASE_REVIEW", "targetBinding": None, "approvalReference": None,
            "importReceipt": None, "independentReadback": None,
        },
    }
    return {OUTPUT: output, "conversion-manifest.json": encode(manifest, pretty=True)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--verify", action="store_true", help="Replay the committed conversion using frozen public inputs")
    parser.add_argument("--original-package", type=Path, help="Root containing the preserved parent/ and child/ opening inputs")
    args = parser.parse_args()
    if not args.verify and args.original_package is None:
        parser.error("--original-package is required to create a conversion")
    try:
        if args.verify:
            converted_at = json.loads((args.directory / "conversion-manifest.json").read_bytes())["convertedAt"]
            timestamp = datetime.strptime(converted_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            require(timestamp.strftime("%Y-%m-%dT%H:%M:%SZ") == converted_at,
                    "CONVERSION_TIME_FORMAT", "conversion-manifest.json/convertedAt")
        else:
            converted_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        artifacts = convert(converted_at, args.original_package)
        if args.verify:
            for name, raw in artifacts.items():
                require((args.directory / name).read_bytes() == raw, "REPLAY_MISMATCH", name)
        else:
            args.directory.mkdir()
            for name, raw in artifacts.items():
                (args.directory / name).write_bytes(raw)
    except Rejected as error:
        print(json.dumps({"status": "REJECTED", "failures": [error.failure]}), file=sys.stderr)
        return 1
    except (AssertionError, OSError, TypeError, ValueError, KeyError) as error:
        print(json.dumps({"status": "REJECTED", "failures": [
            {"code": "CONVERSION_INPUT_INVALID", "type": type(error).__name__, "detail": str(error)},
        ]}), file=sys.stderr)
        return 1
    print(json.dumps({"status": "PASS", "records": 490, "outputSha256": digest(artifacts[OUTPUT]),
                      "originalPackageRechecked": args.original_package is not None}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
