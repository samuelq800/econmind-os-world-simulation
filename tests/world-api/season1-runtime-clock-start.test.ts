import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  createSimulationScheduler,
  serializeSimulationSchedulerState,
  startSimulationSeason,
} from '@econmind/core';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const fp =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
describe('PGlite persistent start transaction (synthetic only)', () => {
  it('holds without binding, denies caller/stale CAS, commits one immutable Core state and returns same receipt on retry', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
create schema world_v2;create schema private;create schema auth;
create role authenticated;create role anon;create role service_role;
create table public.profiles(user_id uuid);create table private.superme_platform_admins(user_id uuid);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create function public.require_season1_world_launch_admin() returns void language plpgsql security definer as $$begin if auth.uid() is null or auth.uid() not in('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'not operator' using errcode='42501';end if;end$$;
revoke all on function public.require_season1_world_launch_admin() from public;
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table world_v2.world_head(world_id text primary key,world_version int,event_sequence int);
create table world_v2.command_submission(world_id text);create table world_v2.authoritative_event(world_id text);create table world_v2.runtime_read_seat(world_id text);
create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_reference text,rows_jsonl text);
create table world_v2.runtime_opening_admission(world_id text,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table world_v2.runtime_admission_publication_revocation(authorization_id text);
create table world_v2.world_command_execution_registration(world_id text,registration_ref text,registration_sha256 text,worker_id text,admission_ref text,seed_fingerprint text,registration_text text,consumer_role name,valid_from timestamptz,valid_until timestamptz);
create table world_v2.world_command_execution_revocation(registration_ref text);
create table world_v2.world_writer_lease(world_id text,holder_id text,fencing_token bigint,acquired_at_real timestamptz,renewed_at_real timestamptz,lease_expires_at_real timestamptz);
create table world_v2.finance_budget_capacity_original(world_id text,country_id text,seed_fingerprint text,admission_ref text,source_text text,source_sha256 text,capacity_ref text);
create table world_v2.finance_budget_capacity_revocation(capacity_ref text);
create table public.season1_world_launch_check(season_code text,world_id text,candidate_sha256 text,evidence_sha256 text,database_connected boolean,opening_verified boolean,runtime_authorized boolean,checked_at timestamptz);
`);
      // Replace only official imported-file byte count/hash with tiny synthetic source.
      const source = 'abc';
      const sql = (
        await readFile(
          new URL(
            '../../database/proposals/season1-runtime-clock-start.sql',
            import.meta.url,
          ),
          'utf8',
        )
      )
        .replace('2255861', '3')
        .replace(
          '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
          sha(source),
        );
      await db.exec(sql);
      await db.exec(
        "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
      );
      const status = async () =>
        (
          await db.query<{ s: Record<string, unknown> }>(
            'select public.get_world_season1_runtime_status() s',
          )
        ).rows[0]!.s;
      expect(await status()).toEqual({
        status: 'hold',
        readinessVersion: null,
      });
      await db.exec(
        "select set_config('fixture.uid','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false)",
      );
      await expect(status()).rejects.toThrow('not operator');
      await db.exec('reset role');
      const reg = '{"simTime":"0"}';
      const permit = 'a'.repeat(64);
      const admission = 'ADMISSION_' + permit.toUpperCase();
      const preopen = createSimulationScheduler();
      const pre = serializeSimulationSchedulerState(preopen),
        run = serializeSimulationSchedulerState(startSimulationSeason(preopen));
      const cap = Array.from(
        { length: 70 },
        (_, i) => ['COUNTRY_' + String(i).padStart(2, '0'), 'cap' + i] as const,
      );
      const capHash = sha(cap.map(([c, s]) => c + ':' + sha(s)).join('\n'));
      const candidate = 'b'.repeat(64);
      await db.query('insert into world_v2.world_head values($1,0,0)', [world]);
      await db.query(
        'insert into world_v2.opening_seed_simulation_source values($1,$2,$3,$4)',
        [world, fp, 'DUAL_BATCH', source],
      );
      await db.query(
        "insert into world_v2.runtime_opening_admission values($1,$2,'seed',$3,'model','replay',now())",
        [world, admission, fp],
      );
      await db.query(
        "insert into world_v2.runtime_admission_publication_permit values('permit',$1,$2,'seed',$3,'model','replay',now()-interval '1 hour', now()+interval '1 hour')",
        [permit, world, fp],
      );
      await db.query(
        "insert into world_v2.world_writer_lease values($1,'WORKER',1,now()-interval '1 hour',now()-interval '1 minute',now()+interval '1 hour')",
        [world],
      );
      for (const [c, s] of cap)
        await db.query(
          'insert into world_v2.finance_budget_capacity_original values($1,$2,$3,$4,$5,$6,$7)',
          [world, c, fp, admission, s, sha(s), c],
        );
      await db.query(
        "insert into public.season1_world_launch_check values('season-1',$1,$2,$3,true,true,true,now())",
        [world, candidate, 'd'.repeat(64)],
      );
      await db.query(
        "insert into private.season1_runtime_clock_binding values($1,$2,'registration',$3,$4,'WORKER',1,$5,'DUAL_BATCH',$6,$7,$8,$9)",
        [
          world,
          fp,
          sha(reg),
          admission,
          candidate,
          'c'.repeat(64),
          capHash,
          pre,
          run,
        ],
      );
      await db.exec(
        "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
      );
      expect(await status()).toEqual({
        status: 'hold',
        readinessVersion: null,
      });
      await db.exec('reset role');
      await db.exec(`
create function world_v2.commit_continuous_season1_start(text,text,text) returns void language plpgsql as $$begin if not exists(select 1 from private.season1_runtime_clock_start where world_id=$1 and receipt_id=$3) then raise exception 'fixture start absent';end if;end$$;
create function world_v2.season1_continuous_execution_authority(text,text,text,boolean)
returns jsonb language sql as $$
  select jsonb_build_object('worldId',$1,'registrationRef',$2,'registrationSha256',
    encode(sha256(convert_to('{"simTime":"0"}','UTF8')),'hex'),'holderId','WORKER',
    'fencingToken','1','controlRevision','1','validFrom',now()-interval '1 hour',
    'validUntil',now()+interval '1 hour','consumerBound',true,'clockWriterBound',true,
    'restartSafe',true,'mode','PREOPEN','intake','CLOSED','startReceiptId',null)
$$;
`);
      await db.exec(
        "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
      );
      const current = await status();
      expect(current.status).toBe('ready');
      const version = current.readinessVersion;
      const start = async (v: unknown, k: string) =>
        (
          await db.query<{ s: Record<string, unknown> }>(
            'select public.start_world_season1_runtime($1,$2) s',
            [v, k],
          )
        ).rows[0]!.s;
      await expect(start('e'.repeat(64), 'request-before-01')).rejects.toThrow(
        'Current readiness changed',
      );
      const started = await start(version, 'request-exact-001');
      expect(started.status).toBe('started');
      expect(await status()).toEqual(started);
      expect(await start(version, 'request-exact-001')).toEqual(started);
      await expect(start(version, 'another-request-002')).rejects.toThrow(
        'Season already started',
      );
      await db.exec('reset role');
      const state = (
        await db.query<{ scheduler_bytes: string; n: number }>(
          'select scheduler_bytes,count(*) over()::int n from private.season1_runtime_clock_start',
        )
      ).rows[0]!;
      expect(state).toEqual({ scheduler_bytes: run, n: 1 });
      await expect(
        db.exec('delete from private.season1_runtime_clock_start'),
      ).rejects.toThrow('immutable');
    } finally {
      await db.close();
    }
  }, 30000);
});
