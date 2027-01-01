import assert from 'node:assert/strict';
import pg from 'pg';
import { readFileSync } from 'node:fs';
const { Client } = pg;
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const registration = 'HOST_FENCE_FIXTURE';
const workerRole = 'host_fence_fixture_worker';
const writerRole = 'world_v2_preopen_writer';
const port = 55483;
const password = 'fixture-only-password';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const ownerSql = read(
  '../../database/proposals/continuous-owner/registered-continuous-owner.sql',
);
const hostSql = read(
  '../../database/proposals/continuous-owner/registered-host-attestation.sql',
);
const candidate = read(
  '../../docs/reviews/preopen-recovery-20261224/continuous-host-revocation-fence-review.sql',
);
const guard =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_HOST_REVOCATION_FENCE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const ticketDDL = ownerSql.match(
  /create table private\.season1_continuous_ticket\s*\([\s\S]*?\n\);/u,
)?.[0];
const liveFn = ownerSql.match(
  /create function private\.continuous_live_sessions\([\s\S]*?\n\$fn\$;/u,
)?.[0];
assert.ok(ticketDDL && liveFn);
const connect = async (database, user = 'postgres') => {
  const c = new Client({
    host: '127.0.0.1',
    port,
    database,
    user,
    password,
    statement_timeout: 10000,
  });
  await c.connect();
  return c;
};
const one = async (c, sql, v = []) => (await c.query(sql, v)).rows[0];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
const check = (ok, name) => {
  assert.ok(ok, name);
  passed++;
};
async function waitFor(checkFn, label) {
  for (let i = 0; i < 100; i++) {
    if (await checkFn()) return;
    await wait(20);
  }
  throw Error(label);
}
export async function runContinuousHostRevocationFenceFixture() {
  assert.equal(Number(process.env.FIXTURE_PORT ?? 55483), port);
  const bootstrap = await connect('postgres');
  try {
    const identity = await one(
      bootstrap,
      "select current_setting('cluster_name') name,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    );
    assert.equal(identity.name, 'econmind_continuous_disposable');
    assert.match(identity.version, /^17[0-9]{4}$/);
    assert.equal(identity.session_user, 'postgres');
    assert.equal(identity.ip, '127.0.0.1');
    assert.equal(identity.port, port);
    assert.equal(identity.db, 'postgres');
    assert.equal(identity.recovery, false);
    assert.equal(candidate.split(guard).length, 2);
    // Roles are fixture-only and exist once per disposable cluster. No role or
    // permission is created by the source candidate itself.
    await bootstrap.query(`DO $$BEGIN
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='${writerRole}') THEN CREATE ROLE ${writerRole} LOGIN NOINHERIT PASSWORD '${password}'; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='${workerRole}') THEN CREATE ROLE ${workerRole} LOGIN NOINHERIT PASSWORD '${password}'; END IF;
  END$$;`);
    assert.equal(
      Number(
        (
          await one(
            bootstrap,
            'select count(*) n from pg_roles where rolname in ($1,$2) and rolcanlogin and not(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)',
            [workerRole, writerRole],
          )
        ).n,
      ),
      2,
    );
    const runDb = async (name, fenced, exercise) => {
      // Static isolated fixture DB names only. Refuse any pre-existing target.
      assert.equal(
        Number(
          (
            await one(
              bootstrap,
              'select count(*) n from pg_database where datname=$1',
              [name],
            )
          ).n,
        ),
        0,
      );
      await bootstrap.query('CREATE DATABASE ' + name);
      let admin, worker, writer;
      try {
        admin = await connect(name);
        await admin.query("SET timezone='UTC'; SET datestyle='ISO,YMD'");
        worker = await connect(name, workerRole);
        writer = await connect(name, writerRole);
        const dbScope = await one(
          admin,
          "select current_database() db,current_setting('cluster_name') cluster,host(inet_server_addr()) ip",
        );
        assert.equal(dbScope.db, name);
        assert.equal(dbScope.cluster, identity.name);
        assert.equal(dbScope.ip, '127.0.0.1');
        await admin.query(`
CREATE SCHEMA private;CREATE SCHEMA world_v2;
GRANT USAGE ON SCHEMA world_v2 TO ${workerRole};
CREATE FUNCTION world_v2.reject_authoritative_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'immutable fixture history';END$$;
${ticketDDL}
CREATE TABLE private.season1_continuous_control(world_id text);
CREATE TABLE private.season1_runtime_clock_start(world_id text);
${liveFn}
REVOKE ALL ON FUNCTION private.continuous_live_sessions(private.season1_continuous_ticket) FROM PUBLIC;
-- The only controlled oracle is the independently missing domain coverage
-- proof. The ticket, backend checks, host DDL and authority are actual SQL.
CREATE FUNCTION world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
`);
        await admin.query(hostSql);
        if (fenced) {
          await assert.rejects(
            admin.query(candidate),
            /CONTINUOUS_HOST_REVOCATION_FENCE_REVIEW_ONLY_UNBOUND/,
          );
          passed++;
          await admin.query('ROLLBACK');
          await admin.query(candidate.replace(guard, ''));
        }
        await admin.query(`CREATE FUNCTION world_v2.fixture_current_host(boolean) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$SELECT world_v2.assert_continuous_registered_host('${world}','${registration}',repeat('c',64),repeat('d',64),$1)$$;
REVOKE ALL ON FUNCTION world_v2.fixture_current_host(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION world_v2.fixture_current_host(boolean),world_v2.observe_continuous_host_pulse(text,text,bigint) TO ${workerRole};`);
        await admin.query(
          `
INSERT INTO private.season1_continuous_ticket(world_id,registration_ref,preopen_ref,preopen_binding_sha256,opening_batch_id,admission_ref,preopen_capacity_sha256,seed_id,seed_fingerprint,model_version,worker_id,worker_role,worker_oid,worker_pid,worker_backend_start,writer_oid,writer_pid,writer_backend_start,server_start,clock_source_ref,clock_source_sha256,control_source_ref,control_source_sha256,sole_consumer_ref,due_adapter_sha256,host_candidate_sha256,valid_from,valid_until,ttl_ms)
SELECT $1,$2,'PREOPEN_FIXTURE',repeat('a',64),'BATCH_FIXTURE','ADMISSION_FIXTURE',repeat('a',64),'SEED_FIXTURE','sha256:'||repeat('a',64),'MODEL_FIXTURE','WORKER_FIXTURE',$3::name,
w.usesysid,w.pid,w.backend_start,x.usesysid,x.pid,x.backend_start,pg_postmaster_start_time(),'CLOCK_FIXTURE',repeat('a',64),'CONTROL_FIXTURE',repeat('b',64),'CONSUMER_FIXTURE',repeat('d',64),repeat('c',64),clock_timestamp()-interval '5 seconds',clock_timestamp()+interval '5 minutes',60000
FROM pg_stat_activity w CROSS JOIN pg_stat_activity x WHERE w.pid=$4 AND x.pid=$5
`,
          [world, registration, workerRole, worker.processID, writer.processID],
        );
        await admin.query(
          `INSERT INTO private.season1_continuous_host_release
SELECT world_id,registration_ref,encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),host_candidate_sha256,'sha256:'||repeat('a',64),repeat('b',40),due_adapter_sha256,clock_source_sha256,control_source_sha256,sole_consumer_ref,'QUALIFICATION_FIXTURE',repeat('e',64),repeat('f',64),clock_timestamp(),clock_timestamp()+interval '1 minute'
FROM private.season1_continuous_ticket t WHERE world_id=$1`,
          [world],
        );
        const pulse = () =>
          one(
            worker,
            'select world_v2.observe_continuous_host_pulse($1,$2,0) s',
            [world, registration],
          );
        check((await pulse()).s.sequence === '1', 'real exact host pulse');
        const status = async (c = worker, lock = true) =>
          (await one(c, 'select world_v2.fixture_current_host($1) ok', [lock]))
            .ok;
        check(
          (await status()) === true,
          'actual host authority passes baseline',
        );
        await exercise({ admin, worker, writer, status });
      } finally {
        for (const c of [worker, writer, admin])
          if (c) await c.end().catch(() => {});
        await bootstrap.query('DROP DATABASE ' + name);
      }
    };
    const revoke = (admin) =>
      admin.query(
        "insert into private.season1_continuous_host_revoke values($1,clock_timestamp(),'FIXTURE_REVOKE')",
        [world],
      );
    await runDb(
      'host_fence_fixture_old',
      false,
      async ({ admin, worker, status }) => {
        await worker.query(
          'BEGIN ISOLATION LEVEL REPEATABLE READ;SELECT count(*) FROM pg_catalog.pg_namespace',
        );
        // The original FK only locks its immutable host release parent. A host
        // revoke commits after the RR snapshot but before cutoff locks that parent.
        await revoke(admin);
        check(
          (await status()) === true,
          'reproduced stale original host revoke under RR',
        );
        await worker.query('ROLLBACK');
        check(
          (await status()) === false,
          'fresh transaction sees original revocation',
        );
      },
    );
    await runDb(
      'host_fence_fixture_current',
      true,
      async ({ admin, worker, status }) => {
        const acl = await one(
          admin,
          `select
   has_table_privilege($1,'private.season1_continuous_host_revocation_fence','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') raw,
   has_function_privilege($1,'private.initialize_continuous_host_revocation_fence()','EXECUTE') init,
   has_function_privilege($1,'private.advance_continuous_host_revocation_fence()','EXECUTE') revoke`,
          [workerRole],
        );
        check(
          !acl.raw && !acl.init && !acl.revoke,
          'no worker table or trigger privilege',
        );
        const revision = async () =>
          (
            await one(
              admin,
              'select revision::int revision from private.season1_continuous_host_revocation_fence',
            )
          ).revision;
        check((await revision()) === 0, 'release initializes exact revision');
        await assert.rejects(
          admin.query(candidate.replace(guard, '')),
          /CONTINUOUS_HOST_REVOCATION_FENCE_EXACT_UNRELEASED_BASELINE_REQUIRED/,
        );
        passed++;
        await admin.query('ROLLBACK');
        const rejected = async (statement) => {
          await admin.query('BEGIN');
          try {
            await admin.query(statement);
            check(
              (await status(admin)) === false,
              'missing/tampered fence must fail closed',
            );
          } finally {
            await admin.query('ROLLBACK');
          }
        };
        await rejected(
          'DELETE FROM private.season1_continuous_host_revocation_fence',
        );
        await rejected(
          'UPDATE private.season1_continuous_host_revocation_fence SET revision=1',
        );
        await rejected(
          'ALTER TABLE private.season1_continuous_host_revoke DISABLE TRIGGER continuous_host_revocation_fence_advance',
        );
        await rejected(
          'CREATE OR REPLACE FUNCTION private.advance_continuous_host_revocation_fence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$BEGIN RETURN NEW;END$$',
        );
        await assert.rejects(
          admin.query(
            "update private.season1_continuous_host_release set qualification_run_ref='WRONG'",
          ),
          /immutable fixture history/,
        );
        passed++;
        check(
          (await status()) === true,
          'tamper rollback restores exact authority',
        );
        // Worker first: protected read locks version row; revoking transaction
        // must wait, even before the FK takes a parent lock.
        await worker.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        check((await status()) === true, 'worker owns version fence');
        await admin.query('BEGIN');
        let finished = false;
        const blocked = revoke(admin).then(() => {
          finished = true;
        });
        await waitFor(
          async () =>
            (
              await one(worker, 'select pg_blocking_pids($1) p', [
                admin.processID,
              ])
            ).p.includes(worker.processID),
          'revoker did not wait for held fence',
        );
        check(!finished, 'revoker blocked by worker version fence');
        check(
          (await status(worker, false)) === true,
          'same transaction read retains active original',
        );
        await worker.query('ROLLBACK');
        await blocked;
        check(finished, 'revoker wakes only after worker releases');
        check(
          (await revision()) === 1,
          'revocation advances version in same transaction',
        );
        await admin.query('ROLLBACK');
        check(
          (await revision()) === 0 && (await status()) === true,
          'revocation rollback leaves no revoke or version change',
        );
        // Revoker first: after the first worker SELECT established RR snapshot,
        // actual committed revocation updates the version row. Locking old row
        // now yields 40001, never a falsely active host.
        await worker.query(
          'BEGIN ISOLATION LEVEL REPEATABLE READ;SELECT count(*) FROM pg_catalog.pg_namespace',
        );
        await revoke(admin);
        await assert.rejects(status(), { code: '40001' });
        passed++;
        await worker.query('ROLLBACK');
        check(
          (await revision()) === 1 && (await status()) === false,
          'fresh transaction sees actual revoke',
        );
        await assert.rejects(
          admin.query('delete from private.season1_continuous_host_revoke'),
          /immutable fixture history/,
        );
        passed++;
      },
    );
    await runDb(
      'host_fence_fixture_live',
      true,
      async ({ admin, worker, writer, status }) => {
        await worker.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        check((await status()) === true, 'initial exact live writer is valid');
        const pid = writer.processID;
        await writer.end();
        await waitFor(
          async () =>
            Number(
              (
                await one(
                  admin,
                  'select count(*) n from pg_stat_activity where pid=$1',
                  [pid],
                )
              ).n,
            ) === 0,
          'writer failed to disconnect',
        );
        // Same worker RR transaction. Underlying table snapshot is unchanged;
        // fresh activity check, not a second transaction, must see dead writer.
        check(
          (await status()) === false,
          'same transaction final live writer check rejects disconnected backend',
        );
        await worker.query('ROLLBACK');
      },
    );
    console.log('CONTINUOUS_HOST_REVOCATION_FENCE_NATIVE_PG17_PASS', passed);
  } finally {
    await bootstrap.end();
  }
}
