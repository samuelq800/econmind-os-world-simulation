#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$#" -eq 2 || [[ "$#" == 3 && "$3" == baseline ]]
frozen=$(realpath "$1")
seed=$(realpath "$2")
cd "$(dirname "$0")/../.."
test "$(node --version)" = v24.20.0
test "$(git -C "$frozen" rev-parse HEAD)" = 4831f00cb0006141f19d28a1e8b51dd0dbabbefd
test -z "$(git -C "$frozen" status --porcelain --untracked-files=no -- packages/core package.json pnpm-lock.yaml)"
image=postgres@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9
cid=$(docker run --rm --pull never --network none --detach --label purpose=world-canonical-review \
  --env POSTGRES_USER=fixture_admin --env POSTGRES_DB=postgres --env POSTGRES_HOST_AUTH_METHOD=trust \
  "$image" -c listen_addresses=127.0.0.1 -c s1.fixture=canonical-review)
cleanup() {
 docker stop --timeout 5 "$cid" >/dev/null
 for i in {1..50}; do
  if [[ -z "$(docker ps -aq --filter id="$cid")" ]]; then break; fi
  sleep .2
 done
 test -z "$(docker ps -aq --filter id="$cid")"
 echo 'PASS removed disposable container'
}
trap cleanup EXIT
for i in {1..80}; do
 if docker exec "$cid" pg_isready -h 127.0.0.1 -q -U fixture_admin -d postgres;then break;fi
 sleep .25
done
env -i PATH="$PATH" node --max-old-space-size=5500 tests/support/season1-existing-h0.mjs "$frozen" "$seed" "$cid" "${3:-canonical}"
