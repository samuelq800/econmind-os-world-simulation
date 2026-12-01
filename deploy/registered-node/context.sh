#!/bin/sh
# Stream only committed build inputs. Configuration, mounted seeds, receipts
# for live commands and credentials are supplied separately by the operator.
set -eu
revision=${1:?supply the full World commit}
test "$(git rev-parse --verify --end-of-options "$revision^{commit}")" = "$revision" || {
  echo 'Expected the full immutable World commit' >&2
  exit 1
}
cd "$(git rev-parse --show-toplevel)"
# Read the runtime source inventory from the same commit as the code.
set --
sources=$(git show "$revision:deploy/registered-node/sources.txt")
while IFS= read -r source; do
  set -- "$@" "$source"
done <<SOURCES
$sources
SOURCES
exec git archive --format=tar "$revision" -- "$@" \
  deploy/registered-node/Dockerfile deploy/registered-node/sources.txt \
  .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json \
  scripts/verify-toolchain.mjs apps/world-api/package.json apps/world-worker/package.json apps/world-web/package.json \
  packages/core/package.json packages/testkit/package.json \
  apps/world-api/src apps/world-api/tsconfig.json apps/world-api/tsconfig.build.json \
  apps/world-worker/src apps/world-worker/tsconfig.json apps/world-worker/tsconfig.build.json \
  packages/core/src packages/core/tsconfig.json packages/core/tsconfig.build.json
