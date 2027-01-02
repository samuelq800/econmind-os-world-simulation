// TEST_ONLY. In-memory PostgreSQL with a synthetic authority seam. No host,
// connection string, registration operation, login grant or manual runner.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

function read(path, pin) {
  const bytes = readFileSync(new URL('../../' + path, import.meta.url));
  if (pin) assert.equal(createHash('sha256').update(bytes).digest('hex'), pin);
  return bytes.toString('utf8');
}
const body = read('database/proposals/preopen-renewal/extend-held.plpgsql');
const fence = read(
  'database/migrations/artifacts/0005_world_v2_writer_lease_fencing.sql',
  '1559a0a44c82f55005a0209b9b2a64095625c384e39ed0999e1a44e573ba3cb3',
);
const lineage = read(
  'database/migrations/artifacts/0006_world_v2_writer_lease_lineage_guard.sql',
  '8ee4a6b01d2916665fc9793a24bbdb9675afc216a6aaa64ae84e67cb44fa66f8',
);
const call = `select pg_temp.extend_held('WORLD_TEST_ONLY','TEST_HOLDER','TEST_REF',
  7::bigint,2::bigint,acquired_at_real,renewed_at_real,lease_expires_at_real)
  from world_v2.preopen_lease_fact where ordinal=1`;

test('SYNTHETIC PREOPEN extension body only', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create schema world_v2;
    create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
    insert into world_v2.world_head values('WORLD_TEST_ONLY',0,0);
    ${fence}
    ${lineage}
    create table world_v2.preopen_lease_fact(
      world_id text,ordinal bigint,registration_ref text,revision bigint,binding bytea,
      holder_id text,fencing_token bigint,acquired_at_real timestamptz,
      renewed_at_real timestamptz,lease_expires_at_real timestamptz,primary key(world_id,ordinal));
    with stamp as (select date_trunc('milliseconds',clock_timestamp()) - interval '10 seconds' as ts)
    insert into world_v2.world_writer_lease
      select 'WORLD_TEST_ONLY','TEST_HOLDER',1,ts,ts,ts + interval '5 minutes' from stamp;
    insert into world_v2.preopen_lease_fact
      select world_id,1,'TEST_REF',7,sha256('TEST_ONLY'::bytea),holder_id,fencing_token,
        acquired_at_real,renewed_at_real,lease_expires_at_real from world_v2.world_writer_lease;
    create function pg_temp.extend_held(p_world text,p_holder text,p_registration text,
      p_revision bigint,p_next bigint,p_acquired timestamptz,p_renewed timestamptz,p_expiry timestamptz)
      returns void language plpgsql set search_path=pg_catalog,pg_temp as $body$${body}$body$;
  `);
  async function state() {
    return (
      await db.query(`select to_jsonb(l) as lease,to_jsonb(h) as head,
      (select jsonb_agg(f order by f.ordinal) from world_v2.preopen_lease_fact f) as facts
      from world_v2.world_writer_lease l join world_v2.world_head h using(world_id)`)
    ).rows[0];
  }
  async function refusal(name, setup, code, invocation = call) {
    await t.test(name, async () => {
      const before = await state();
      await db.exec('begin isolation level read committed;' + setup);
      try {
        await assert.rejects(db.query(invocation), { code });
      } finally {
        await db.exec('rollback');
      }
      assert.deepEqual(await state(), before);
    });
  }
  await refusal('owner function absent', '', '42883');
  // The synthetic function supplies the shape of a locked result only. PGlite
  // cannot prove direct authentication, independent witnesses or contention.
  await db.exec(`
    create temporary table controls as select
      'WORLD_TEST_ONLY'::text as world_id,'TEST_HOLDER'::text as holder_id,
      'TEST_REF'::text as registration_ref,7::bigint as revision,
      session_user::name as login_name,(select oid from pg_roles where rolname=session_user) as login_oid,
      pg_backend_pid() as session_pid,pg_postmaster_start_time() as server_start,
      (select backend_start from pg_stat_activity where pid=pg_backend_pid()) as backend_start,
      'CONTINUOUS'::text as execution,'PREOPEN'::text as mode,true as hold,
      'CLOSED'::text as intake,'CLEAR'::text as recovery,false as revoked,
      true as no_prior_lineage,encode(sha256('SYNTHETIC'::bytea),'hex') as witness_digest,
      490 as verified_rows,490 as distinct_keys,0 as different_rows,
      sha256('TEST_ONLY'::bytea) as binding,300000 as ttl_ms,
      clock_timestamp() - interval '1 hour' as valid_from,clock_timestamp()+interval '1 hour' as valid_until;
    create function world_v2.lock_preopen_renewal_authority(text)
      returns setof pg_temp.controls language sql as $test$
        select * from pg_temp.controls where world_id=$1 for update
      $test$;
  `);
  for (const [name, patch] of [
    ['revoked', 'revoked=true'],
    ['different instance', 'session_pid=session_pid+1'],
    ['control changed', 'revision=8'],
    ['unverified count', 'distinct_keys=489'],
    ['no recovery clearance', 'recovery=null'],
    ['intake opened', "intake='ELIGIBLE'"],
    ['no HOLD', 'hold=false'],
    ['no independent receipt', 'witness_digest=null'],
    ['unknown original lineage', 'no_prior_lineage=null'],
    ['different authenticated role', 'login_oid=0::oid'],
  ])
    await refusal(name, 'update pg_temp.controls set ' + patch, '42501');
  await refusal(
    'no first acquisition',
    '',
    '22023',
    call.replace('2::bigint', '1::bigint'),
  );
  await refusal(
    'non-sequential request',
    '',
    '55000',
    call.replace('2::bigint', '3::bigint'),
  );
  await refusal(
    'different holder',
    '',
    '42501',
    call.replace('TEST_HOLDER', 'OTHER'),
  );
  await refusal(
    'binding changed',
    "update pg_temp.controls set binding=sha256('OTHER'::bytea)",
    '55000',
  );
  await refusal(
    'not enough authority horizon',
    "update pg_temp.controls set valid_until=clock_timestamp()+interval '1 second'",
    '55000',
  );
  await refusal(
    'head advanced',
    'update world_v2.world_head set event_sequence=1',
    '55000',
  );
  await refusal(
    'failed fact append aborts the lease change',
    'alter table world_v2.preopen_lease_fact add constraint test_failure check (ordinal<2)',
    '23514',
  );

  await t.test(
    'same holder, incremented ordinal and matching lease, zero head',
    async () => {
      const before = await state();
      await db.query(call);
      const after = await state();
      assert.deepEqual(after.head, before.head);
      assert.equal(after.facts.length, 2);
      assert.deepEqual(after.facts[0], before.facts[0]);
      assert.equal(after.facts[1].ordinal, 2);
      for (const key of Object.keys(after.lease)) {
        assert.equal(after.facts[1][key], after.lease[key]);
        if (key === 'renewed_at_real' || key === 'lease_expires_at_real')
          assert(Date.parse(after.lease[key]) > Date.parse(before.lease[key]));
        else assert.equal(after.lease[key], before.lease[key]);
      }
    },
  );
  await refusal('repeated predecessor cannot renew again', '', '55000');
});
