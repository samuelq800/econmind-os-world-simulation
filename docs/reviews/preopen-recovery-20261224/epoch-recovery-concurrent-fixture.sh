set -euo pipefail
initdb -D /tmp/pgdata -A trust >/dev/null
pg_ctl -D /tmp/pgdata -o "-k /tmp -h 0.0.0.0" -l /tmp/postgres.log start >/dev/null
trap 'pg_ctl -D /tmp/pgdata -m immediate stop >/dev/null' EXIT
psql -X -h /tmp -d postgres -v ON_ERROR_STOP=1 -q
psql -X -h /tmp -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
SET search_path=preopen_recovery_fixture,pg_catalog;
INSERT INTO head VALUES('RACE',0,0);
INSERT INTO approval VALUES(4,'RACE','SEOUL','R1','2026-12-24 00:02Z'),(5,'RACE','SEOUL','R2','2026-12-24 00:02Z');
SQL
psql -X -h /tmp -d postgres -v ON_ERROR_STOP=1 -q > /tmp/first.out 2>&1 <<'SQL' &
SET search_path=preopen_recovery_fixture,pg_catalog;
BEGIN;
SELECT issue('RACE',4,'SEOUL','R1','2026-12-24 00:00Z','30s');
\echo LOCK_HELD
SELECT pg_sleep(2);
COMMIT;
SQL
first=$!
for i in $(seq 1 50); do grep -q LOCK_HELD /tmp/first.out && break; sleep .1; done
grep -q LOCK_HELD /tmp/first.out
set +e
psql -X -h /tmp -d postgres -v ON_ERROR_STOP=1 -q > /tmp/second.out 2>&1 <<'SQL'
SET search_path=preopen_recovery_fixture,pg_catalog;
SELECT issue('RACE',5,'SEOUL','R2','2026-12-24 00:00:01Z','30s');
SQL
second=$?
set -e
wait "$first"
test "$second" -ne 0
grep -q 'prior active' /tmp/second.out
psql -X -h /tmp -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
SET search_path=preopen_recovery_fixture,pg_catalog;
DO $$ BEGIN
 IF (SELECT count(*) FROM epoch WHERE world='RACE')<>1 OR (SELECT count(*) FROM fact WHERE world='RACE')<>1 OR EXISTS(SELECT FROM epoch WHERE native_id=5) THEN RAISE EXCEPTION 'RACE_BAD_HISTORY'; END IF;
 IF NOT fence_allowed('RACE',1,'R1','2026-12-24 00:00:02Z') OR fence_allowed('RACE',1,'R2','2026-12-24 00:00:02Z') THEN RAISE EXCEPTION 'RACE_BAD_FENCE'; END IF;
END $$;
SELECT 'SYNTHETIC_CONCURRENT_ISSUANCE_PASS: committed=1 denied=1 history=1 no_overlap';
SQL
