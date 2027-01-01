import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import {
  assertContinuousRentDueOriginal,
  CONTINUOUS_RENT_DUE_ORIGINAL_BATCH_SQL,
  indexContinuousRentPeriods,
} from '../../apps/world-worker/src/persistence/assert-continuous-rent-due-original.ts';
const native = process.env.ECONMIND_RENT_DUE_ORIGINAL_PG17 === '1';
let db;
if (native) {
  const c = new Client({
    host: '127.0.0.1',
    port: 55505,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-rent-due-original',
    statement_timeout: 15000,
  });
  await c.connect();
  const a = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') v,host(inet_server_addr()) host,session_user u",
    )
  ).rows[0];
  assert.equal(a.cluster, 'econmind_rent_due_original_fixture');
  assert.match(a.v, /^17[0-9]{4}$/);
  assert.equal(a.host, '127.0.0.1');
  assert.equal(a.u, 'supabase_admin');
  assert.equal(
    Number(
      (
        await c.query(
          "select count(*) n from pg_namespace where nspname in ('world_v2','private')",
        )
      ).rows[0].n,
    ),
    0,
  );
  db = {
    exec: (s) => c.query(s),
    query: (s, v) => c.query(s, v),
    close: () => c.end(),
  };
} else {
  db = new PGlite();
  await db.waitReady;
}
const owner = 'world_v2_beneficial_rent_source_owner',
  reader = 'world_v2_beneficial_rent_source_reader',
  publisher = 'world_v2_beneficial_rent_source_publisher';
