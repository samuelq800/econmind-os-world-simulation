#!/usr/bin/env python3
"""Offline official Season 1 complete opening inventory, never a database writer.

The release and two source hashes are fixed. Packets are local review inputs only.
PostgreSQL independently computes JSONB digests before constructing a bounded
registrar. Never use the packets as an authority or modify the legacy 1120 guard.
"""
import argparse
import collections
import decimal
import hashlib
import json
import zipfile
from pathlib import Path

RELEASE_SHA = "2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72"
CHILD_SHA = "835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f"
CANONICAL_SHA = "fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4"
FINGERPRINT = "sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a"
FINANCIAL = "SOURCE_POSTWAR_FINANCIAL_V1"
SUPPLY = "POSTWAR_SUPPLY_SOURCE_02C3D68F539B5E945DFA99AA9BC4536FC4ACAD34"
SOURCES = {
    FINANCIAL: "sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e",
    SUPPLY: "sha256:3df2e5ffc29cf305fd6dd735551cf37caa87e4fddcad619fdbf17beaa208a799",
}
ADOPTION_CONTEXT = {"SOURCE_POSTWAR_OPERATING_V1": "sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc"}
COUNTRIES = tuple(f"COUNTRY_{n:02d}" for n in range(1, 71))

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def no_duplicates(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "DUPLICATE_JSON_KEYS")
    return result

def load(value):
    return json.loads(value, parse_float=decimal.Decimal, object_pairs_hook=no_duplicates)

def encode(value):
    if isinstance(value, decimal.Decimal):
        require(value.is_finite(), "NONFINITE")
        return str(value)
    if isinstance(value, list):
        return "[" + ",".join(encode(x) for x in value) + "]"
    if isinstance(value, dict):
        return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + encode(value[k]) for k in sorted(value)) + "}"
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)

def derive(root):
    require(root.get("fingerprint") == FINGERPRINT, "FINGERPRINT_HEADER")
    intent = dict(root)
    del intent["fingerprint"]
    canonical = encode(intent).encode("utf-8")
    require(sha(canonical) == CANONICAL_SHA and "sha256:" + sha(b"SHA-256\n" + canonical) == FINGERPRINT, "CANONICAL_SEED_MISMATCH")
    del canonical, intent
    sources = root["sources"]
    source_map = {s["sourceId"]: s for s in sources}
    require(len(sources) == len(source_map) == 74, "SOURCE_ROSTER")
    for sid, expected in (SOURCES | ADOPTION_CONTEXT).items():
        s = source_map[sid]
        payload = s["canonicalPayload"]
        require(isinstance(payload, str), "SOURCE_PAYLOAD_TYPE")
        require(s["payloadHash"] == expected and "sha256:" + sha(('SHA-256\n{"payload":' + payload + '}').encode("utf-8")) == expected, "SOURCE_PAYLOAD_MISMATCH")
        require(encode(load(payload)) == payload, "SOURCE_CANONICAL_MISMATCH")
    # Operating adoption context is independently verified but is not a direct row source.
    rows = root["inventoryEntries"]
    require(len(rows) == 863, "COMPLETE_ENTRY_COUNT")
    ids = [r["entryId"] for r in rows]
    require(len(set(ids)) == len(ids) and all(isinstance(x, str) and x for x in ids), "ENTRY_ID_ROSTER")
    by_country = collections.defaultdict(list)
    counts = collections.Counter()
    for row in rows:
        require(set(row) == {"entryId", "sourceId", "account", "quantity"}, "ENTRY_SHAPE")
        c = row["account"]["countryId"]
        require(c in COUNTRIES and row["sourceId"] in SOURCES and row["account"]["worldId"] == root["worldId"], "ENTRY_SCOPE")
        counts[row["sourceId"]] += 1
        by_country[c].append(row)
    require(counts == {FINANCIAL: 619, SUPPLY: 244} and set(by_country) == set(COUNTRIES), "SOURCE_COUNTS")
    result = []
    for country in COUNTRIES:
        full = sorted(by_country[country], key=lambda x: x["entryId"])
        legacy = [x for x in full if x["sourceId"] == FINANCIAL]
        require(0 < len(legacy) < len(full) <= 100, "COUNTRY_COUNT")
        require(len(encode(full).encode("utf-8")) <= 48000, "COUNTRY_CAPACITY")
        result.append({"countryId": country, "full": full, "legacy": legacy})
    return {"schemaVersion": "postwar-complete-opening-inventory-chunked-review-v1",
            "authority": "NONE", "worldId": root["worldId"], "seedId": root["seedId"],
            "rawChildSha256": CHILD_SHA, "canonicalSeedSha256": CANONICAL_SHA,
            "seedFingerprint": FINGERPRINT, "sourceHashes": SOURCES,
            "countries": result}

