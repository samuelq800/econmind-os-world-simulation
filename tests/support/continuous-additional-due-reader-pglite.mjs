import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
try {
  await db.exec(`
create schema world_v2;create schema private;create role anon;create role authenticated;create role service_role;
create table private.fixture_head(v jsonb);create table private.fixture_owner(ok boolean);insert into private.fixture_owner values(true);
create function private.season1_continuous_owner(text,text,text,boolean) returns jsonb language sql as $$select case when $1='WORLD_FIXTURE' and $2='REG_FIXTURE' and $3='CONSUME' and (select ok from private.fixture_owner) then jsonb_build_object('mode','RUNNING','startReceiptId','START_1') end$$;
create function private.season1_runtime_clock_current(text) returns jsonb language sql as $$select v from private.fixture_head$$;
create function private.continuous_social_match_due_source(text,jsonb) returns jsonb language sql as $$select case when $2->>'idempotencyKey'='SOCIAL_1' then jsonb_build_object('planCommandId',$2->>'scheduledEventId') end$$;
create function private.continuous_industry_wage_due_source(text,jsonb) returns jsonb language sql as $$select case when $2->>'idempotencyKey'='WAGE_1' then jsonb_build_object('workEventId',$2->>'scheduledEventId') end$$;
`);
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/additional-due-publisher-reader.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const social = {
    scheduledEventId: 'SOCIAL_1',
    status: 'PENDING',
    eventType: 'SOCIAL_JOB_MATCH_DUE_V1',
    priorityId: 'ORDER_PRIORITY_000',
    dueSimTime: '1000',
    idempotencyKey: 'SOCIAL_1',
  };
  const wage = {
    scheduledEventId: 'WAGE_1',
    status: 'PENDING',
    eventType: 'INDUSTRY_OPERATING_WAGE_DUE_V1',
    priorityId: 'ORDER_PRIORITY_000',
    dueSimTime: '999',
    idempotencyKey: 'WAGE_1',
  };
  const fact = 'a'.repeat(64);
  const set = async (events) => {
    await db.exec('delete from private.fixture_head');
    await db.query('insert into private.fixture_head values($1)', [
      {
        startReceiptId: 'START_1',
        revision: '1',
        factSha256: fact,
        simTime: '1000',
        schedulerBytes: JSON.stringify({ scheduledEvents: events }),
      },
    ]);
  };
  const read = async (reg = 'REG_FIXTURE', rev = '1') =>
    (
      await db.query(
        "select world_v2.read_continuous_additional_due_source('WORLD_FIXTURE',$1,$2,$3) s",
        [reg, rev, fact],
      )
    ).rows[0].s;
  await set([social, wage]);
  assert.equal((await read()).kind, 'INDUSTRY_WAGE');
  await assert.rejects(
    read('OTHER_REG'),
    /ADDITIONAL_DUE_CURRENT_OWNER_REQUIRED/,
  );
  await assert.rejects(
    read('REG_FIXTURE', '0'),
    /ADDITIONAL_DUE_CURRENT_OWNER_REQUIRED/,
  );
  await set([social, { ...wage, status: 'COMPLETED' }]);
  assert.equal((await read()).kind, 'SOCIAL_MATCH');
  await set([{ ...social, idempotencyKey: 'WRONG' }]);
  await assert.rejects(read(), /SOCIAL_DUE_ORIGINAL_HOLD/);
  await set([{ ...wage, dueSimTime: '1001' }]);
  assert.equal(await read(), null);
  await set([{ ...wage, eventType: 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' }]);
  assert.equal(await read(), null);
  await db.exec('update private.fixture_owner set ok=false');
  await assert.rejects(read(), /ADDITIONAL_DUE_CURRENT_OWNER_REQUIRED/);
  console.log('TEST_ONLY_PGLITE_ADDITIONAL_DUE_OWNER_EARLIEST_HOLD_PASS');
} finally {
  await db.close();
}