const orig = readFileSync(
  process.argv[3] ??
    new URL(
      '../../database/proposals/postwar-beneficial-housing-rent-custody.sql',
      import.meta.url,
    ),
  'utf8',
);
const sql = readFileSync(
  process.argv[2] ??
    new URL(
      '../../database/proposals/continuous-owner/continuous-beneficial-rent-due-original-review.sql',
      import.meta.url,
    ),
  'utf8',
);
assert.equal(
  createHash('sha256').update(orig).digest('hex'),
  'f5e0eb573d5ab1a28819d56a58d8f6d4c41683639b2001d11bc7bf6e80114da0',
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_ORIGINAL_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(sql.split(sentinel).length, 2);
const extract = (name) =>
  orig.match(
    new RegExp(
      'create function world_v2\\.' + name + '\\([\\s\\S]*?end;\\$\\$;',
      'i',
    ),
  )?.[0];
const originalRole = extract('beneficial_rent_role'),
  originalHeader = extract('lock_postwar_beneficial_rent_header');
assert.ok(originalRole && originalHeader);
const world = 'WORLD_FIXTURE',
  country = 'COUNTRY_01',
  lease = 'LEASE_A',
  fp = 'sha256:' + 'a'.repeat(64),
  commandFp = 'sha256:' + 'b'.repeat(64);
const rows = async (s, v) => (await db.query(s, v)).rows;
try {
  if (!native)
    await db.exec(
      'CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;',
    );
  await db.exec(`
 CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;
 CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE ROLE ${owner} NOLOGIN;CREATE ROLE ${publisher} NOLOGIN;CREATE ROLE ${reader} NOLOGIN;CREATE ROLE fixture_rent_worker LOGIN;
 GRANT ${owner} TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
 GRANT ${reader} TO fixture_rent_worker WITH ADMIN FALSE,INHERIT FALSE,SET TRUE;
 CREATE SCHEMA world_v2 AUTHORIZATION postgres;CREATE SCHEMA private AUTHORIZATION postgres;
 GRANT USAGE ON SCHEMA world_v2 TO ${owner},${publisher},${reader};
 CREATE TABLE world_v2.runtime_opening_admission(world_id text,seed_id text,seed_fingerprint text,admission_ref text);
 CREATE TABLE world_v2.world_head(world_id text PRIMARY KEY,world_version bigint,event_sequence bigint);
 CREATE TABLE world_v2.postwar_beneficial_rent_source(world_id text,country_id text,registration_ref text,seed_id text,seed_fingerprint text,parent_seed_fingerprint text,admission_ref text,canonical_seed_sha256 text,bundle_sha256 text,receipt_fingerprint text,receipt_bytes text,source_id text,source_payload_hash text);
 CREATE TABLE world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text,reason_ref text);
 CREATE TABLE world_v2.command_submission(world_id text,country_id text,command_id text,command_fingerprint text,command_type text,office_id text,canonical_payload text,sim_time bigint);
 CREATE TABLE world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,world_version_after bigint,sim_time bigint,event_ids jsonb);
 CREATE TABLE world_v2.authoritative_event(world_id text,event_id text,causation_command_id text,world_version bigint,event_type text,event_sequence bigint,sim_time bigint,canonical_payload text);
 ALTER TABLE world_v2.postwar_beneficial_rent_source OWNER TO ${owner};
 ALTER TABLE world_v2.postwar_beneficial_rent_revocation OWNER TO ${owner};
 ALTER TABLE world_v2.postwar_beneficial_rent_source ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.postwar_beneficial_rent_source FORCE ROW LEVEL SECURITY;
 CREATE POLICY scope ON world_v2.postwar_beneficial_rent_source TO ${owner} USING(world_id=current_setting('econmind.beneficial_rent_world',true)) WITH CHECK(world_id=current_setting('econmind.beneficial_rent_world',true));
 ALTER TABLE world_v2.postwar_beneficial_rent_revocation ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.postwar_beneficial_rent_revocation FORCE ROW LEVEL SECURITY;
 CREATE POLICY scope ON world_v2.postwar_beneficial_rent_revocation TO ${owner} USING(world_id=current_setting('econmind.beneficial_rent_world',true)) WITH CHECK(world_id=current_setting('econmind.beneficial_rent_world',true));
 GRANT SELECT ON world_v2.runtime_opening_admission,world_v2.world_head,world_v2.command_submission,world_v2.command_receipt,world_v2.authoritative_event TO ${owner};
 CREATE FUNCTION world_v2.beneficial_rent_admission(p_world text) RETURNS world_v2.runtime_opening_admission LANGUAGE plpgsql SECURITY DEFINER AS $$DECLARE a world_v2.runtime_opening_admission;BEGIN PERFORM set_config('econmind.beneficial_rent_world',p_world,true);SELECT * INTO a FROM world_v2.runtime_opening_admission WHERE world_id=p_world;RETURN a;END$$;
 ALTER FUNCTION world_v2.beneficial_rent_admission(text) OWNER TO ${owner};
 ${originalRole}\n${originalHeader}
 ALTER FUNCTION world_v2.beneficial_rent_role(name) OWNER TO ${owner};
 ALTER FUNCTION world_v2.lock_postwar_beneficial_rent_header(text,text) OWNER TO ${owner};
 REVOKE ALL ON FUNCTION world_v2.beneficial_rent_admission(text),world_v2.beneficial_rent_role(name),world_v2.lock_postwar_beneficial_rent_header(text,text) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION world_v2.lock_postwar_beneficial_rent_header(text,text) TO ${reader};
 `);
  await db.query(
    "INSERT INTO world_v2.runtime_opening_admission VALUES($1,'SEED','SEED_FP','ADMISSION')",
    [world],
  );
  await db.query('INSERT INTO world_v2.world_head VALUES($1,0,0)', [world]);
  const receipt = JSON.stringify({
    fingerprint: fp,
    countryId: country,
    leases: [
      { leaseId: lease, startTick: '10', endTick: '40', periodTicks: '10' },
      { leaseId: 'LEASE_B', startTick: '20', endTick: '60', periodTicks: '20' },
    ],
  });
  await db.query(
    "INSERT INTO world_v2.postwar_beneficial_rent_source VALUES($1,$2,'REG','SEED','SEED_FP','PARENT','ADMISSION','SEED_SHA','BUNDLE',$3,$4,'SOURCE','SOURCE_HASH')",
    [world, country, fp, receipt],
  );
  await db.exec('SET SESSION AUTHORIZATION postgres');
  await assert.rejects(
    db.exec(sql),
    /CONTINUOUS_RENT_DUE_ORIGINAL_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  await db.exec(sql.replace(sentinel, ''));
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  const payload = JSON.stringify({
    schemaVersion: 'beneficial-housing-rent-command.v1',
    leaseId: lease,
    periodIndex: '0',
    genesisReceiptFingerprint: fp,
  });
  const verifier = readFileSync(
    'database/proposals/continuous-owner/rent-source-scope-review.sql',
    'utf8',
  );
  const compact = readFileSync(
    'database/proposals/beneficial-rent-chunked-opening/beneficial-rent-compact-scope.sql',
    'utf8',
  );
  const bundle = compact.match(/m\.bundle_sha256='([a-f0-9]{64})'/u)[1];
  await assert.rejects(db.exec(verifier), /RENT_SCOPE_REVIEW_ONLY_UNBOUND/);
  await db.exec('ROLLBACK');
  // Disposable source-only transaction. The existing role, RLS, header and
  // canonicalizer are real. The compact admission response is fixture-only.
  await db.exec('BEGIN');
  await db.exec(
    compact.slice(
      compact.indexOf(
        'CREATE FUNCTION world_v2.beneficial_rent_compact_canonical_json',
      ),
      compact.indexOf(
        'CREATE FUNCTION world_v2.assert_beneficial_rent_compact_scope_original',
      ),
    ),
  );
  await db.exec(
    verifier.slice(
      verifier.indexOf('CREATE FUNCTION'),
      verifier.lastIndexOf('COMMIT;'),
    ),
  );
  await db.exec(`
   DELETE FROM world_v2.postwar_beneficial_rent_source;
   CREATE FUNCTION world_v2.fixture_verify_rent(text,text) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT world_v2.verify_rent_source_scope($1,$2)$$;
   ALTER FUNCTION world_v2.fixture_verify_rent(text,text) OWNER TO ${owner};
   CREATE FUNCTION world_v2.fixture_replay_rent(text,text,bigint,bigint,bigint) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT world_v2.verify_rent_replay_scope($1,$2,$3,$4,$5)$$;
   ALTER FUNCTION world_v2.fixture_replay_rent(text,text,bigint,bigint,bigint) OWNER TO ${owner};
   INSERT INTO world_v2.postwar_beneficial_rent_source
   SELECT '${world}',c,'BENEFICIAL_RENT_'||upper(encode(sha256(convert_to(jsonb_build_array('${world}',c,'SEED_FP','${bundle}')::text,'UTF8')),'hex')),
    'SEED','SEED_FP','PARENT','ADMISSION','SEED_SHA','${bundle}','FP_'||c,
    jsonb_build_object('countryId',c,'fingerprint','FP_'||c,'reclassificationBatchId','BATCH')::text,'SOURCE','HASH'
   FROM (select 'COUNTRY_'||lpad(i::text,2,'0') c from generate_series(1,70) i) x;
   UPDATE world_v2.postwar_beneficial_rent_source SET receipt_fingerprint='${fp}',
    receipt_bytes=('${receipt}'::jsonb || jsonb_build_object('reclassificationBatchId','BATCH'))::text
    WHERE country_id='${country}';
   CREATE TEMP TABLE fixture_compact AS SELECT jsonb_build_object('bundle_sha256','${bundle}','canonical_seed_sha256','SEED_SHA','parent_seed_fingerprint','PARENT',
    'scope_tuples',jsonb_agg(jsonb_build_array(country_id,receipt_fingerprint,source_id,source_payload_hash,'BATCH',encode(sha256(convert_to(world_v2.beneficial_rent_compact_canonical_json(receipt_bytes::jsonb),'UTF8')),'hex')))) proof
   FROM world_v2.postwar_beneficial_rent_source;
   CREATE FUNCTION world_v2.read_beneficial_rent_compact_scope(text,text,text,text,text,integer) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$SELECT proof FROM pg_temp.fixture_compact WHERE $6=645032$$;
  `);
  const insertEvent = async () => {
    await db.query(
      "INSERT INTO world_v2.authoritative_event VALUES($1,'E0','CMD_0',1,'POSTWAR_BENEFICIAL_HOUSING_RENT_SETTLED_V1',1,20,$2)",
      [
        world,
        JSON.stringify({
          ...JSON.parse(payload),
          schemaVersion: 'beneficial-housing-rent-event.v1',
        }),
      ],
    );
  };
  const replay = async (v, seq, tick = '30', admission = 'ADMISSION') => {
    await db.exec('SET LOCAL ROLE ' + reader);
    const [{ ok }] = await rows(
      'SELECT world_v2.fixture_replay_rent($1,$2,$3,$4,$5) ok',
      [world, admission, tick, v, seq],
    );
    await db.exec('RESET ROLE');
    return ok;
  };
  assert.equal(await replay(0, 0), true);
  const dueReader =
    'world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint)';
  for (const change of [
    `REVOKE EXECUTE ON FUNCTION ${dueReader} FROM ${reader}`,
    `GRANT EXECUTE ON FUNCTION ${dueReader} TO ${publisher}`,
    `GRANT EXECUTE ON FUNCTION ${dueReader} TO PUBLIC`,
    `ALTER FUNCTION ${dueReader} RENAME TO fixture_missing_due_reader`,
  ]) {
    await db.exec('SAVEPOINT changed_reader');
    await db.exec(change);
    assert.equal(await replay(0, 0), false);
    await db.exec('ROLLBACK TO changed_reader');
  }
  assert.equal(await replay(1, 0), false);
  assert.equal(await replay(0, 0, '30', 'OTHER'), false);
  assert.equal(await replay(0, 0, null), false);
  assert.equal(
    (
      await rows(
        "SELECT has_function_privilege($1,'world_v2.verify_rent_replay_scope(text,text,bigint,bigint,bigint)','EXECUTE') ok",
        [reader],
      )
    )[0].ok,
    false,
  );
  await db.query(
    "INSERT INTO world_v2.command_submission VALUES($1,$2,'CMD_0',$3,'POSTWAR_BENEFICIAL_HOUSING_RENT_V1',NULL,$4,20)",
    [world, country, commandFp, payload],
  );
  await db.query(
    "INSERT INTO world_v2.command_receipt VALUES($1,'CMD_0',$2,'COMMITTED',1,20,'[\"E0\"]')",
    [world, commandFp],
  );
  await db.exec(
    'UPDATE world_v2.world_head SET world_version=1,event_sequence=1',
  );
  await insertEvent();
  assert.equal(await replay(1, 1), true);
  for (const table of ['command_submission', 'command_receipt']) {
    await db.exec('SAVEPOINT incomplete_history');
    await db.exec('DELETE FROM world_v2.' + table);
    assert.equal(await replay(1, 1), false);
    await db.exec('ROLLBACK TO incomplete_history');
  }
  assert.equal(await replay(1, 1), true);
  for (const [change, error] of [
    [
      "UPDATE world_v2.command_submission SET canonical_payload=jsonb_set(canonical_payload::jsonb,'{leaseId}','\"UNKNOWN\"')::text",
      /EXACT_LEASE_REQUIRED/,
    ],
    ['DELETE FROM world_v2.authoritative_event', /EVENT_LINEAGE_INVALID/],
    [
      "UPDATE world_v2.command_submission SET canonical_payload=jsonb_set(canonical_payload::jsonb,'{periodIndex}','\"2\"')::text",
      /COMMITTED_PERIOD_LINEAGE_INVALID/,
    ],
  ]) {
    await db.exec('SAVEPOINT bad_history');
    await db.exec(change);
    await assert.rejects(replay(1, 1), error);
    await db.exec('ROLLBACK TO bad_history');
  }
  const verify = async (expected) => {
    await db.exec('SET LOCAL ROLE ' + reader);
    assert.equal(
      (
        await rows("SELECT world_v2.fixture_verify_rent($1,'ADMISSION') ok", [
          world,
        ])
      )[0].ok,
      expected,
    );
    await db.exec('RESET ROLE');
  };
  await verify(true);
  for (const change of [
    "DELETE FROM world_v2.postwar_beneficial_rent_source WHERE country_id='COUNTRY_70'",
    "UPDATE world_v2.postwar_beneficial_rent_source SET source_payload_hash='DRIFT' WHERE country_id='COUNTRY_01'",
    "UPDATE world_v2.postwar_beneficial_rent_source SET receipt_bytes=(receipt_bytes::jsonb || '{\"extra\":true}'::jsonb)::text WHERE country_id='COUNTRY_12'",
    "INSERT INTO world_v2.postwar_beneficial_rent_revocation SELECT world_id,registration_ref,'REVOKED' FROM world_v2.postwar_beneficial_rent_source LIMIT 1",
  ]) {
    await db.exec('SAVEPOINT changed');
    await db.exec(change);
    await verify(false);
    assert.equal(await replay(1, 1), false);
    await db.exec('ROLLBACK TO changed');
  }
  await db.exec('ROLLBACK');
  const call = async (
    tick = '20',
    version = '0',
    seq = '0',
    leaseId = lease,
    role = reader,
  ) => {
    await db.exec('BEGIN;SET LOCAL ROLE ' + role);
    try {
      const v = (
        await rows(
          'select world_v2.read_continuous_beneficial_rent_due_original($1,$2,$3,$4::bigint,$5::bigint,$6::bigint) s',
          [world, country, leaseId, tick, version, seq],
        )
      )[0].s;
      assert.equal(
        (
          await rows(
            "select coalesce(current_setting('econmind.beneficial_rent_world',true),'') v",
          )
        )[0].v,
        '',
      );
      await db.exec('COMMIT');
      return v;
    } catch (e) {
      await db.exec('ROLLBACK');
      throw e;
    }
  };
  const future = await call('19');
  assert.equal(future.state, 'NOT_DUE');
  const futureCheck = {
    worldId: world,
    countryId: country,
    leaseId: lease,
    registrationRef: 'REG',
    seedFingerprint: 'SEED_FP',
    genesisReceiptFingerprint: fp,
    worldVersion: '0',
    eventSequence: '0',
    simTime: '19',
    nextPeriodIndex: '0',
    startTick: '10',
    endTick: '40',
    periodTicks: '10',
    coreDue: undefined,
    coreNextUnpaid: {
      countryId: country,
      leaseId: lease,
      periodIndex: '0',
      dueSimTime: '20',
      genesisReceiptFingerprint: fp,
    },
    sql: future,
  };
  assertContinuousRentDueOriginal(futureCheck);
  assert.throws(
    () =>
      assertContinuousRentDueOriginal({ ...futureCheck, coreNextUnpaid: null }),
    /SQL_CORE_DUE_ORIGINAL_MISMATCH/,
  );
  assert.throws(
    () =>
      assertContinuousRentDueOriginal({
        ...futureCheck,
        coreNextUnpaid: { ...futureCheck.coreNextUnpaid, dueSimTime: '21' },
      }),
    /SQL_CORE_DUE_ORIGINAL_MISMATCH/,
  );
  const open = await call();
  assert.equal(open.state, 'DUE');
  assert.equal(open.periodIndex, '0');
  assert.equal(open.dueSimTime, '20');
  const batch = async (
    ids,
    tick = '20',
    version = '0',
    seq = '0',
    role = reader,
  ) => {
    await db.exec('BEGIN;SET LOCAL ROLE ' + role);
    try {
      const v = await rows(CONTINUOUS_RENT_DUE_ORIGINAL_BATCH_SQL, [
        world,
        country,
        JSON.stringify(ids),
        tick,
        version,
        seq,
      ]);
      assert.equal(
        (
          await rows(
            "select coalesce(current_setting('econmind.beneficial_rent_world',true),'') v",
          )
        )[0].v,
        '',
      );
      await db.exec('COMMIT');
      return v;
    } catch (e) {
      await db.exec('ROLLBACK');
      throw e;
    }
  };
  const second = await call('20', '0', '0', 'LEASE_B');
  assert.equal(second.state, 'NOT_DUE');
  assert.equal(second.dueSimTime, '40');
  assert.deepEqual(await batch(['LEASE_B', lease]), [
    { lease_id: 'LEASE_B', scope: second },
    { lease_id: lease, scope: open },
  ]);
  assert.deepEqual(await batch([]), []);
  await assert.rejects(batch([lease, 'WRONG']), /EXACT_LEASE_REQUIRED/);
  await assert.rejects(batch([lease, 'LEASE_B'], '20', '1'), /HEAD_CHANGED/);
  await assert.rejects(
    batch([lease, 'LEASE_B'], '20', '0', '0', publisher),
    /permission denied/,
  );

  await assert.rejects(call('20', '1'), /HEAD_CHANGED/);
  await assert.rejects(call('20', '0', '0', 'WRONG'), /EXACT_LEASE_REQUIRED/);
  await assert.rejects(
    call('20', '0', '0', lease, publisher),
    /permission denied/,
  );
  await db.query(
    "INSERT INTO world_v2.command_submission VALUES($1,$2,'CMD_0',$3,'POSTWAR_BENEFICIAL_HOUSING_RENT_V1',NULL,$4,20)",
    [world, country, commandFp, payload],
  );
  await db.query(
    "INSERT INTO world_v2.command_receipt VALUES($1,'CMD_0',$2,'REJECTED',0,20,'[]')",
    [world, commandFp],
  );
  assert.equal((await call()).periodIndex, '0');
  await db.query(
    "UPDATE world_v2.command_receipt SET outcome='COMMITTED',world_version_after=1,event_ids='[\"E0\"]' WHERE command_id='CMD_0'",
  );
  await db.query(
    'UPDATE world_v2.world_head SET world_version=1,event_sequence=1 WHERE world_id=$1',
    [world],
  );
  await assert.rejects(call('30', '1', '1'), /EVENT_LINEAGE_INVALID/);
  await insertEvent();
  for (const change of [
    'UPDATE world_v2.authoritative_event SET event_sequence=2',
    'UPDATE world_v2.authoritative_event SET sim_time=21',
    "UPDATE world_v2.authoritative_event SET canonical_payload=jsonb_set(canonical_payload::jsonb,'{leaseId}','\"LEASE_B\"')::text",
    "UPDATE world_v2.authoritative_event SET canonical_payload=jsonb_set(canonical_payload::jsonb,'{periodIndex}','\"1\"')::text",
    "UPDATE world_v2.authoritative_event SET canonical_payload='{}'",
    "INSERT INTO world_v2.authoritative_event SELECT world_id,'E1',causation_command_id,world_version,event_type,2,sim_time,canonical_payload FROM world_v2.authoritative_event",
    'UPDATE world_v2.command_receipt SET event_ids=\'["E0","E1"]\'; INSERT INTO world_v2.authoritative_event SELECT world_id,\'E1\',causation_command_id,world_version,event_type,2,sim_time,canonical_payload FROM world_v2.authoritative_event; UPDATE world_v2.world_head SET event_sequence=2',
  ]) {
    await db.exec('BEGIN');
    try {
      await db.exec(change);
      const [{ event_sequence: seq }] = await rows(
        'SELECT event_sequence FROM world_v2.world_head',
      );
      await db.exec('SET LOCAL ROLE ' + reader);
      await assert.rejects(
        rows(
          'SELECT world_v2.read_continuous_beneficial_rent_due_original($1,$2,$3,30,1,$4)',
          [world, country, lease, seq],
        ),
        /EVENT_LINEAGE_INVALID/,
        change,
      );
    } finally {
      await db.exec('ROLLBACK');
    }
  }
  // A filtered ledger cannot turn paid period 0 back into an unpaid one.
  const snapshot = async () =>
    rows(`
    SELECT (SELECT jsonb_agg(h) FROM world_v2.world_head h) head,
           (SELECT jsonb_agg(c) FROM world_v2.command_submission c) commands,
           (SELECT jsonb_agg(r) FROM world_v2.command_receipt r) receipts,
           (SELECT jsonb_agg(e) FROM world_v2.authoritative_event e) events,
           (SELECT jsonb_agg(s ORDER BY country_id) FROM world_v2.postwar_beneficial_rent_source s) originals`);
  const prior = await snapshot();
  const active = [
    'command_submission',
    'command_receipt',
    'authoritative_event',
  ];
  for (const table of active) {
    await db.exec(`ALTER TABLE world_v2.${table} ENABLE ROW LEVEL SECURITY;
      CREATE POLICY rent_world ON world_v2.${table} FOR SELECT TO ${owner}
      USING (world_id=current_setting('econmind.beneficial_rent_world',true))`);
  }
  const paidBatch = () => batch([lease, 'LEASE_B'], '20', '1', '1');
  const paid = await paidBatch();
  assert.equal(paid[0].scope.periodIndex, '1');
  assert.equal(paid[0].scope.state, 'NOT_DUE');
  const leases = JSON.parse(receipt).leases;
  const index = indexContinuousRentPeriods(leases, [{ leaseId: lease }], []);
  const checkPaid = (sql) =>
    assertContinuousRentDueOriginal({
      ...leases[0],
      worldId: world,
      countryId: country,
      registrationRef: 'REG',
      seedFingerprint: 'SEED_FP',
      genesisReceiptFingerprint: fp,
      worldVersion: '1',
      eventSequence: '1',
      simTime: '20',
      nextPeriodIndex: index(lease).nextPeriodIndex,
      coreDue: index(lease).due,
      coreNextUnpaid: {
        countryId: country,
        leaseId: lease,
        periodIndex: '1',
        dueSimTime: '30',
        genesisReceiptFingerprint: fp,
      },
      sql,
    });
  checkPaid(paid[0].scope);
  assert.throws(() => checkPaid(open), /SQL_CORE_DUE_ORIGINAL_MISMATCH/);
  console.log(
    'PASS worker accepted paid snapshot and rejected stale unpaid response',
  );
  assert.deepEqual(await paidBatch(), paid);
  for (const table of active) {
    await db.exec(`CREATE POLICY hide ON world_v2.${table} AS RESTRICTIVE
      FOR SELECT TO ${owner} USING (false)`);
    try {
      await assert.rejects(
        paidBatch(),
        /HISTORY_INCOMPLETE|EVENT_LINEAGE_INVALID/,
        table,
      );
      console.log('PASS filtered history rejected', table);
    } finally {
      await db.exec('DROP POLICY hide ON world_v2.' + table);
    }
    assert.deepEqual(await paidBatch(), paid);
  }
  await db.exec(`
    INSERT INTO world_v2.authoritative_event
    SELECT world_id,'E1',causation_command_id,world_version,event_type,2,sim_time,canonical_payload
    FROM world_v2.authoritative_event WHERE event_id='E0';
    UPDATE world_v2.world_head SET event_sequence=2;
    CREATE POLICY hide_extra ON world_v2.authoritative_event AS RESTRICTIVE
      FOR SELECT TO ${owner} USING (event_id <> 'E1')`);
  try {
    await assert.rejects(call('20', '1', '2'), /HISTORY_INCOMPLETE/);
    console.log('PASS filtered extra causal event rejected');
  } finally {
    await db.exec(`DROP POLICY hide_extra ON world_v2.authoritative_event;
      DELETE FROM world_v2.authoritative_event WHERE event_id='E1';
      UPDATE world_v2.world_head SET event_sequence=1`);
  }
  assert.deepEqual(await paidBatch(), paid);
  assert.deepEqual(await snapshot(), prior);
  console.log(
    'PASS idempotent batch and unchanged head, commands, receipts, events, originals',
  );
  const next = await call('30', '1', '1');
  assert.equal(next.periodIndex, '1');
  assert.equal(next.dueSimTime, '30');
  assert.deepEqual(await batch([lease, 'LEASE_B'], '30', '1', '1'), [
    { lease_id: lease, scope: next },
    { lease_id: 'LEASE_B', scope: await call('30', '1', '1', 'LEASE_B') },
  ]);
  await db.query(
    "UPDATE world_v2.command_submission SET canonical_payload=jsonb_set(canonical_payload::jsonb,'{periodIndex}','\"2\"')::text WHERE command_id='CMD_0'",
  );
  await assert.rejects(
    call('30', '1', '1'),
    /COMMITTED_PERIOD_LINEAGE_INVALID/,
  );
  await db.query(
    "UPDATE world_v2.command_submission SET canonical_payload=$1 WHERE command_id='CMD_0'",
    [payload],
  );
  await db.query(
    "INSERT INTO world_v2.postwar_beneficial_rent_revocation VALUES($1,'REG','FIXTURE')",
    [world],
  );
  await assert.rejects(call('30', '1', '1'), /SOURCE_REQUIRED/);
  await assert.rejects(
    batch([lease, 'LEASE_B'], '30', '1', '1'),
    /SOURCE_REQUIRED/,
  );
  console.log(
    'CONTINUOUS_RENT_DUE_ORIGINAL_ACTUAL_HEADER_COMMITTED_LINEAGE_NO_PUBLICATION_PASS',
    native ? 'PG17' : 'PGLITE',
  );
} finally {
  await db.close();
}