def trade_h0_counts(root):
    """Observe only the verified opening. Account ownership is not spend authority."""
    # Mirrors the country + holder + CASH key in postwar-narrow-trade-current-source.ts.
    # Count each account once even when it participates in multiple journal legs.
    cash = collections.defaultdict(set)
    for batch in root["financialBatches"]:
        for leg in batch["legs"]:
            a = leg["account"]
            if (a["accountClass"] == "CASH" and a["currency"] == "GCU"
                    and a["claimId"] is None and a["counterpartyEntityId"] is None):
                cash[a["countryId"], a["ownerId"]].add(a["accountId"])

    grain = collections.defaultdict(list)
    for row in root["inventoryEntries"]:
        a, q = row["account"], row["quantity"]
        if (a["commodityId"] == "GRAIN" and a["bucket"] == "AVAILABLE"
                and a["reservationId"] is None and a["shipmentId"] is None
                and a["unit"] == q["unit"] and decimal.Decimal(q["amount"]) > 0):
            grain[a["countryId"]].append(a["titleHolderId"])

    source = next(s for s in root["sources"] if s["sourceId"] == FINANCIAL)
    countries = load(source["canonicalPayload"])["assembly"]["countries"]
    roster = {c["countryId"]: c["roster"] for c in countries}
    require(len(countries) == len(roster) == 70 and set(roster) == set(COUNTRIES), "TRADE_H0_ROSTER")
    owners = {c: holders[0] for c, holders in grain.items() if len(holders) == 1}
    return {
        "authority": "NONE",
        "countries": len(roster),
        "singleAvailableGrainBatch": len(owners),
        "operatorHoldsGrain": sum(holder == roster[c]["operator"] for c, holder in owners.items()),
        "grainHolderGcuCashAccount": sum(len(cash[c, holder]) == 1 for c, holder in owners.items()),
        "governmentGcuCashAccount": sum(len(cash[c, r["government"]]) == 1 for c, r in roster.items()),
        "bankGcuCashAccount": sum(len(cash[c, r["bank"]]) == 1 for c, r in roster.items()),
        "tradeRightsSourcesInSeed": sum(
            load(s["canonicalPayload"]).get("schemaVersion") == "postwar-narrow-trade-operating-rights-v1"
            for s in root["sources"]),
    }

def main():
    p = argparse.ArgumentParser(allow_abbrev=False)
    p.add_argument("--release", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    with args.release.open("rb") as f:
        require(sha(f.read()) == RELEASE_SHA, "RELEASE_MISMATCH")
    with zipfile.ZipFile(args.release) as z:
        children = [x for x in z.infolist() if x.filename == "child/candidate-seed.json"]
        require(len(children) == 1 and children[0].file_size == 125315829, "EXACT_CHILD_REQUIRED")
        raw = z.read(children[0])
    require(sha(raw) == CHILD_SHA, "CHILD_MISMATCH")
    root = load(raw)
    del raw
    result = derive(root)
    counts = trade_h0_counts(root)
    del root
    packet = encode(result).encode("utf-8")
    with args.output.open("xb") as f:
        f.write(packet)
    print("SOURCE_ONLY", len(result["countries"]), sum(len(x["full"]) for x in result["countries"]),
          sum(len(x["legacy"]) for x in result["countries"]), "SHA256", sha(packet))
    print("TRADE_H0_COUNTRY_COUNTS_SOURCE_ONLY", encode(counts))

if __name__ == "__main__":
    main()
