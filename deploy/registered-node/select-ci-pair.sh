#!/usr/bin/env bash
# Read the reviewed CI pair from the workflow checkout, never from dispatch inputs.
set -euo pipefail
die() { echo 'Unverified registered-node build pair' >&2; exit 1; }
[[ "$GITHUB_REPOSITORY" == samuelq800/econmind-os-world-simulation ]] || die
head=$(git rev-parse --verify HEAD)
row=$(git show "$head:deploy/registered-node/ci-pair.txt")
[[ $row =~ ^[0-9a-f]{40}\ [0-9a-f]{40}\ [0-9a-f]{40}$ ]] || die
read -r world companion migrations <<< "$row"
[[ $(git rev-parse --verify "$world^{commit}") == "$world" ]] || die
git merge-base --is-ancestor "$world" "$head" || die
case "$GITHUB_EVENT_NAME" in
  workflow_dispatch)
    [[ "$GITHUB_REF" == refs/heads/main && "$GITHUB_SHA" == "$head" ]] || die
    [[ "$REQUESTED_WORLD" == "$world" && "$REQUESTED_OS" == "$companion" ]] || die
    ;;
  pull_request)
    # Exercise the PR's actual packaging changes. Never label them as the manual pair.
    [[ $GITHUB_REF =~ ^refs/pull/[1-9][0-9]*/merge$ ]] || die
    [[ "$PR_HEAD" == "$head" && -z "$REQUESTED_WORLD" && -z "$REQUESTED_OS" ]] || die
    world=$head
    ;;
  *) die ;;
esac
printf 'world=%s\ncompanion=%s\nmigrations=%s\n' "$world" "$companion" "$migrations"
