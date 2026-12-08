#!/usr/bin/env python3
"""Verify the candidate's release inventory from immutable World Git objects only."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = "86d258f14aa0da1b6c1237ebcc19f2ac926902ef"
REVIEWED = "2ffc365c161f0f30dd832b056ed1431ce10adf83"
PREFIX = "docs/reports/world-connection/"
DRAFT = PREFIX + "season1-forward-release/"
MANIFEST = DRAFT + "inventory.json"
REVIEW_SCOPE = DRAFT + "scope-draft.json"
RECEIPT_MANIFEST = DRAFT + "receipt-release-inventory.json"
RECEIPT_MANIFEST_SHA256 = "8bf948d7102060472159061e67087e1efdb728dfa27d3d6868c7b2f0a2583e41"
RECEIPT_SCOPE_SHA256 = "c1292a12302cdaf652000e8d0080af281af12310b9f3745dbe99d856734e5819"
RECEIPT_REVIEW_PR = 232
RECEIPT_CHECK = "Season 1 protected receipt execution"
RECEIPT_WORKFLOW = ".github/workflows/season1-receipt-execution.yml"
THREE_SQL_HEAD = "7c1cecc705eb4318e5fe6d48be09fe455b0898df"
THREE_SQL_SCOPE = "docs/governance/forward-corrections/230.json"
RECEIPT_GOVERNANCE_BASE = "b577013b13febc180b0ddcac0852f52a3ead2b0e"
RECEIPT_ADDENDUM = "docs/architecture/decisions/ADR-21-season1-approval-addendum.md"
RECEIPT_ADDENDUM_SHA256 = "0639785889548d3bb3d166a85a6ab0587a7d357c49fac115aea35ee99dfeaf7e"
PREDECESSOR_225 = "cae769364a71825c339b165550cdbfa5d69ea2bf"
PREDECESSOR_SCOPE_225 = "docs/governance/forward-corrections/225.json"
PREDECESSOR_SCOPE_SHA256 = "cb63c64954acb08b24a52cfedc67e1dfd540db32d37dd7b4c3b456c78790e0e7"
REVIEW_HISTORY = DRAFT + "review-history-225.json"
REVIEW_HISTORY_SHA256 = "54021efe5a378845b700695c40cb3db196c91c28b4cf6ee5258f3d24795c36b1"
PREDECESSOR_226 = "676b61543c266f0eb5bb2d0c10690c7f8d4172bf"
PREDECESSOR_SCOPE_226 = "docs/governance/forward-corrections/226.json"
PREDECESSOR_SCOPE_226_SHA256 = "666d7f090ef65128c8de80a79108caa9e661dfc8bf9b2968ecc4cdd07990be91"
REVIEW_HISTORY_226 = DRAFT + "review-history-226.json"
REVIEW_HISTORY_226_SHA256 = "de884c62ec3a519d6463be4c95a9f1d005ba1397cfbcc1af121c9f295254ffea"
CANDIDATE_CI = ".github/workflows/season1-adr21-conversion-review.yml"
CANDIDATE_CI_SHA256 = "42ec6f9da2715528ab6af422a61b5eae5e58ed3b6f4b9593b6db48e773d3d623"
PREDECESSOR_229 = "a928581cf08d5d25acf2cf2a8247a0d7d825960f"
PREDECESSOR_SCOPE_229 = "docs/governance/forward-corrections/229.json"
PREDECESSOR_SCOPE_229_SHA256 = "7fb7aed6fcaa7ab90312993d44acdf162919432086ac461985f4ba63b16242b2"
REVIEW_HISTORY_229 = "docs/reports/world-connection/season1-forward-release/review-history-229.json"
REVIEW_HISTORY_229_SHA256 = "c83fc35cce8809709e2059ecfde914db961740c8213e926561328ff787b616b9"
CONVERSION = PREFIX + "season1-adr21-conversion/review-package/"
RAW = PREFIX + "season1-opening-data-490/opening-data.jsonl"
OUTPUT = CONVERSION + "season1-production-simulation.jsonl"
SQL = [
    "database/proposals/runtime-read-binding-storage.sql",
    "database/proposals/runtime-admission-publication.sql",
    "database/proposals/season1-opening-simulation-source.sql",
]
RECEIPT_SQL = "database/proposals/season1-opening-simulation-receipt.sql"
RECEIPT_SQL_SHA256 = "9d324f142d3b0f7abc2583162c758af033ddee858950d3cc777699179862fc6e"
CATEGORIES = (
    "countryAllocationAndSeats",
    "facilityOperations",
    "mineralExtraction",
    "waterRights",
    "gridAndPower",
    "employmentAndWages",
    "publicServiceAssets",
)
OBJECTS = (
    "apps/world-api",
    "apps/world-worker",
    "packages/core",
    "database/migrations",
    "config",
    "artifacts/world-balanced-candidate-v1",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    ".node-version",
)
WORLD = {
    "season": 1,
    "worldId": "WORLD_POSTWAR_GCU_OPENING_20261029_V1",
    "seedId": "SEED_POSTWAR_GCU_OPENING_20261029_V1",
    "seedFingerprint": "sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a",
}
ACCESS = re.compile(
    r"^[ \t]*(?:(?:grant|revoke)\s|(?:create|alter|drop)\s+(?:role|policy)\s|"
    r"alter\s+(?:table|function)\s+[^;]+?\b(?:owner\s+to|row\s+level\s+security)\b)[^;]*;",
    re.IGNORECASE | re.MULTILINE,
)
FUNCTION_CONTEXT = re.compile(
    r"^create(?: or replace)? function [\s\S]*?\bas\s+\$\$",
    re.IGNORECASE | re.MULTILINE,
)


class InventoryError(Exception):
    pass


def require(condition, reason):
    if not condition:
        raise InventoryError(reason)


def git(*args):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(ROOT), *args],
        stderr=subprocess.DEVNULL,
    )


def git_id(revision, path):
    return git("rev-parse", f"{revision}:{path}").decode().strip()


def at(revision, path):
    return git("show", f"{revision}:{path}")


def sha256(blob):
    return hashlib.sha256(blob).hexdigest()


def identical(revision, path):
    identity = git_id(ORIGINAL, path)
    require(git_id(revision, path) == identity, f"frozen Git object changed: {path}")
    return identity


def historical_paths():
    return sorted(
        value.decode()
        for value in git("diff", "--no-renames", "--name-only", "-z", ORIGINAL + "^1", ORIGINAL).split(b"\0")
        if value
    )


def data_evidence(revision):
    inputs = [
        (RAW, "16dc2c038340fe959727758d2ecca8add768aff7e9d937d8293b2bee480a61ad"),
        (CONVERSION + "conversion-manifest.json", "06dbb3b13868528689be1a1918b68fd5f51eacb85697c204cfbb9eea522219b4"),
        (OUTPUT, "8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee"),
    ]
    for path, checksum in inputs:
        require(sha256(at(revision, path)) == checksum, f"opening data digest changed: {path}")
    conversion = json.loads(at(revision, inputs[1][0]))
    require(conversion["scope"] == WORLD, "wrong World, Seed or fingerprint")
    raw = [json.loads(line) for line in at(revision, RAW).splitlines()]
    blob = at(revision, OUTPUT)
    require(blob.endswith(b"\n") and b"\r" not in blob, "noncanonical JSONL line endings")
    lines = blob[:-1].split(b"\n")
    converted = [json.loads(line) for line in lines]
    keys = [f"COUNTRY_{number:02}:{category}" for number in range(1, 71) for category in CATEGORIES]
    for records in (raw, converted):
        require([row["recordId"] for row in records] == keys, "exact 70 x 7 key set or order changed")
        require(
            all(row["formalAuthorization"]["status"] == "待补" for row in records),
            "historical authorization changed",
        )
    for original, output in zip(raw, converted, strict=True):
        require({key: value for key, value in output.items() if key != "conversion"} == original,
                "conversion changed a frozen source record")
    readback = sha256(json.dumps(
        [[row["recordId"], sha256(line)] for row, line in zip(converted, lines, strict=True)],
        separators=(",", ":"),
    ).encode())
    require(readback == "9695b3d0f3952081b128bddf48bdeff19588e63ea0376e1a07d542646854dd08",
            "independent readback expectation changed")
    return {
        "inputs": [{"path": path, "sha256": checksum} for path, checksum in inputs],
        "keyCount": len(keys),
        "countryCount": 70,
        "categories": CATEGORIES,
        "sourceRowsStillPending": len(keys),
        "expectedIndependentKeyHashSha256": readback,
    }


def sql_evidence(revision, *, receipt=False):
    steps, bodies = [], []
    for path in [*SQL, RECEIPT_SQL] if receipt else SQL:
        source = at(revision, path)
        if path == RECEIPT_SQL:
            require(sha256(source) == RECEIPT_SQL_SHA256, "receipt SQL changed")
        else:
            identical(revision, path)
        wrapper = re.fullmatch(rb"((?:--[^\n]*\n)*)begin;\n([\s\S]*)commit;\n", source)
        body = wrapper[1] + wrapper[2] if wrapper else source
        require(bool(wrapper) == (path != SQL[0]), f"unexpected transaction boundary: {path}")
        bodies.append(body)
        text = source.decode()
        statements = sorted(
            [(match.start(), match.group().strip()) for match in ACCESS.finditer(text)]
            + [(match.start(), match.group().strip()) for match in FUNCTION_CONTEXT.finditer(text)
               if "security definer" in match.group().lower()]
        )
        steps.append({
            "path": path,
            "sourceSha256": sha256(source),
            "transactionBodySha256": sha256(body),
            "permissionStatements": [statement for _, statement in statements],
        })
    transaction = sha256(b"\n".join(bodies))
    expected = (
        "0e9d5ad13808cd31c8b52a5de9b023cd1bc4cad6af71458b48ce78ecd5ec6b6e"
        if receipt else "85cca4791069bd8280c2fa5f9d2bd0a86adcd19c36eff6dce98db58f9f56f04b"
    )
    require(transaction == expected,
            "ordered SQL transaction changed")
    return {
        "migrationBaselineSha256": sha256(at(revision, "database/migrations/manifest.json")),
        "orderedTransactionSha256": transaction,
        "orderedProposals": steps,
        "permissionScope": "STATIC_PROPOSAL_DELTA_FROM_BASELINE; COMPLETE_SQL_PINNED; LIVE_CATALOG_UNKNOWN",
    }


def inventory(revision):
    require(re.fullmatch("[a-f0-9]{40}", revision), "provide the full candidate commit")
    frozen_tree = git("rev-parse", ORIGINAL + "^{tree}").decode().strip()
    require(frozen_tree == git("rev-parse", REVIEWED + "^{tree}").decode().strip(), "historical trees differ")
    git("merge-base", "--is-ancestor", ORIGINAL, revision)
    require(
        sha256(at(revision, CANDIDATE_CI)) == CANDIDATE_CI_SHA256,
        "the exact reviewed-workflow addition changed",
    )
    return {
        "schema": "WORLD_SEASON1_FORWARD_RELEASE_INVENTORY-1",
        "status": "CANDIDATE_ONLY_AWAITING_GOVERNANCE_AND_RELEASE_APPROVAL",
        "request": "https://github.com/samuelq800/econmind-os-world-simulation/issues/224",
        "scope": {**WORLD, "operation": "IMPORT_SEASON1_SIMULATION_SOURCE_ONLY",
                  "admitsWorld": False, "opensSeats": False, "acceptsCommands": False, "startsClock": False},
        "historicalChange": {
            "pull": 222, "reviewedHead": REVIEWED, "originalMerge": ORIGINAL, "gitTree": frozen_tree,
            "mergedAt": "2026-12-07T00:01:01Z",
            "lateApproval": {"id": 6214043761, "commit": REVIEWED, "submittedAt": "2026-12-07T00:01:28Z"},
            "canQualifyOriginalMerge": False,
            "paths": [
                {
                    "path": path,
                    "gitObject": git_id(ORIGINAL, path) if path == CANDIDATE_CI else identical(revision, path),
                    "sha256": sha256(at(ORIGINAL, path)),
                }
                for path in historical_paths()
            ],
        },
        "candidateCiChange": {
            "path": CANDIDATE_CI,
            "gitObject": git_id(revision, CANDIDATE_CI),
            "sha256": CANDIDATE_CI_SHA256,
            "purpose": "RUN_EXISTING_REPLAY_AND_IMPORT_JOBS_AND_VERIFY_NUMBERED_FORWARD_SCOPE",
        },
        "completeInheritedSourceAndBuildObjects": {
            path: identical(revision, path) for path in OBJECTS
        },
        "data": data_evidence(revision),
        "database": sql_evidence(revision),
        "priorEvidence": {
            "reviewedCandidateChecks": "https://github.com/samuelq800/econmind-os-world-simulation/actions/runs/47663524759",
            "disposableExactH0Import": "https://github.com/samuelq800/econmind-os/pull/163",
            "scope": "EQUAL_PINNED_INPUTS_ONLY; PRODUCTION_INSTALLATION_AND_READBACK_UNVERIFIED",
        },
        "registration": {"worldReview": None, "productionTargetH0": None, "issuer": None,
                         "installer": None, "publisher": None, "independentReader": None},
    }


def successor_scope(legacy):
    scope = {
        **legacy,
        "original_pull_request": 225,
        "original_merge_commit": PREDECESSOR_225,
        "original_merged_at": "2026-12-07T11:58:30Z",
        "historical_late_approvals": [],
    }
    scope["implementation"] = [
        *legacy["implementation"],
        f"{REVIEW_HISTORY} sha256:{REVIEW_HISTORY_SHA256}",
        "Read-only pre-merge verifier and tests for exact reviewed scope, original submitted review, preview tree, mandatory checks and both predecessor incidents.",
        "Full V09 job runs the same tests and upload steps with a 90-minute job budget.",
    ]
    return scope


def preview_correction_scope(previous):
    return {
        **previous,
        "original_pull_request": 226,
        "original_merge_commit": PREDECESSOR_226,
        "original_merged_at": "2026-12-07T13:21:45Z",
        "historical_late_approvals": [],
        "implementation": [
            *previous["implementation"],
            f"{PREDECESSOR_SCOPE_226} sha256:{PREDECESSOR_SCOPE_226_SHA256}",
            f"{REVIEW_HISTORY_226} sha256:{REVIEW_HISTORY_226_SHA256}",
            "The native verifier now requires the current same-tree merge preview for an open PR and independently rejects any replacement review history for #226.",
        ],
    }


def check_review_scope(revision, report, manifest_bytes, review_pr):
    scope = json.loads(at(revision, REVIEW_SCOPE))
    history = report["historicalChange"]
    review = history["lateApproval"]
    require(
        scope["schema_version"] == "P0_FORWARD_CORRECTION-1"
        and scope["original_pull_request"] == history["pull"]
        and scope["original_merge_commit"] == history["originalMerge"]
        and scope["original_merged_at"] == history["mergedAt"]
        and scope["historical_late_approvals"] == [
            [review["id"], review["commit"], review["submittedAt"]]
        ],
        "draft scope changed the historical review record",
    )
    reference = f"{MANIFEST} sha256:{sha256(manifest_bytes)}"
    for section in ("implementation", "sql", "data_digests", "permission_diff"):
        require(reference in scope[section], f"draft scope does not bind inventory for {section}")
    require("P0 governance evidence" in scope["required_checks"], "missing governance check in draft scope")

    if review_pr is not None:
        require(review_pr >= 225, "invalid successor pull request number")
        if review_pr > 225:
            git("merge-base", "--is-ancestor", PREDECESSOR_225, revision)
            require(
                sha256(at(revision, PREDECESSOR_SCOPE_225)) == PREDECESSOR_SCOPE_SHA256
                and sha256(at(revision, REVIEW_HISTORY)) == REVIEW_HISTORY_SHA256,
                "preserved #225 or #222 evidence changed",
            )
            scope = successor_scope(scope)
        if review_pr > 226:
            git("merge-base", "--is-ancestor", PREDECESSOR_226, revision)
            require(
                sha256(at(revision, PREDECESSOR_SCOPE_226)) == PREDECESSOR_SCOPE_226_SHA256
                and sha256(at(revision, REVIEW_HISTORY_226)) == REVIEW_HISTORY_226_SHA256,
                "preserved #226 scope or evidence changed",
            )
            scope = preview_correction_scope(scope)
        if review_pr >= 230:
            git("merge-base", "--is-ancestor", PREDECESSOR_229, revision)
            require(
                sha256(at(revision, PREDECESSOR_SCOPE_229)) == PREDECESSOR_SCOPE_229_SHA256
                and sha256(at(revision, REVIEW_HISTORY_229)) == REVIEW_HISTORY_229_SHA256,
                "preserved #229 scope or evidence changed",
            )
            legacy = json.loads(at(revision, REVIEW_SCOPE))
            scope = {
                **legacy,
                "implementation": [
                    *scope["implementation"],
                    f"{PREDECESSOR_SCOPE_229} sha256:{PREDECESSOR_SCOPE_229_SHA256}",
                    f"{REVIEW_HISTORY_229} sha256:{REVIEW_HISTORY_229_SHA256}",
                    "Restore #222 as the canonical data provenance accepted by OS; retain the later invalid releases as immutable review history and permit the repository owner to act as the independent reviewer of this Season 1 successor.",
                ],
            }
        numbered_scope = f"docs/governance/forward-corrections/{review_pr}.json"
        require(
            json.loads(at(revision, numbered_scope)) == scope,
            "the numbered review scope differs from the verified draft",
        )


def verify_receipt_inventory(revision, review_pr=None):
    require(re.fullmatch("[a-f0-9]{40}", revision), "provide the full candidate commit")
    require(review_pr is None or review_pr == RECEIPT_REVIEW_PR, "the receipt scope is bound to PR #232")
    git("merge-base", "--is-ancestor", RECEIPT_GOVERNANCE_BASE, revision)
    require(sha256(at(revision, RECEIPT_ADDENDUM)) == RECEIPT_ADDENDUM_SHA256,
            "the merged ADR-21 addendum changed")
    manifest_bytes = at(revision, RECEIPT_MANIFEST)
    require(sha256(manifest_bytes) == RECEIPT_MANIFEST_SHA256, "receipt review lock changed")
    manifest = json.loads(manifest_bytes)
    receipt_check = manifest["verification"]["receiptCheck"]
    require(receipt_check["workflow"] == RECEIPT_WORKFLOW
            and receipt_check["name"] == RECEIPT_CHECK
            and sha256(at(revision, RECEIPT_WORKFLOW)) == receipt_check["workflowSha256"],
            "protected receipt workflow changed")

    # Preserve the old release record and verify its original scope on the old head.
    git("merge-base", "--is-ancestor", THREE_SQL_HEAD, revision)
    original_report = inventory(THREE_SQL_HEAD)
    original_manifest = at(THREE_SQL_HEAD, MANIFEST)
    require(json.loads(original_manifest) == json.loads(json.dumps(original_report)),
            "original three-SQL inventory diverged")
    check_review_scope(THREE_SQL_HEAD, original_report, original_manifest, 230)
    original_scope = at(THREE_SQL_HEAD, THREE_SQL_SCOPE)
    require(sha256(original_scope) == manifest["world"]["priorThreeSqlScopeSha256"],
            "original three-SQL scope differs from the lock")
    for path in (MANIFEST, REVIEW_SCOPE, THREE_SQL_SCOPE, REVIEW_HISTORY, REVIEW_HISTORY_226,
                 REVIEW_HISTORY_229, PREDECESSOR_SCOPE_225, PREDECESSOR_SCOPE_226,
                 PREDECESSOR_SCOPE_229, CANDIDATE_CI):
        require(git_id(revision, path) == git_id(THREE_SQL_HEAD, path), f"preserved evidence changed: {path}")

    locked_objects = manifest["world"]["runtimeAndBuildGitObjects"]
    require(set(locked_objects) == set(OBJECTS), "missing runtime or build object")
    for path, identity in locked_objects.items():
        require(git_id(revision, path) == identity, f"receipt runtime or build object changed: {path}")
    receipt_diff = manifest["world"]["receiptDiff"]
    for entry in receipt_diff:
        require(sha256(at(revision, entry["path"])) == entry["sha256"],
                f"reviewed receipt file changed: {entry['path']}")
    receipt_paths = {entry["path"] for entry in receipt_diff}
    for path in historical_paths():
        if path not in receipt_paths:
            require(git_id(revision, path) == git_id(THREE_SQL_HEAD, path), f"original implementation changed: {path}")

    data = data_evidence(revision)
    require(data["expectedIndependentKeyHashSha256"] == manifest["data"]["expectedReadbackSha256"],
            "receipt readback keys changed")
    database = sql_evidence(revision, receipt=True)
    require(database["migrationBaselineSha256"] == manifest["database"]["baselineManifestSha256"]
            and database["orderedTransactionSha256"] == manifest["database"]["freshTransactionSha256"],
            "receipt migration baseline or transaction changed")
    for order, (step, locked) in enumerate(zip(database["orderedProposals"],
                                               manifest["database"]["orderedSql"], strict=True), 24):
        require(locked["releaseOrder"] == order
                and all(step[field] == locked[field] for field in ("path", "sourceSha256"))
                and step["transactionBodySha256"] == locked["bodySha256"]
                and [" ".join(line.split()) for line in step["permissionStatements"]] == locked["permissionStatements"],
                f"receipt migration or static permission scope changed at order {order}")

    scope_sha = None
    if review_pr is not None:
        scope_bytes = at(revision, f"docs/governance/forward-corrections/{review_pr}.json")
        scope = json.loads(scope_bytes)
        original = json.loads(original_scope)
        receipt_sections = ("implementation", "sql", "data_digests", "permission_diff")
        preserve = original.keys() - {*receipt_sections, "required_checks"}
        require(scope.keys() == original.keys() and all(scope[key] == original[key] for key in preserve),
                "numbered receipt scope changes original provenance")
        reference = f"{RECEIPT_MANIFEST} sha256:{RECEIPT_MANIFEST_SHA256}"
        require(all(isinstance(scope[group], list) and reference in scope[group] for group in receipt_sections)
                and scope["implementation"][:len(original["implementation"])] == original["implementation"],
                "numbered receipt scope omits its lock or original implementation evidence")
        require(scope["required_checks"] == [*original["required_checks"], RECEIPT_CHECK],
                "numbered receipt scope omits applicable checks")
        scope_sha = sha256(scope_bytes)
        require(scope_sha == RECEIPT_SCOPE_SHA256, "numbered receipt scope bytes changed")

    return {
        "status": "VERIFIED_NUMBERED_RECEIPT_INVENTORY_ONLY" if review_pr else "VERIFIED_LOCAL_RECEIPT_PREVIEW_ONLY",
        "candidate": revision,
        "manifestSha256": RECEIPT_MANIFEST_SHA256,
        "numberedScopeSha256": scope_sha,
        "records": data["keyCount"],
        "orderedSql": len(database["orderedProposals"]),
        "permissionStatements": sum(len(step["permissionStatements"]) for step in database["orderedProposals"]),
        "expectedIndependentKeyHashSha256": data["expectedIndependentKeyHashSha256"],
        "requiredReceiptCheck": RECEIPT_CHECK,
        "productionAuthorized": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("revision", help="full immutable World Git commit")
    parser.add_argument("--print-draft", action="store_true", help="print proposed inventory; diagnostic only")
    review = parser.add_mutually_exclusive_group()
    review.add_argument("--review-pr", type=int, help="require the exact numbered review scope")
    review.add_argument("--receipt-preview", action="store_true", help="validate receipt inputs without a numbered scope")
    args = parser.parse_args()
    try:
        if args.receipt_preview or (args.review_pr is not None and args.review_pr > 230
                                    and git("ls-tree", args.revision, "--", RECEIPT_MANIFEST)):
            require(not args.print_draft, "receipt inventory is already frozen")
            print(json.dumps(verify_receipt_inventory(args.revision, args.review_pr)))
            return
        report = inventory(args.revision)
        serialized = (json.dumps(report, ensure_ascii=False, indent=2) + "\n").encode()
        if args.print_draft:
            sys.stdout.buffer.write(serialized)
        else:
            committed_manifest = at(args.revision, MANIFEST)
            require(
                json.loads(committed_manifest) == json.loads(serialized),
                "candidate inventory differs from frozen evidence",
            )
            check_review_scope(args.revision, report, committed_manifest, args.review_pr)
            print(json.dumps({
                "status": "VERIFIED_CANDIDATE_INVENTORY_ONLY",
                "candidate": args.revision,
                "manifestSha256": sha256(committed_manifest),
                "historicalPaths": len(report["historicalChange"]["paths"]),
                "records": report["data"]["keyCount"],
                "permissionStatements": sum(len(step["permissionStatements"])
                                            for step in report["database"]["orderedProposals"]),
                "expectedIndependentKeyHashSha256": report["data"]["expectedIndependentKeyHashSha256"],
                "productionAuthorized": False,
            }))
    except (InventoryError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"World forward release inventory rejected: {error}")


if __name__ == "__main__":
    main()
