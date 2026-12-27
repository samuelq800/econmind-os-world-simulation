import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
const native = process.env.ECONMIND_WAGE_DUE_PG17_TEST === '1',
  H = (x) => createHash('sha256').update(x).digest('hex');
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55490');
  const c = new Client({
    host: '127.0.0.1',
    port: 55490,
    database: 'postgres',
    user: 'fixture_super',
    password: 'disposable-wage-due-fixture-password',
    statement_timeout: 15000,
  });
  await c.connect();
  const p = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_industry_wage_due_fixture');
  assert.equal(p.session_user, 'fixture_super');
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55490);
  assert.equal(p.db, 'postgres');
  assert.equal(p.recovery, false);
  assert.match(p.version, /^17[0-9]{4}$/);
  assert.equal(
    Number(
      (
        await c.query(
          "select count(*) n from pg_namespace where nspname='world_v2'",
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
const w = 'WORLD_FIXTURE',
  country = 'COUNTRY_01',
  fp = 'sha256:' + 'a'.repeat(64),
  eventFP = 'sha256:' + 'b'.repeat(64),
  workFP = 'sha256:' + 'c'.repeat(64),
  wageFP = 'sha256:' + 'd'.repeat(64),
  permit = 'A'.repeat(64),
  admission = 'ADMISSION_' + permit;
const original = 'fixture-actual-shaped-source',
  sourceHash = H(original);
const body = JSON.stringify({
  schemaVersion: 'postwar-industry-completed-work-v1',
  worldId: w,
  countryId: country,
  seedId: 'SEED_FIXTURE',
  seedFingerprint: fp,
  admissionRef: admission,
  facilityId: 'FACILITY_1',
  runId: 'RUN_1',
  policy: { sourceRef: 'SOURCE_1', sourceRawSha256: sourceHash },
});
const bodyHash = 'sha256:' + H('SHA-256\n' + body);
const key =
    'INDUSTRY_WAGE_' +
    H(
      JSON.stringify([
        w,
        fp,
        eventFP,
        'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',
      ]),
    ).toUpperCase(),
  command = 'COMMAND_' + key;
const event = {
  eventType: 'INDUSTRY_OPERATING_WAGE_DUE_V1',
  priorityId: 'ORDER_PRIORITY_000',
  status: 'PENDING',
  scheduledEventId: 'WORK_COMMAND',
  idempotencyKey: key,
  dueSimTime: '60000',
};
const source = async (x = event) =>
  (
    await db.query(
      'select private.continuous_industry_wage_due_source($1,$2::jsonb) s',
      [w, JSON.stringify(x)],
    )
  ).rows[0].s;
const publication = async (x = event) =>
  (
    await db.query(
      'select private.continuous_industry_wage_due_publication($1,$2::jsonb) p',
      [w, JSON.stringify(x)],
    )
  ).rows[0].p;
try {
  await db.exec(`
CREATE SCHEMA world_v2;CREATE SCHEMA private;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE TABLE world_v2.command_submission(world_id text,command_id text,command_type text,office_id text,country_id text,command_fingerprint text,sim_time bigint,canonical_payload text,idempotency_key text,primary key(world_id,command_id));
CREATE TABLE world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,event_ids jsonb,world_version_after bigint,primary key(world_id,command_id));
CREATE TABLE world_v2.authoritative_event(world_id text,event_id text,causation_command_id text,event_type text,corrects_event_id text,world_version bigint,payload_sha256 text,event_fingerprint text,canonical_payload text,primary key(world_id,event_id));
CREATE TABLE world_v2.runtime_opening_admission(world_id text,seed_id text,seed_fingerprint text,admission_ref text,model_version text,replay_binding text,admitted_at_real timestamptz);
CREATE TABLE world_v2.runtime_admission_publication_permit(world_id text,seed_id text,seed_fingerprint text,authorization_sha256 text,authorization_id text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
CREATE TABLE world_v2.runtime_admission_publication_revocation(authorization_id text);
CREATE TABLE world_v2.financial_posting_batch(world_id text,causation_command_id text);
CREATE TABLE world_v2.inventory_posting(world_id text,causation_command_id text);
CREATE TABLE world_v2.postwar_industry_first_day_source(world_id text,country_id text,facility_id text,source_ref text,source_sha256 text,source_text text,seed_id text,seed_fingerprint text,admission_ref text,registration_ref text);
CREATE TABLE world_v2.postwar_industry_first_day_source_revocation(world_id text,source_ref text);
CREATE TABLE world_v2.postwar_industry_original_revocation(world_id text,registration_ref text);
CREATE TABLE world_v2.postwar_industry_wage_publication(world_id text,work_event_id text,policy_version text,work_event_fingerprint text,command_id text,command_fingerprint text,source_ref text,country_id text,facility_id text,run_id text,seed_fingerprint text,admission_ref text);
CREATE FUNCTION world_v2.authoritative_sha256(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$SELECT encode(sha256(convert_to(value,'UTF8')),'hex')$$;
`);
  const canon = readFileSync(
    new URL(
      '../../database/proposals/canonical-json-scalar-fast-path.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(canon);
  const sql = readFileSync(
    new URL(
      '../../database/proposals/continuous-owner/industry-wage-due-source-review.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await assert.rejects(
    db.exec(sql),
    /CONTINUOUS_INDUSTRY_WAGE_SOURCE_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  const sentinel =
    "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_WAGE_SOURCE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
  assert.equal(sql.split(sentinel).length, 2);
  await db.exec(sql.replace(sentinel, ''));
  await db.query(
    "INSERT INTO world_v2.command_submission VALUES ($1,'WORK_COMMAND','CORE_INDUSTRY_FIRST_DAY_WORK_V1',NULL,$2,$3,60000,'{}','WORK_KEY')",
    [w, country, workFP],
  );
  await db.query(
    "INSERT INTO world_v2.command_receipt VALUES ($1,'WORK_COMMAND',$2,'COMMITTED','[\"WORK_EVENT\"]'::jsonb,1)",
    [w, workFP],
  );
  await db.query(
    "INSERT INTO world_v2.authoritative_event VALUES ($1,'WORK_EVENT','WORK_COMMAND','INDUSTRY_FIRST_DAY_WORK_COMPLETED_V1',NULL,1,$2,$3,$4)",
    [w, bodyHash, eventFP, body],
  );
  await db.query(
    "INSERT INTO world_v2.runtime_opening_admission VALUES ($1,'SEED_FIXTURE',$2,$3,'MODEL','REPLAY','2026-01-01T00:01Z')",
    [w, fp, admission],
  );
  await db.query(
    "INSERT INTO world_v2.runtime_admission_publication_permit VALUES ($1,'SEED_FIXTURE',$2,$3,'PERMIT_1','MODEL','REPLAY','2026-01-01T00:00Z','2026-01-01T00:05Z')",
    [w, fp, permit],
  );
  await db.query(
    "INSERT INTO world_v2.postwar_industry_first_day_source VALUES ($1,$2,'FACILITY_1','SOURCE_1',$3,$4,'SEED_FIXTURE',$5,$6,'REG_1')",
    [w, country, sourceHash, original, fp, admission],
  );
  const good = await source();
  assert.equal(good.expectedCommandId, command);
  assert.equal(good.workEventFingerprint, eventFP);
  assert.equal(good.runId, 'RUN_1');
  assert.equal(await publication(), null);
  for (const patch of [
    { eventType: 'OTHER' },
    { priorityId: 'ORDER_PRIORITY_100' },
    { status: 'COMPLETED' },
    { dueSimTime: '59999' },
    { dueSimTime: '86400000' },
    { idempotencyKey: 'OTHER' },
    { scheduledEventId: 'OTHER' },
  ])
    assert.equal(await source({ ...event, ...patch }), null);
  const neg = async (set, clear) => {
    await db.exec(set);
    assert.equal(await source(), null);
    await db.exec(clear);
  };
  await neg(
    "UPDATE world_v2.command_receipt SET outcome='REJECTED'",
    "UPDATE world_v2.command_receipt SET outcome='COMMITTED'",
  );
  await neg(
    "UPDATE world_v2.authoritative_event SET corrects_event_id='OTHER'",
    'UPDATE world_v2.authoritative_event SET corrects_event_id=NULL',
  );
  await neg(
    "UPDATE world_v2.authoritative_event SET payload_sha256='wrong'",
    "UPDATE world_v2.authoritative_event SET payload_sha256='" + bodyHash + "'",
  );
  await neg(
    "INSERT INTO world_v2.financial_posting_batch VALUES ('WORLD_FIXTURE','WORK_COMMAND')",
    'DELETE FROM world_v2.financial_posting_batch',
  );
  await neg(
    "INSERT INTO world_v2.inventory_posting VALUES ('WORLD_FIXTURE','WORK_COMMAND')",
    'DELETE FROM world_v2.inventory_posting',
  );
  await neg(
    "INSERT INTO world_v2.runtime_admission_publication_revocation VALUES ('PERMIT_1')",
    'DELETE FROM world_v2.runtime_admission_publication_revocation',
  );
  await neg(
    "INSERT INTO world_v2.postwar_industry_first_day_source_revocation VALUES ('WORLD_FIXTURE','SOURCE_1')",
    'DELETE FROM world_v2.postwar_industry_first_day_source_revocation',
  );
  await neg(
    "INSERT INTO world_v2.postwar_industry_original_revocation VALUES ('WORLD_FIXTURE','REG_1')",
    'DELETE FROM world_v2.postwar_industry_original_revocation',
  );
  await neg(
    "UPDATE world_v2.postwar_industry_first_day_source SET source_text='tampered'",
    "UPDATE world_v2.postwar_industry_first_day_source SET source_text='" +
      original +
      "'",
  );
  const wage = JSON.stringify({
    schemaVersion: 'industry-operating-wage-payment-v1',
    workEventId: 'WORK_EVENT',
    workEventFingerprint: eventFP,
    policyVersion: 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',
  });
  await db.query(
    "INSERT INTO world_v2.command_submission VALUES ($1,$2,'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1',NULL,$3,$4,60000,$5,$6)",
    [w, command, country, wageFP, wage, key],
  );
  await db.query(
    "INSERT INTO world_v2.postwar_industry_wage_publication VALUES ($1,'WORK_EVENT','INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',$2,$3,$4,'SOURCE_1',$5,'FACILITY_1','RUN_1',$6,$7)",
    [w, eventFP, command, wageFP, country, fp, admission],
  );
  assert.deepEqual(await publication(), {
    commandId: command,
    commandFingerprint: wageFP,
  });
  await db.exec(
    "UPDATE world_v2.postwar_industry_wage_publication SET run_id='OTHER'",
  );
  await assert.rejects(
    publication(),
    /CONTINUOUS_WAGE_PUBLICATION_SCOPE_INVALID/,
  );
  await db.exec(
    "UPDATE world_v2.postwar_industry_wage_publication SET run_id='RUN_1'",
  );
  await db.exec(
    "UPDATE world_v2.command_submission SET canonical_payload='{}' WHERE command_type='CORE_INDUSTRY_OPERATING_WAGE_PAY_V1'",
  );
  await assert.rejects(publication(), /CONTINUOUS_WAGE_COMMAND_SCOPE_INVALID/);
  await db.query(
    "UPDATE world_v2.command_submission SET canonical_payload=$1 WHERE command_type='CORE_INDUSTRY_OPERATING_WAGE_PAY_V1'",
    [wage],
  );
  assert.deepEqual(await publication(), {
    commandId: command,
    commandFingerprint: wageFP,
  });
  const fence = (
    await db.query(
      "select count(*)=2 ok,not bool_or(prosecdef) invoker,not bool_or(has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE') or has_function_privilege('service_role',oid,'EXECUTE')) denied from pg_proc where pronamespace='private'::regnamespace and proname in ('continuous_industry_wage_due_source','continuous_industry_wage_due_publication')",
    )
  ).rows[0];
  assert.ok(Object.values(fence).every((x) => x === true));
  assert.equal(
    Number(
      (
        await db.query(
          'select count(*) n from world_v2.postwar_industry_wage_publication',
        )
      ).rows[0].n,
    ),
    1,
  );
  console.log(
    'CONTINUOUS_WAGE_DUE_REAL_SOURCE_SHAPE_AND_NEGATIVE_PASS',
    native ? 'PG17' : 'PGLITE',
    JSON.stringify(fence),
  );
} finally {
  await db.close();
}
