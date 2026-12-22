// Isolated negative proof: no live non-elevated publisher / registration can
// never qualify even with syntactically valid candidate pins.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
try {
  await db.exec(`
create schema world_v2;create schema private;
create role anon;create role authenticated;create role service_role;
create table private.season1_continuous_ticket(world_id text primary key,registration_ref text,due_adapter_sha256 text,server_start timestamptz,worker_pid int,writer_pid int,worker_oid oid,writer_oid oid,seed_fingerprint text,admission_ref text);
create function private.continuous_live_sessions(private.season1_continuous_ticket) returns boolean language sql as $$select true$$;
create function world_v2.assert_continuous_industry_work_registration(text,text,text,boolean) returns boolean language sql as $$select true$$;
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
`);
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/additional-domain-coverage.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const checks = async () => {
    for (const family of ['social_match', 'industry_wage']) {
      let x = (
        await db.query(
          'select world_v2.assert_continuous_' +
            family +
            '_registration($1,$2,$3,true) ok',
          ['WORLD_FIXTURE', 'REG_FIXTURE', 'a'.repeat(64)],
        )
      ).rows[0];
      assert.equal(x.ok, false);
    }
  };
  await checks();
  await db.query(
    "insert into private.season1_continuous_ticket values('WORLD_FIXTURE','REG_FIXTURE',$1,now(),101,102,201,202,'SEED','ADMISSION')",
    ['a'.repeat(64)],
  );
  await checks();
  await db.query(
    "insert into private.season1_continuous_additional_custody select world_id,registration_ref,'SOCIAL_MATCH',203,103,now(),server_start,$1 from private.season1_continuous_ticket",
    ['b'.repeat(64)],
  );
  await checks();
  await assert.rejects(
    db.exec('delete from private.season1_continuous_additional_custody'),
    /immutable/,
  );
  console.log(
    'TEST_ONLY_PGLITE_MISSING_REAL_ADDITIONAL_DOMAIN_AUTHORITY_HOLD_PASS',
  );
} finally {
  await db.close();
}
