#!/usr/bin/env bash
# TEST_ONLY. A fresh, single-use loopback cluster for each pilot scenario.
# The existing V09 guard and native fixture also verify the exact target and
# reject runtime database settings, a nonempty namespace or a non-PG17 server.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "${ECONMIND_ENV:-}" == ci && -n "${RUNNER_TEMP:-}" ]]
[[ -z "${WORLD_DATABASE_URL+x}" && -z "${DATABASE_URL+x}" ]]
export V09_TEST_DATABASE_FINGERPRINT=world-v2-v09-test-ci
witness=tests/world-api/season1-pilot-economic-witness-disposable.test.ts
office=tests/world-api/positive-manual-office-command.test.ts

run_disposable_case() (
  set -euo pipefail
  local selector="$1" suite="$2" scenario="$3"
  local container result address
  result="$(mktemp "$RUNNER_TEMP/rhea-result-XXXXXXXX.json")"
  # Match the repository's disposable V09 CI connection contract. Expose only a
  # dynamically allocated loopback port on a fresh GitHub-hosted runner.
  container="$(docker run --rm -d --publish 127.0.0.1::5432 \
    -e POSTGRES_DB=econmind_v09_rhea_rehearsal \
    -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17)"
  trap 'docker stop "$container" >/dev/null 2>&1 || true' EXIT
  address="$(docker port "$container" 5432/tcp)"
  [[ "$address" =~ ^127\.0\.0\.1:[1-9][0-9]{0,4}$ ]]
  export V09_TEST_DATABASE_URL="postgresql://postgres@$address/econmind_v09_rhea_rehearsal"
  node scripts/v09-postgres-test-environment.mjs
  for attempt in {1..45}; do
    if docker exec "$container" pg_isready -h 127.0.0.1 -p 5432 -U postgres \
      -d econmind_v09_rhea_rehearsal >/dev/null; then break; fi
    sleep 1
  done
  docker exec "$container" pg_isready -h 127.0.0.1 -p 5432 -U postgres \
    -d econmind_v09_rhea_rehearsal
  export WORLD_RHEA_WITNESS_NATIVE=0 WORLD_RHEA_PILOT_NATIVE=0 WORLD_TEAM_PILOT_NATIVE=0
  export "$selector=1"
  node node_modules/vitest/vitest.mjs run --maxWorkers=1 --no-file-parallelism \
    "$suite" -t "$scenario" --reporter=verbose --reporter=json --outputFile.json="$result"
  node - "$result" "$scenario" <<'JS'
const { readFileSync } = require('node:fs');
const [file, expected] = process.argv.slice(2);
const report = JSON.parse(readFileSync(file, 'utf8'));
const passed = report.testResults.flatMap(t => t.assertionResults).filter(a => a.status === 'passed');
if (!report.success || report.numFailedTests || passed.length !== 1 || !passed[0].fullName.includes(expected)) {
  throw Error('Expected exactly one matching, passing native rehearsal');
}
console.log('DISPOSABLE_PG17_PASS', expected);
JS
  docker stop "$container" >/dev/null
  trap - EXIT
)
run_disposable_case WORLD_RHEA_WITNESS_NATIVE "$witness" 'TEST_ONLY committed Rhea event'
run_disposable_case WORLD_RHEA_WITNESS_NATIVE "$witness" 'TEST_ONLY exact witness approval expires'
run_disposable_case WORLD_RHEA_WITNESS_NATIVE "$witness" 'TEST_ONLY Rhea retries an identical request'
run_disposable_case WORLD_RHEA_WITNESS_NATIVE "$witness" 'TEST_ONLY Rhea retry after finalization'
run_disposable_case WORLD_RHEA_PILOT_NATIVE "$office" 'after retry / native PostgreSQL 17'
run_disposable_case WORLD_TEAM_PILOT_NATIVE "$office" 'six native PostgreSQL 17 readers'
