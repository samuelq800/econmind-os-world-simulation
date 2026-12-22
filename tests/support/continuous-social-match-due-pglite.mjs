// Isolated source/link contract test; no live account or authority.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  installAdditionalOwnerSplices,
  additionalOwnerFixture,
} from './continuous-additional-owner-splices-fixture.mjs';
const db = await additionalOwnerFixture('econmind_social_owner_disposable');
const world = 'WORLD_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64),
  finalFp = 'sha256:' + 'b'.repeat(64);
try {
  await db.exec(`
create schema world_v2;create schema private;
create role anon;create role authenticated;create role service_role;
create table world_v2.command_submission(world_id text,command_id text,command_fingerprint text,command_type text,office_id text,country_id text,canonical_payload text,sim_time bigint,idempotency_key text,primary key(world_id,command_id));
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,world_version_after bigint,event_ids jsonb);
create table world_v2.authoritative_event(world_id text,event_id text,world_version bigint,causation_command_id text,event_type text,sim_time bigint);
create table world_v2.social_operating_match_publisher(world_id text,country_id text,grant_ref text,registration_ref text,rule_version text);
create table world_v2.social_operating_match_publisher_revocation(grant_ref text);
create table world_v2.social_operating_source_revocation(registration_ref text);
create table world_v2.social_operating_match_publication(world_id text,plan_command_id text,rule_version text,grant_ref text,command_id text,command_fingerprint text);
`);
  await installAdditionalOwnerSplices(db, 'SOCIAL');
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/social-match-due-publication-link.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await db.query(
    "insert into world_v2.social_operating_match_publisher values($1,'COUNTRY_01','GRANT_1','REG_1','SOCIAL_JOB_MATCH_RULE_V1')",
    [world],
  );
  const id = (
    await db.query(
      "select 'COMMAND_SOCIAL_MATCH_'||upper(encode(sha256(convert_to(jsonb_build_array('GRANT_1'::text,$1::text,'SOCIAL_JOB_MATCH_RULE_V1'::text)::text,'UTF8')),'hex')) id",
      [fp],
    )
  ).rows[0].id;
  const event = {
    scheduledEventId: 'PLAN_1',
    eventType: 'SOCIAL_JOB_MATCH_DUE_V1',
    priorityId: 'ORDER_PRIORITY_000',
    status: 'PENDING',
    dueSimTime: '300',
    idempotencyKey: id,
  };
  const source = async (e) =>
    (
      await db.query(
        'select private.continuous_social_match_due_source($1,$2) s',
        [world, e],
      )
    ).rows[0].s;
  const link = async (e) =>
    (
      await db.query(
        'select private.continuous_social_match_publication_link($1,$2,$3) s',
        [world, e, 'd'.repeat(64)],
      )
    ).rows[0].s;
  assert.equal(await source(event), null);
  await db.query(
    "insert into world_v2.command_submission values($1,'PLAN_1',$2,'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1','SOCIAL','COUNTRY_01','{\"dueDayIndex\":\"0\"}',300,'PLAN_1')",
    [world, fp],
  );
  assert.equal(await source(event), null);
  await db.query(
    "insert into world_v2.command_receipt values($1,'PLAN_1',$2,'COMMITTED',1,'[\"PLAN_EVENT\"]')",
    [world, fp],
  );
  assert.equal(await source(event), null);
  await db.query(
    "insert into world_v2.authoritative_event values($1,'PLAN_EVENT',1,'PLAN_1','SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1',300)",
    [world],
  );
  assert.equal((await source(event)).expectedCommandId, id);
  assert.equal(await source({ ...event, dueSimTime: '301' }), null);
  assert.equal(await source({ ...event, idempotencyKey: 'WRONG' }), null);
  assert.equal(
    await source({ ...event, priorityId: 'ORDER_PRIORITY_100' }),
    null,
  );
  assert.equal(await link(event), null);
  const payload = {
    planCommandId: 'PLAN_1',
    planFingerprint: fp,
    ruleVersion: 'SOCIAL_JOB_MATCH_RULE_V1',
    dueDayIndex: '0',
  };
  await db.query(
    "insert into world_v2.command_submission values($1,$2,$3,'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1',null,'COUNTRY_01',$4,300,$2)",
    [world, id, finalFp, JSON.stringify(payload)],
  );
  await db.query(
    "insert into world_v2.social_operating_match_publication values($1,'PLAN_1','SOCIAL_JOB_MATCH_RULE_V1','GRANT_WRONG',$2,$3)",
    [world, id, finalFp],
  );
  await assert.rejects(link(event), /SOCIAL_DUE_PUBLICATION_SCOPE_INVALID/);
  await db.exec(
    "update world_v2.social_operating_match_publication set grant_ref='GRANT_1'",
  );
  assert.deepEqual(await link(event), {
    dueKey: 'd'.repeat(64),
    commandId: id,
    commandFingerprint: finalFp,
  });
  await db.exec(
    "update world_v2.command_submission set sim_time=301 where command_type='CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1'",
  );
  await assert.rejects(link(event), /SOCIAL_DUE_COMMAND_SCOPE_INVALID/);
  await db.exec(
    "update world_v2.command_submission set sim_time=300 where command_type='CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1'",
  );
  await db.exec(
    "insert into world_v2.social_operating_source_revocation values('REG_1')",
  );
  assert.equal(await source(event), null);
  assert.equal(await link(event), null);
  console.log(
    'TEST_ONLY_' +
      (process.env.FIXTURE_PORT ? 'PG17' : 'PGLITE') +
      '_SOCIAL_COMMITTED_PLAN_EXACT_PUBLICATION_LINK_AND_REVOKE_PASS',
  );
} finally {
  await db.close();
}
