/** Disposable synthetic PostgreSQL 16 only. No external URL/env database is
 * accepted. The owned cluster listens only on a fresh private Unix socket.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import pg from 'pg';
import { planSeason1Allocations } from '../../scripts/season1-allocation-plan.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const bin = '/opt/homebrew/opt/postgresql@16/bin';
const temporary = mkdtempSync(resolve(tmpdir(), 'season1-country-pg16-'));
const data = resolve(temporary, 'data'),
  socket = resolve(temporary, 'socket');
mkdirSync(socket, { mode: 0o700 });
const config = {
  host: socket,
  port: 65431,
  database: 'postgres',
  user: userInfo().username,
  password: '',
};
const sqlFile = (name) => readFileSync(resolve(root, name), 'utf8');
let started = false,
  client;
const checks = [];
const season = '20000000-0000-4000-8000-000000000001';
const id = (prefix, n) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const teamId = (n) => id('3', n),
  userId = (n) => id('1', n);
async function query(sql, values = []) {
  return client.query(sql, values);
}
async function ownCountry(subject) {
  await query('begin');
  try {
    await query('set local role authenticated');
    await query("select set_config('request.jwt.claim.sub',$1,true)", [
      subject,
    ]);
    const r = await query(
      'select public.get_world_preseason_my_country() as context',
    );
    await query('rollback');
    return r.rows[0].context;
  } catch (e) {
    await query('rollback');
    throw e;
  }
}
async function runImport(plan, dryRun = false) {
  return (
    await query(
      'select public.import_season1_country_allocations($1::jsonb,$2) as result',
      [JSON.stringify(plan), dryRun],
    )
  ).rows[0].result;
}
async function setup() {
  await query(
    'truncate public.season1_country_allocations,public.world_preseason_country_preferences,public.world_preseason_team_members,public.world_preseason_teams,public.profiles,auth.users,public.world_preseason_seasons cascade',
  );
  await query(
    "insert into public.world_preseason_seasons values($1,'season-1','{\"maximumTeamSize\":6}')",
    [season],
  );
  for (const [n, size, locked] of [
    [1, 3, true],
    [2, 1, true],
    [3, 6, false],
    [4, 2, false],
    [5, 3, true],
  ]) {
    await query(
      "insert into public.world_preseason_teams(id,season_id,capacity,recruitment_locked,status,captain_user_id,name) values($1,$2,6,$3,'recruiting',$4,'Synthetic team')",
      [teamId(n), season, locked, userId(n * 100 + 1)],
    );
    for (let i = 1; i <= size; i++) {
      const user = userId(n * 100 + i);
      await query('insert into auth.users(id,is_anonymous) values($1,false)', [
        user,
      ]);
      await query("insert into public.profiles values($1,'active')", [user]);
      await query(
        'insert into public.world_preseason_team_members values($1,$2,$3,$4,$5)',
        [
          id('4', n * 100 + i),
          season,
          teamId(n),
          user,
          i === 1 ? 'captain' : 'member',
        ],
      );
    }
  }
  await query('insert into auth.users values($1,false);', [userId(999)]);
  await query("insert into public.profiles values($1,'active')", [userId(999)]);
  await query(
    "insert into public.world_preseason_country_preferences(team_id,season_id,country_code,selected_at,submitted_by) values($1,$2,'67','2026-11-28T00:00:00Z',$3),($4,$2,'03','2026-11-28T00:00:00Z',$5)",
    [teamId(1), season, userId(101), teamId(5), userId(501)],
  );
  const teams = [];
  for (const row of (
    await query(
      'select t.*,public.season1_country_team_hash(t.id) as team_hash,public.season1_country_membership_hash(t.id,t.season_id) as membership_hash,(select count(*)::int from public.world_preseason_team_members m where m.team_id=t.id) as member_count from public.world_preseason_teams t order by t.id',
    )
  ).rows) {
    const preference = [1, 5].map(teamId).includes(row.id)
      ? {
          code: row.id === teamId(1) ? '67' : '03',
          selectedAt: '2026-11-28T00:00:00Z',
          seasonMatches: true,
          submitterStillMember: true,
        }
      : null;
    teams.push({
      teamId: row.id,
      teamRef: 'SYNTHETIC_' + row.id.slice(-1),
      seasonId: season,
      status: row.status,
      capacity: 6,
      locked: row.recruitment_locked,
      memberCount: row.member_count,
      validMemberCount: row.member_count,
      captainRows: 1,
      captainMatches: true,
      memberUpdatesSinceApprovedSnapshot: 0,
      teamHash: row.team_hash,
      membershipHash: row.membership_hash,
      preference,
    });
  }
  const snapshot = {
    seasonCode: 'season-1',
    seasonId: season,
    snapshotAt: '2026-11-29T00:00:00Z',
    maximumTeamSize: 6,
    teams,
    activePreferences: [
      { teamId: teamId(1), countryCode: '67', seasonMatches: true },
      { teamId: teamId(5), countryCode: '03', seasonMatches: true },
    ],
    selectableCountryCodes: ['01', '02', '03', '04', '67'],
    countryAllocationTable: null,
    duplicateMembershipSubjects: 0,
    crossSeasonMemberships: 0,
  };
  return planSeason1Allocations({
    snapshot,
    baseline: {
      sourceSeasonId: season,
      selectionAudit: [
        {
          teamRef: teams[0].teamRef,
          memberCount: 3,
          teamStatus: 'recruiting',
          countryCode: '67',
          selectedAt: '2026-11-28T00:00:00Z',
        },
      ],
    },
    approval: {
      first: {
        messageId: 'SYNTHETIC_APPROVAL_A',
        sentAt: '2026-11-29T00:00:00Z',
      },
      second: {
        messageId: 'SYNTHETIC_APPROVAL_B',
        sentAt: '2026-11-29T00:01:00Z',
      },
    },
    seedHex: '42'.repeat(32),
  });
}
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log('PASS ' + name);
}
try {
  execFileSync(
    resolve(bin, 'initdb'),
    ['-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],
    { stdio: 'pipe' },
  );
  execFileSync(
    resolve(bin, 'pg_ctl'),
    [
      '-D',
      data,
      '-l',
      resolve(temporary, 'postgres.log'),
      '-o',
      `-k ${socket} -h '' -p 65431`,
      '-w',
      'start',
    ],
    { stdio: 'pipe' },
  );
  started = true;
  client = new pg.Client(config);
  await client.connect();
  const guard = (
    await query(
      "select current_setting('data_directory') as directory,inet_server_addr() as address",
    )
  ).rows[0];
  assert.equal(guard.directory, data);
  assert.equal(guard.address, null);
  await query(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key,is_anonymous boolean not null default false);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.profiles(user_id uuid primary key,account_status text);
 create table public.world_preseason_seasons(id uuid primary key,code text unique,config jsonb);
 create table public.world_preseason_teams(id uuid primary key,season_id uuid,capacity smallint,recruitment_locked boolean,status text,captain_user_id uuid,name text,updated_at timestamptz default now());
 create table public.world_preseason_team_members(id uuid primary key,season_id uuid,team_id uuid,user_id uuid,member_role text);
 create table public.world_preseason_country_preferences(team_id uuid primary key,season_id uuid,country_code text,selected_at timestamptz,submitted_by uuid,released_at timestamptz,release_reason text);
 create unique index country_preference_unique on public.world_preseason_country_preferences(season_id,country_code) where released_at is null;
 create function public.world_preseason_require_participant() returns void language plpgsql security definer set search_path='' as $$begin if not exists(select 1 from public.profiles where user_id=auth.uid() and account_status='active') then raise exception 'ACTIVE_ACCOUNT_REQUIRED';end if;end$$;
 grant usage on schema public,auth to authenticated,anon;`);
  await query(
    sqlFile('tests/fixtures/season1-country-rpc-before-registration.sql'),
  );
  await query(
    'revoke all on function public.get_world_preseason_country_preferences(),public.set_world_preseason_country_preference(uuid,text,text) from public,anon,authenticated;grant execute on function public.get_world_preseason_country_preferences(),public.set_world_preseason_country_preference(uuid,text,text) to authenticated',
  );
  await query(
    sqlFile('database/proposals/season1-country-navigation-registration.sql'),
  );
  await query(
    sqlFile('database/proposals/season1-country-preference-guards.sql'),
  );
  await check(
    'dry run writes nothing; two-batch import is idempotent',
    async () => {
      const plan = await setup();
      const dry = await runImport(plan, true);
      assert.equal(dry.ready, 3);
      assert.equal(dry.inserted, 0);
      assert.equal(
        (
          await query(
            'select count(*)::int as n from public.season1_country_allocations',
          )
        ).rows[0].n,
        0,
      );
      assert.equal((await runImport(plan)).inserted, 3);
      const replay = await runImport(plan);
      assert.equal(replay.inserted, 0);
      assert.ok(replay.rows.every((x) => x.result === 'ALREADY_CORRECT'));
    },
  );
  await check(
    'ordinary members read only their own formal country; no-team and inactive accounts fail closed',
    async () => {
      const plan = await setup();
      await runImport(plan);
      const a = await ownCountry(userId(102));
      assert.equal(a.countryCode, '67');
      assert.equal(a.worldAuthorityGranted, false);
      const b = await ownCountry(userId(302));
      assert.equal(
        b.countryCode,
        plan.second.find((x) => x.teamId === teamId(3)).countryCode,
      );
      assert.equal((await ownCountry(userId(999))).kind, 'UNBOUND');
      await query(
        "update public.profiles set account_status='suspended' where user_id=$1",
        [userId(102)],
      );
      await assert.rejects(
        () => ownCountry(userId(102)),
        /ACTIVE_ACCOUNT_REQUIRED/,
      );
    },
  );
  await check(
    'table writes, import helpers and other-team selectors are unavailable to ordinary/anonymous callers',
    async () => {
      const privileges = (
        await query(
          "select has_table_privilege('authenticated','public.season1_country_allocations','SELECT,INSERT,UPDATE,DELETE') as table_access,has_function_privilege('authenticated','public.import_season1_country_allocations(jsonb,boolean)','EXECUTE') as writer,has_function_privilege('anon','public.get_world_preseason_my_country()','EXECUTE') as anon_read,to_regprocedure('public.get_world_preseason_my_country(uuid)') as selector",
        )
      ).rows[0];
      assert.deepEqual(privileges, {
        table_access: false,
        writer: false,
        anon_read: false,
        selector: null,
      });
    },
  );
  await check(
    'new reservations and roster drift hold only affected planned rows',
    async () => {
      const plan = await setup(),
        picked = plan.second.find((x) => x.teamId === teamId(2));
      await query(
        'insert into public.world_preseason_country_preferences(team_id,season_id,country_code,selected_at,submitted_by) values($1,$2,$3,now(),$4)',
        [teamId(4), season, picked.countryCode, userId(401)],
      );
      const result = await runImport(plan);
      assert.equal(result.inserted, 2);
      assert.ok(
        result.rows.some((x) => x.result === 'NEW_COUNTRY_RESERVATION'),
      );
      const again = await setup();
      await query(
        "update public.world_preseason_team_members set member_role='member' where user_id=$1",
        [userId(201)],
      );
      assert.ok(
        (await runImport(again)).rows.some(
          (x) => x.result === 'PREFLIGHT_DRIFT',
        ),
      );
    },
  );
  await check(
    'confirmed countries remain reserved; captains cannot change formal allocations through preferences',
    async () => {
      const plan = await setup();
      await runImport(plan);
      const picked = plan.second.find((x) => x.teamId === teamId(3));
      await query('begin');
      try {
        await query('set local role authenticated');
        await query("select set_config('request.jwt.claim.sub',$1,true)", [
          userId(301),
        ]);
        const availability = (
          await query(
            'select public.get_world_preseason_country_preferences() as data',
          )
        ).rows[0].data;
        assert.equal(
          availability.countries.find((x) => x.code === picked.countryCode)
            .reserved,
          true,
        );
        assert.equal(availability.myTeam.eligible, false);
        await assert.rejects(
          () =>
            query(
              "select public.set_world_preseason_country_preference($1,'04',null)",
              [teamId(3)],
            ),
          /already formally confirmed/,
        );
      } finally {
        await query('rollback');
      }
    },
  );
  await check(
    'rollback removes only this batch and refuses changed target rows',
    async () => {
      const plan = await setup();
      await runImport(plan);
      await query(
        "update public.season1_country_allocations set confirmation_ref='CHANGED' where team_id=$1",
        [teamId(1)],
      );
      await assert.rejects(
        () =>
          query(
            'select public.rollback_season1_country_allocations($1,$2::jsonb)',
            [plan.batchId, JSON.stringify(plan)],
          ),
        /ROLLBACK_TARGET_CHANGED/,
      );
      await query(
        'update public.season1_country_allocations set confirmation_ref=$1 where team_id=$2',
        [plan.first[0].approvalRef, teamId(1)],
      );
      await query(
        "insert into public.season1_country_allocations(season_id,team_id,country_code,assignment_method,confirmation_ref,confirmed_at,batch_id,source_snapshot_hash,source_team_hash,source_membership_hash) values($1,$2,'03','OWNER_CONFIRMED_SELECTION','SYNTHETIC_OTHER_BATCH',now(),$3,$4,public.season1_country_team_hash($2),public.season1_country_membership_hash($2,$1))",
        [season, teamId(5), 'SEASON1_' + 'f'.repeat(24), '0'.repeat(64)],
      );
      assert.equal(
        (
          await query(
            'select public.rollback_season1_country_allocations($1,$2::jsonb) as n',
            [plan.batchId, JSON.stringify(plan)],
          )
        ).rows[0].n,
        3,
      );
      assert.equal((await ownCountry(userId(102))).kind, 'UNBOUND');
      assert.equal((await ownCountry(userId(502))).countryCode, '03');
    },
  );
  await check(
    'import preserves every source team, member and preference row',
    async () => {
      const plan = await setup();
      const fingerprint = async () =>
        JSON.stringify(
          (
            await query(
              'select (select jsonb_agg(to_jsonb(t) order by id) from public.world_preseason_teams t) as teams,(select jsonb_agg(to_jsonb(m) order by id) from public.world_preseason_team_members m) as members,(select jsonb_agg(to_jsonb(p) order by team_id) from public.world_preseason_country_preferences p) as preferences',
            )
          ).rows[0],
        );
      const before = await fingerprint();
      await runImport(plan);
      assert.equal(await fingerprint(), before);
    },
  );
  await check(
    'a concurrent preference save cannot race the formal import or claim its newly allocated country',
    async () => {
      const plan = await setup(),
        chosen = plan.second[0].countryCode;
      await query(
        'create function public.synthetic_slow_allocation() returns trigger language plpgsql as $$begin perform pg_sleep(0.2);return new;end$$;create trigger synthetic_slow_allocation before insert on public.season1_country_allocations for each row execute function public.synthetic_slow_allocation()',
      );
      const other = new pg.Client(config);
      await other.connect();
      try {
        const pid = (await query('select pg_backend_pid() as pid')).rows[0].pid;
        const importing = runImport(plan);
        let locked = false;
        for (let i = 0; i < 30 && !locked; i++) {
          locked = (
            await other.query(
              "select exists(select 1 from pg_locks where pid=$1 and relation='public.season1_country_allocations'::regclass and mode='ShareRowExclusiveLock' and granted) as locked",
              [pid],
            )
          ).rows[0].locked;
          if (!locked) await new Promise((done) => setTimeout(done, 10));
        }
        assert.equal(locked, true);
        await other.query('begin');
        await other.query('set local role authenticated');
        await other.query(
          "select set_config('request.jwt.claim.sub',$1,true)",
          [userId(501)],
        );
        await other.query("set local lock_timeout='100ms'");
        await assert.rejects(
          () =>
            other.query(
              "select public.set_world_preseason_country_preference($1,$2,'03')",
              [teamId(5), chosen],
            ),
          (error) => error.code === '55P03',
        );
        await other.query('rollback');
        assert.equal((await importing).inserted, 3);
        await other.query('begin');
        await other.query('set local role authenticated');
        await other.query(
          "select set_config('request.jwt.claim.sub',$1,true)",
          [userId(501)],
        );
        await assert.rejects(
          () =>
            other.query(
              "select public.set_world_preseason_country_preference($1,$2,'03')",
              [teamId(5), chosen],
            ),
          /formally allocated/,
        );
        await other.query('rollback');
      } finally {
        await other.end();
        await query(
          'drop trigger synthetic_slow_allocation on public.season1_country_allocations;drop function public.synthetic_slow_allocation()',
        );
      }
    },
  );
  await check(
    'source RPC definition drift aborts the guarded migration',
    async () => {
      await assert.rejects(
        () =>
          query(
            sqlFile('database/proposals/season1-country-preference-guards.sql'),
          ),
        /SOURCE_RPC_DEFINITION_DRIFT/,
      );
      await query('rollback');
    },
  );
  console.log(
    JSON.stringify({
      mode: 'SYNTHETIC_DISPOSABLE_POSTGRES_16',
      passed: checks.length,
      checks,
      productionConnections: 0,
      productionWrites: 0,
    }),
  );
} finally {
  if (client) await client.end();
  if (started)
    execFileSync(
      resolve(bin, 'pg_ctl'),
      ['-D', data, '-m', 'immediate', '-w', 'stop'],
      { stdio: 'pipe' },
    );
  rmSync(temporary, { recursive: true, force: true });
}
