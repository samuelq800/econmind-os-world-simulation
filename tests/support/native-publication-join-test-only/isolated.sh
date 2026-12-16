#!/bin/bash
# TEST_ONLY. Run after dropping privileges in an empty network namespace.
set -euo pipefail
umask 077
trap 'echo "NATIVE_JOIN_PREFLIGHT_STOP line=$LINENO" >&2' ERR
[[ "$HOME" =~ ^/tmp/world-join\.[A-Za-z0-9]{8}$ ]]
cd "$HOME"
[[ "$PWD" == "$HOME" && -O "$PWD" && -r "$PWD/native.mjs" ]]
test "$(id -u)" != 0
test "$(ip -o link show | wc -l)" -eq 1
ip link show dev lo >/dev/null
routes=$(ip route)
routes6=$(ip -6 route show default)
[[ -z "$routes" && -z "$routes6" ]]
echo "NATIVE_JOIN_PREFLIGHT_DONE node=$(node -v) net=lo uid_nonroot=true"
test "$(node -v)" = v24.20.0
export LD_LIBRARY_PATH="$PWD/package/native/lib"
export PINNED_INPUT="$PWD/pinned.sql"
pg="$PWD/package/native/bin"
stop() {
  if test -s "$PWD/data/postmaster.pid"; then "$pg/pg_ctl" -D "$PWD/data" -m fast -w stop; fi
}
trap stop EXIT
"$pg/initdb" -D "$PWD/data" --no-locale --encoding UTF8 --auth-local=trust --auth-host=reject -U postgres >init.log
cat >>data/postgresql.conf <<CONF
listen_addresses = ''
unix_socket_directories = '$PWD'
unix_socket_permissions = 0700
synchronous_commit = on
fsync = on
full_page_writes = on
track_commit_timestamp = on
statement_timeout = '10s'
CONF
start() { "$pg/pg_ctl" -D "$PWD/data" -l "$PWD/postgres.log" -w start; }
echo 'TEST_ONLY_NETNS unix_socket=private tcp=off external_interfaces=0'
start
node native.mjs setup
node native.mjs publish
stop
test ! -e "$PWD/.s.PGSQL.5432"
start
node native.mjs verify-restart
stop
test ! -e "$PWD/.s.PGSQL.5432"
test ! -e "$PWD/data/postmaster.pid"
echo 'NATIVE_JOIN_STOPPED no_capacity=true no_deploy=true'
