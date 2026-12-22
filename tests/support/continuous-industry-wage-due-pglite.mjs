// Isolated source-link proof, not deployed, and not a host qualification.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  installAdditionalOwnerSplices,
  additionalOwnerFixture,
} from './continuous-additional-owner-splices-fixture.mjs';
const db = await additionalOwnerFixture('econmind_wage_owner_disposable');
const sha = (x) => createHash('sha256').update(x).digest('hex');
const world = 'WORLD_FIXTURE',
  seed = 'sha256:' + 'a'.repeat(64),
  fp = 'sha256:' + 'b'.repeat(64),
  eventFp = 'sha256:' + 'c'.repeat(64),
  finalFp = 'sha256:' + 'd'.repeat(64);
try {
  await db.exec(`
create schema world_v2;create schema private;
create role anon;create role authenticated;create role service_role;
create table world_v2.command_submission(world_id text,command_id text,command_fingerprint text,command_type text,office_id text,country_id text,canonical_payload text,sim_time bigint,idempotency_key text,primary key(world_id,command_id));
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,world_version_after bigint,event_ids jsonb);
create table world_v2.authoritative_event(world_id text,event_id text,world_version bigint,causation_command_id text,event_type text,sim_time bigint,event_fingerprint text,canonical_payload text,payload_sha256 text,corrects_event_id text);
create table world_v2.financial_posting_batch(world_id text,causation_command_id text);
create table world_v2.inventory_posting(world_id text,causation_command_id text);
create table world_v2.runtime_opening_admission(world_id text,seed_id text,seed_fingerprint text,admission_ref text);
create table world_v2.postwar_industry_first_day_source(world_id text,country_id text,facility_id text,source_ref text,source_sha256 text,source_text text,seed_id text,seed_fingerprint text,admission_ref text,registration_ref text);
create table world_v2.postwar_industry_first_day_source_revocation(world_id text,source_ref text);
create table world_v2.postwar_industry_original_revocation(world_id text,registration_ref text);
create table world_v2.postwar_industry_wage_publication(world_id text,country_id text,facility_id text,run_id text,work_event_id text,work_event_fingerprint text,command_id text,command_fingerprint text,policy_version text,source_ref text,seed_fingerprint text,admission_ref text);
`);
  const canon = await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const stop = canon.indexOf(
    'create or replace function world_v2.authoritative_sha256',
  );
  await db.exec(canon.slice(0, stop));
  await db.exec(
    "create function world_v2.authoritative_sha256(value text) returns text language sql immutable as $$select encode(sha256(convert_to(value,'UTF8')),'hex')$$",
  );
  await installAdditionalOwnerSplices(db, 'INDUSTRY');
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/industry-wage-due-publication-link.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await db.query(
    "insert into world_v2.runtime_opening_admission values($1,'SEED_1',$2,'ADMISSION_1')",
    [world, seed],
  );
  const sourceText = 'actual fixture source',
    sourceSha = sha(sourceText),
    key =
      'INDUSTRY_WAGE_' +
      sha(
        JSON.stringify([
          world,
          seed,
          eventFp,
          'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',
        ]),
      ).toUpperCase();
  await db.query(
    "insert into world_v2.postwar_industry_first_day_source values($1,'COUNTRY_01','FACILITY_1','SOURCE_1',$2,$3,'SEED_1',$4,'ADMISSION_1','REG_1')",
    [world, sourceSha, sourceText, seed],
  );
  const ev = {
    scheduledEventId: 'WORK_EVENT_1',
    eventType: 'INDUSTRY_OPERATING_WAGE_DUE_V1',
    priorityId: 'ORDER_PRIORITY_000',
    status: 'PENDING',
    dueSimTime: '1000',
    idempotencyKey: key,
  };
  const source = async (e) =>
    (
      await db.query(
        'select private.continuous_industry_wage_due_source($1,$2) s',
        [world, e],
      )
    ).rows[0].s;
  const link = async (e) =>
    (
      await db.query(
        'select private.continuous_industry_wage_publication_link($1,$2,$3) s',
        [world, e, 'e'.repeat(64)],
      )
    ).rows[0].s;
  const body = {
    schemaVersion: 'postwar-industry-completed-work-v1',
    seedId: 'SEED_1',
    seedFingerprint: seed,
    admissionRef: 'ADMISSION_1',
    worldId: world,
    countryId: 'COUNTRY_01',
    facilityId: 'FACILITY_1',
    runId: 'RUN_1',
    policy: { sourceRef: 'SOURCE_1', sourceRawSha256: sourceSha },
  };
  const raw = JSON.stringify(body);
  await db.query(
    "insert into world_v2.command_submission values($1,'WORK_1',$2,'CORE_INDUSTRY_FIRST_DAY_WORK_V1',null,'COUNTRY_01','{}',1000,'WORK_1')",
    [world, fp],
  );
  await db.query(
    "insert into world_v2.authoritative_event values($1,'WORK_EVENT_1',1,'WORK_1','INDUSTRY_FIRST_DAY_WORK_COMPLETED_V1',1000,$2,$3,$4,null)",
    [world, eventFp, raw, 'sha256:' + sha('SHA-256\n' + raw)],
  );
  assert.equal(await source(ev), null);
  await db.query(
    "insert into world_v2.command_receipt values($1,'WORK_1',$2,'COMMITTED',1,'[\"WORK_EVENT_1\"]')",
    [world, fp],
  );
  assert.equal((await source(ev)).expectedCommandId, 'COMMAND_' + key);
  assert.equal(await source({ ...ev, dueSimTime: '999' }), null);
  assert.equal(await source({ ...ev, idempotencyKey: 'WRONG' }), null);
  await db.query("insert into world_v2.inventory_posting values($1,'WORK_1')", [
    world,
  ]);
  assert.equal(await source(ev), null);
  await db.exec('delete from world_v2.inventory_posting');
  assert.equal(await link(ev), null);
  const payload = {
    workEventId: 'WORK_EVENT_1',
    workEventFingerprint: eventFp,
    policyVersion: 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',
  };
  await db.query(
    "insert into world_v2.command_submission values($1,$2,$3,'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1',null,'COUNTRY_01',$4,1000,$5)",
    [world, 'COMMAND_' + key, finalFp, JSON.stringify(payload), key],
  );
  await db.query(
    "insert into world_v2.postwar_industry_wage_publication values($1,'COUNTRY_01','FACILITY_1','RUN_1','WORK_EVENT_1',$2,$3,$4,'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2','SOURCE_1',$5,'ADMISSION_WRONG')",
    [world, eventFp, 'COMMAND_' + key, finalFp, seed],
  );
  await assert.rejects(link(ev), /WAGE_DUE_PUBLICATION_SCOPE_INVALID/);
  await db.exec(
    "update world_v2.postwar_industry_wage_publication set admission_ref='ADMISSION_1'",
  );
  assert.deepEqual(await link(ev), {
    dueKey: 'e'.repeat(64),
    commandId: 'COMMAND_' + key,
    commandFingerprint: finalFp,
  });
  await db.exec(
    "update world_v2.command_submission set sim_time=999 where command_type='CORE_INDUSTRY_OPERATING_WAGE_PAY_V1'",
  );
  await assert.rejects(link(ev), /WAGE_DUE_COMMAND_SCOPE_INVALID/);
  await db.exec(
    "update world_v2.command_submission set sim_time=1000 where command_type='CORE_INDUSTRY_OPERATING_WAGE_PAY_V1'",
  );
  await db.query(
    "insert into world_v2.postwar_industry_original_revocation values($1,'REG_1')",
    [world],
  );
  assert.equal(await source(ev), null);
  assert.equal(await link(ev), null);
  console.log(
    'TEST_ONLY_' +
      (process.env.FIXTURE_PORT ? 'PG17' : 'PGLITE') +
      '_INDUSTRY_WAGE_COMMITTED_WORK_EXACT_LINK_REVOCATION_PASS',
  );
} finally {
  await db.close();
}
