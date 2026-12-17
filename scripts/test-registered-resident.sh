#!/usr/bin/env bash
# TEST_ONLY. No URL inputs. Caller supplies the unmodified published
# @embedded-postgres/linux-x64@16.15.0-beta.19 archive, no install script.
# Usage: bash scripts/test-registered-resident.sh <absolute .tgz> [--host-only]
set -euo pipefail
umask 077
[[ $(uname -sm) == 'Linux x86_64' && $EUID -ne 0 ]]
[[ $# -eq 1 || ( $# -eq 2 && $2 == '--host-only' ) ]]
[[ $1 == /* && -f $1 ]]
node_bin=$(command -v node)
[[ $node_bin == /* ]]
mode=full
if [[ $# == 2 ]]; then mode=host; fi
cd "$(dirname "$0")/.."
scratch=$(mktemp -d /tmp/world-resident.XXXXXXXX)
native="$scratch/package/native"
clean() {
  env -i PATH="$(dirname "$node_bin"):/usr/bin:/bin" HOME="$scratch" TMPDIR="$scratch" \
    LANG=C.UTF-8 TZ=UTC CI=1 NODE_ENV=test ECONMIND_ENV=local "$@"
}
pg() {
  local program=$1
  shift
  clean LD_LIBRARY_PATH="$native/lib" "$native/bin/$program" "$@"
}
stop() {
  if [[ -f $scratch/data/postmaster.pid ]]; then
    pg pg_ctl -D "$scratch/data" -m fast -w stop
  fi
  [[ ! -e $scratch/data/postmaster.pid ]] || return 1
  if [[ $scratch =~ ^/tmp/world-resident\.[a-zA-Z0-9]{8}$ && -O $scratch && ! -L $scratch ]]; then
    rm -r -- "$scratch"
  fi
}
trap stop EXIT
[[ $(clean node -p 'process.versions.node') == '24.20.0' ]]
test -f apps/world-api/dist/registered-main.js
# Copy before digest validation, never run package lifecycle hooks.
cp -- "$1" "$scratch/pg.tgz"
(
  cd "$scratch"
  echo 'f9d535c2568b5acbc64d08af6534ff1264d59e01d8f412132f08b4da744a9aed  pg.tgz' | sha256sum -c -
  tar -xzf pg.tgz --no-same-owner package/native
  echo 'ea144a02d075d44f28ef2247ec42f8817b45bc89da6e5b5e54313270982b61f6  package/native/bin/postgres' | sha256sum -c -
  for lib in libicudata libicui18n libicuuc; do
    ln -s "$lib.so.60.2" "package/native/lib/$lib.so.60"
  done
)
pg postgres --version
pg initdb -D "$scratch/data" --no-locale --encoding UTF8 --auth-local=trust --auth-host=reject -U postgres >/dev/null
pg pg_ctl -D "$scratch/data" -l "$scratch/pg.log" \
  -o "-h '' -p 5432 -k $scratch -c unix_socket_permissions=0700 -c max_connections=30 -c shared_buffers=32MB" -w start
echo "TEST_ONLY resident check=$mode"
clean TEST_ONLY_RESIDENT_SOCKET="$scratch" TEST_ONLY_RESIDENT_CHECK="$mode" \
  node node_modules/vitest/vitest.mjs run tests/integration/registered-resident-postgres.test.ts \
  --maxWorkers=1 --no-cache --reporter=verbose >"$scratch/test.log" 2>&1 || {
    cat "$scratch/test.log"
    false
  }
cat "$scratch/test.log"
if [[ $mode == full ]]; then
  grep -Fq '"kind":"DONE"' "$scratch/test.log"
else
  grep -Fq '"kind":"PREPARED_ONLY"' "$scratch/test.log"
fi
