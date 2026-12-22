"""Build a non-runtime Season 1 opening-data register from the public source tables."""
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import sys

VERSION = "BALANCED_2026_09_28_V1"
FINGERPRINT = "sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a"
REVISION = "4831f00cb0006141f19d28a1e8b51dd0dbabbefd"
ROOT = "artifacts/world-balanced-candidate-v1"
FILES = ("countries", "entities", "facilities", "deposits", "license-proposals",
         "water-allocations", "power", "employment", "population-services")
CATEGORIES = (
    ("countryAllocationAndSeats", ("countries", "entities"), ("playerSeatAppointments",)),
    ("facilityOperations", ("facilities",), ("operativeFacilityAuthorization",)),
    ("mineralExtraction", ("deposits", "license-proposals"), ("effectiveMiningGrants",)),
    ("waterRights", ("water-allocations",), ("grantedWaterRights",)),
    ("gridAndPower", ("power",), ("effectiveGridConnectionAndSupply",)),
    ("employmentAndWages", ("employment",), ("wageSchedule", "activeEmploymentContracts")),
    ("publicServiceAssets", ("population-services",), ("effectiveAssetOwnerAndOperation",)),
)
# Map coordinates and obsolete embedded map objects are not needed for this register.
EXCLUDE = {"point", "capitalPointProposal", "legacyRecord"}

def build(source: Path, out: Path):
    checksums = {x["path"]: x for x in json.loads((source / "CHECKSUMS.json").read_bytes())}
    group, refs = {}, {}
    for name in FILES:
        rel = f"data/{name}.json"
        raw = (source / rel).read_bytes()
        digest = sha256(raw).hexdigest()
        assert checksums[rel]["sha256"] == digest and checksums[rel]["bytes"] == len(raw), rel
        refs[name] = {"path": f"{ROOT}/{rel}", "sha256": digest}
        keyed = defaultdict(list)
        for v in json.loads(raw):
            key = v["id"] if name == "countries" else v["countryId"]
            keyed[key].append({k: value for k, value in v.items() if k not in EXCLUDE})
        group[name] = keyed
    country_keys = {f"visual-territory-{n:02d}" for n in range(1, 71)}
    assert all(set(keyed) == country_keys for keyed in group.values())
    assert all(len(items) == 1 for file in ("countries", "power", "employment") for items in group[file].values())
    assert all(len(items) == 5 for items in group["entities"].values())
    rows = []
    for number in range(1, 71):
        short = f"{number:02d}"
        key = f"visual-territory-{short}"
        c = group["countries"][key][0]
        assert c["number"] == short
        for category, names, unresolved in CATEGORIES:
            rows.append({
                "recordId": f"COUNTRY_{short}:{category}",
                "countryNumber": number,
                "countryId": f"COUNTRY_{short}",
                "countryName": c["name"],
                "sourceCountryId": key,
                "category": category,
                "openingDataStatus": "COPIED_FROM_SELECTED_SCENARIO_NOT_RUNTIME_AUTHORITY",
                "openingData": {n: group[n][key] for n in names},
                "sourceRefs": [{"table": name, "countryKey": key} for name in names],
                "unverifiedOrMissing": {key: None for key in unresolved},
                "formalAuthorization": {
                    "status": "待补",
                    "originalUrl": None,
                    "originalVersion": None,
                    "approverOrResponsibleParty": None,
                    "effectiveAt": None,
                    "expiresAt": None,
                    "effectiveReadback": None,
                },
            })
    assert len(rows) == len({r["recordId"] for r in rows}) == 490
    assert set(Counter(x["countryId"] for x in rows).values()) == {7}
    assert set(Counter(x["category"] for x in rows).values()) == {70}
    assert all(all(r["openingData"].values()) for r in rows)
    assert all(r["formalAuthorization"]["status"] == "待补" for r in rows)
    assert {r["countryName"] for r in rows if r["countryNumber"] == 70} == {"Rhea"}
    out.mkdir(parents=True, exist_ok=True)
    compact = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    encoded = ("\n".join(compact(r) for r in rows) + "\n").encode()
    (out / "opening-data.jsonl").write_bytes(encoded)
    manifest = {
        "schemaVersion": "season1-opening-data-register-v1",
        "scope": "NON_RUNTIME_SCENARIO_DATA_REGISTER",
        "sourcePackage": VERSION,
        "sourceCommit": REVISION,
        "selectedSeedFingerprint": FINGERPRINT,
        "countryCount": 70, "categoriesPerCountry": 7, "recordCount": 490,
        "formallyAuthorizedRecords": 0, "productionAdmission": "NOT_ESTABLISHED",
        "sources": refs,
        "dataSha256": sha256(encoded).hexdigest(),
        "categoryCounts": dict(Counter(r["category"] for r in rows)),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
