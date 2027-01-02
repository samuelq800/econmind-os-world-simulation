import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const db = new PGlite();
const read = (p) => readFileSync(p, 'utf8'),
  world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const proposal = 'database/proposals/',
  review = 'docs/reviews/preopen-recovery-20261224/';
const owner = read(
    proposal + 'continuous-owner/registered-continuous-owner.sql',
  ),
  clock = read(proposal + 'season1-runtime-clock-start.sql'),
  cov = read(proposal + 'continuous-owner/registered-domain-coverage.sql'),
  route = read(
    review + 'continuous-successor-ticket-clock-registration-review.sql',
  ),
  source = read(review + 'continuous-enrollment-source-revision-review.sql');
const cut = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const strip = (s) =>
  s.replace(
    /DO \$review_only\$ BEGIN RAISE EXCEPTION '[A-Z_]+'; END \$review_only\$;/,
    '',
  );
const exec = (s) => db.exec(s);
const scalar = async (s, args = []) =>
  Object.values((await db.query(s, args)).rows[0])[0];
const h = (x) => x.repeat(64);
try {
  await exec(`create role anon; create role authenticated; create role service_role;
create role world_v2_revocation_fence_owner;
create schema private;create schema world_v2; grant usage,create on schema world_v2 to world_v2_revocation_fence_owner;
create table world_v2.postwar_source_revocation_fence(world_id text primary key,revision bigint not null);
insert into world_v2.postwar_source_revocation_fence values('${world}',5);
alter table world_v2.postwar_source_revocation_fence owner to world_v2_revocation_fence_owner;
alter table world_v2.postwar_source_revocation_fence enable row level security;
alter table world_v2.postwar_source_revocation_fence force row level security;
create policy fixture_fence on world_v2.postwar_source_revocation_fence to world_v2_revocation_fence_owner using (current_user='world_v2_revocation_fence_owner' and world_id=current_setting('econmind.revocation_fence_world',true)) with check(current_user='world_v2_revocation_fence_owner' and world_id=current_setting('econmind.revocation_fence_world',true));
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;`);
  await assert.rejects(exec(source), /REVIEW_ONLY_UNBOUND/);
  await exec('rollback');
  await exec(
    "set econmind.revocation_fence_world=''; set role world_v2_revocation_fence_owner",
  );
  await exec(strip(source));
  await exec('reset role');
  await exec('begin read only');
  assert.equal(
    await scalar(
      'select world_v2.inspect_continuous_enrollment_source_revision($1,null,false)',
      [world],
    ),
    5,
  );
  assert.equal(
    await scalar(
      "select current_setting('econmind.revocation_fence_world',true)",
    ),
    '',
  );
  await exec('rollback');
  await exec('begin');
  assert.equal(
    await scalar(
      'select world_v2.inspect_continuous_enrollment_source_revision($1,5,true)',
      [world],
    ),
    5,
  );
  await exec('rollback');
  await assert.rejects(
    db.query(
      'select world_v2.inspect_continuous_enrollment_source_revision($1,6,true)',
      [world],
    ),
    /SOURCE_REVISION_CHANGED/,
  );
  assert.equal(
    await scalar(
      "select has_function_privilege('authenticated','world_v2.inspect_continuous_enrollment_source_revision(text,bigint,boolean)','execute')",
    ),
    false,
  );
  await exec(
    cut(
      owner,
      'create table private.season1_continuous_ticket',
      'create table private.season1_continuous_control',
    ).replace(
      ' preopen_ref text',
      ' preopen_epoch bigint not null check(preopen_epoch>0),\n preopen_ref text',
    ),
  );
  await exec(
    cut(
      clock,
      'create table private.season1_runtime_clock_binding',
      'create table private.season1_runtime_clock_start',
    ).replace('check(fence=1)', 'check(fence>0)'),
  );
  await exec(
    cut(
      cov,
      'create table private.season1_continuous_domain_family',
      'alter table private.season1_continuous_domain_family',
    ),
  );
  await exec(`create table private.season1_continuous_host_release(world_id text);create table private.season1_continuous_control(world_id text);create table private.season1_runtime_clock_start(world_id text);
create function private.continuous_rr_revocation_catalog_sha256() returns text language sql security definer as $$select '${h('a')}'$$;
create function private.register_continuous_industry_and_families(text,text,text,oid,integer,timestamptz,jsonb,integer,text,text,text,jsonb,text,jsonb) returns void language plpgsql as $$begin raise exception 'fixture not invoked';end$$;
create function world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean) returns boolean language sql security definer as $$select $4$$;`);
  await assert.rejects(exec(route), /REVIEW_ONLY_UNBOUND/);
  await exec('rollback');
  await exec(strip(route));
  await exec('select private.assert_continuous_successor_trigger_set()');
  await exec(
    'begin;alter table private.season1_continuous_ticket disable trigger continuous_successor_enrollment_complete',
  );
  await assert.rejects(
    exec('select private.assert_continuous_successor_trigger_set()'),
    /EXACT_ATOMIC_TRIGGER_SET_REQUIRED/,
  );
  await exec('rollback');
  await exec('select private.assert_continuous_successor_trigger_set()');
  // Test actual deferred route/proof/rollback; external B/live session and complete
  // domain original predicates are fixtures only, NOT production evidence.
  await exec(`create or replace function private.assert_continuous_successor_enrollment_pins(t private.season1_continuous_ticket,b private.season1_runtime_clock_binding,p jsonb) returns void language plpgsql volatile security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$ begin
perform private.assert_continuous_successor_native_intent_binding(p,t.world_id,t.registration_ref); if t.world_id<>b.world_id or t.registration_ref<>b.registration_ref then raise exception 'fixture pin mismatch';end if;end $fn$;`);
  await exec("set timezone='UTC';set datestyle='ISO, YMD'");
  const t = await scalar(
    `select to_jsonb(jsonb_populate_record(null::private.season1_continuous_ticket,'{"world_id":"${world}","registration_ref":"REG","preopen_epoch":1,"preopen_ref":"B","preopen_binding_sha256":"${h('a')}","opening_batch_id":"BATCH","admission_ref":"A","preopen_capacity_sha256":"${h('b')}","seed_id":"SEED","seed_fingerprint":"sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a","model_version":"MODEL","worker_id":"WORKER","worker_role":"w","worker_oid":1001,"worker_pid":1001,"worker_backend_start":"2000-01-01T00:00:00+00:00","writer_oid":1002,"writer_pid":1002,"writer_backend_start":"2000-01-01T00:00:00+00:00","server_start":"2000-01-01T00:00:00+00:00","clock_source_ref":"C","clock_source_sha256":"${h('c')}","control_source_ref":"CTRL","control_source_sha256":"${h('d')}","sole_consumer_ref":"SOLE","due_adapter_sha256":"${h('e')}","host_candidate_sha256":"${h('f')}","valid_from":"2000-01-01T00:00:00+00:00","valid_until":"2099-01-01T00:00:00+00:00","ttl_ms":1000}'::jsonb))`,
  );
  const scheduler = {
    seasonStatus: 'PREOPEN',
    clock: { simTime: '0', clockVersion: 'SIMULATION_CLOCK_V1' },
    scheduledEvents: [],
    pauseIntervals: [],
  };
  const b = await scalar(
    'select to_jsonb(jsonb_populate_record(null::private.season1_runtime_clock_binding,$1::jsonb))',
    [
      JSON.stringify({
        world_id: world,
        seed_fingerprint: t.seed_fingerprint,
        registration_ref: 'REG',
        registration_sha256: h('a'),
        admission_ref: 'A',
        worker_id: 'WORKER',
        fence: 1,
        candidate_sha256: h('f'),
        opening_batch_id: 'BATCH',
        independent_readback_sha256: h('a'),
        capacity_sha256: h('b'),
        preopen_scheduler: JSON.stringify(scheduler),
        running_scheduler: JSON.stringify({
          ...scheduler,
          seasonStatus: 'RUNNING',
        }),
      }),
    ],
  );
  const families = [
    'DAILY_SETTLEMENT',
    'INDUSTRY_WORK',
    'INDUSTRY_WAGE',
    'SOCIAL_MATCH',
    'BENEFICIAL_RENT',
    'TRADE_DELIVERY',
  ];
  // Synthetic envelope only: do not treat this as native approval or source
  // custody. The genuine SQL inner-binding helper remains unmocked.
  const H = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const canonical = (x) =>
    JSON.stringify(
      JSON.parse(JSON.stringify(x), (_, v) =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      ),
    );
  const rawPins = {
    ...Object.fromEntries(
      [
        'target',
        'ticket',
        'clock',
        'catalog',
        'catalogHelper',
        'sourceFenceHelper',
        'predecessor',
        'liveSessions',
        'stage',
        'familyGate',
        'industryWrapper',
        'lateWriteGuard',
        'sourceChangeGuard',
      ].map((k) => [k, h('a')]),
    ),
    familyVerifiers: Object.fromEntries(families.map((f) => [f, h('a')])),
    industryScope: h('b'),
    industryCount: '1',
    sourceRevision: '5',
  };
  const intent = {
    osCommit: 'a'.repeat(40),
    worldCommit: 'b'.repeat(40),
    protection: h('a'),
    expiresAt: '2099-01-01T00:00:00.000Z',
    worldId: world,
    registrationRef: 'REG',
    b: {},
    pins: rawPins,
    familyEvidence: {},
    wagePins: {},
    scopeApprovalSha256: h('a'),
    sourceInventorySha256: h('a'),
    protectedJobReviewSha256: h('a'),
    executionBudgetMs: '1000',
    sourceReviews: {},
  };
  const inner = canonical(intent);
  const pins = {
    ...rawPins,
    nativeIntentSha256: H(inner),
    nativeIntentCanonical: inner,
  };
  const checkBinding = (p) =>
    db.query(
      'select private.assert_continuous_successor_native_intent_binding($1::jsonb,$2,$3)',
      [JSON.stringify(p), world, 'REG'],
    );
  await checkBinding(pins);
  await assert.rejects(
    checkBinding({ ...rawPins, nativeManifest: H(inner) }),
    /INNER_INTENT_REQUIRED/,
  );
  await assert.rejects(
    checkBinding({ ...pins, nativeManifest: H(inner) }),
    /INNER_INTENT_REQUIRED/,
  );
  await assert.rejects(
    checkBinding({ ...pins, nativeIntentSha256: h('c') }),
    /INNER_INTENT_DIGEST_REQUIRED/,
  );
  await assert.rejects(
    checkBinding({ ...pins, nativeIntentCanonical: inner + ' ' }),
    /INNER_INTENT_DIGEST_REQUIRED/,
  );
  await assert.rejects(
    checkBinding({ ...pins, industryScope: h('d') }),
    /INNER_INTENT_PIN_BINDING_REQUIRED/,
  );
  const changedRef = canonical({ ...intent, registrationRef: 'OTHER' });
  await assert.rejects(
    checkBinding({
      ...pins,
      nativeIntentCanonical: changedRef,
      nativeIntentSha256: H(changedRef),
    }),
    /INNER_INTENT_PIN_BINDING_REQUIRED/,
  );
  await assert.rejects(
    checkBinding({
      ...pins,
      nativeIntentCanonical: '{',
      nativeIntentSha256: H('{'),
    }),
    /INNER_INTENT_JSON_REQUIRED/,
  );
  assert.equal(
    await scalar(
      "select has_function_privilege('authenticated','private.assert_continuous_successor_native_intent_binding(jsonb,text,text)','execute')",
    ),
    false,
  );
  assert.equal(
    await scalar(
      'select to_jsonb(jsonb_populate_record(null::private.season1_continuous_ticket,$1::jsonb))=$1::jsonb',
      [JSON.stringify(t)],
    ),
    true,
  );
  assert.equal(
    await scalar(
      'select to_jsonb(jsonb_populate_record(null::private.season1_runtime_clock_binding,$1::jsonb))=$1::jsonb',
      [JSON.stringify(b)],
    ),
    true,
  );
  // Fixture-only exact SQL byte/outer check. Native approval in the actual OS
  // release binds the OUTER digest, never passes that digest into the SQL.
  const literal = (x) =>
    "'" + JSON.stringify(x).replaceAll("'", "''") + "'::jsonb";
  const boundSql =
    'select private.prepare_continuous_successor_ticket_clock(' +
    [t, b, pins].map(literal).join(',') +
    ')';
  const outer = {
    schemaVersion: 'season1-native-continuous-successor-review-v1',
    purpose: 'REGISTER_WORLD_SEASON1_NATIVE_CONTINUOUS_SUCCESSOR_NO_START',
    intent,
    intentSha256: H(inner),
    boundSqlSha256: H(boundSql),
  };
  const outerDigest = H(canonical(outer));
  const checkOuter = (o, d, sql) => {
    assert.equal(H(canonical(o)), d);
    assert.equal(H(canonical(o.intent)), o.intentSha256);
    assert.equal(H(sql), o.boundSqlSha256);
  };
  checkOuter(outer, outerDigest, boundSql);
  assert.notEqual(outerDigest, pins.nativeIntentSha256);
  assert.equal(boundSql.includes(outerDigest), false);
  assert.throws(() => checkOuter(outer, outerDigest, boundSql + ' '));
  await assert.rejects(
    checkBinding({
      ...pins,
      nativeIntentCanonical: canonical(outer),
      nativeIntentSha256: outerDigest,
    }),
    /INNER_INTENT_PIN_BINDING_REQUIRED/,
  );
  const prep = () => {
    checkOuter(outer, outerDigest, boundSql);
    return exec(boundSql);
  };
  await exec('begin');
  await db.query(
    'insert into private.season1_continuous_ticket select (jsonb_populate_record(null::private.season1_continuous_ticket,$1::jsonb)).*',
    [JSON.stringify(t)],
  );
  await assert.rejects(exec('commit'), /query returned no rows/);
  await exec('rollback');
  assert.equal(
    await scalar('select count(*) from private.season1_continuous_ticket'),
    0,
  );
  await exec('begin');
  await prep();
  await assert.rejects(exec('commit'), /ALL_SIX_ATOMIC_CUSTODY_REQUIRED/);
  await exec('rollback');
  assert.equal(
    await scalar('select count(*) from private.season1_continuous_ticket'),
    0,
  );
  assert.equal(
    await scalar('select count(*) from private.season1_runtime_clock_binding'),
    0,
  );
  assert.equal(
    await scalar(
      'select count(*) from private.season1_continuous_successor_enrollment',
    ),
    0,
  );
  const populate = async () => {
    for (const f of families)
      await db.query(
        "insert into private.season1_continuous_domain_family values($1,'REG',$2,$3,$4)",
        [world, f, h('e'), h('a')],
      );
    await db.query(
      "insert into private.season1_continuous_industry_work_custody values($1,'REG',1234,1234,now(),now(),$2,1,$3)",
      [world, h('b'), h('a')],
    );
  };
  const deniedWrites = [
    [
      "insert into private.season1_continuous_host_release values('" +
        world +
        "')",
      /SAME_TRANSACTION_PUBLICATION_DENIED/,
    ],
    [
      "insert into private.season1_continuous_control values('" + world + "')",
      /SAME_TRANSACTION_PUBLICATION_DENIED/,
    ],
    [
      "insert into private.season1_runtime_clock_start values('" + world + "')",
      /SAME_TRANSACTION_PUBLICATION_DENIED/,
    ],
    [
      "insert into private.season1_continuous_domain_family values('" +
        world +
        "','REG','DAILY_SETTLEMENT','" +
        h('e') +
        "','" +
        h('a') +
        "')",
      /SAME_TRANSACTION_SEALED_CUSTODY_DENIED/,
    ],
    [
      "insert into private.season1_continuous_industry_work_custody values('" +
        world +
        "','REG',1234,1234,now(),now(),'" +
        h('b') +
        "',1,'" +
        h('a') +
        "')",
      /SAME_TRANSACTION_SEALED_CUSTODY_DENIED/,
    ],
    [
      "insert into private.season1_continuous_industry_work_scope values('" +
        world +
        "','C','F','SRC','" +
        h('b') +
        "')",
      /SAME_TRANSACTION_SEALED_CUSTODY_DENIED/,
    ],
    [
      "set local role world_v2_revocation_fence_owner;select set_config('econmind.revocation_fence_world','" +
        world +
        "',true);update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id='" +
        world +
        "'",
      /SAME_TRANSACTION_SOURCE_CHANGE_DENIED/,
    ],
    [
      'set local role world_v2_revocation_fence_owner;truncate world_v2.postwar_source_revocation_fence',
      /SAME_TRANSACTION_SOURCE_CHANGE_DENIED/,
    ],
  ];
  assert.equal(
    await scalar(
      "select has_function_privilege('world_v2_revocation_fence_owner','world_v2.block_continuous_successor_enrollment_source_change()','execute')",
    ),
    false,
  );
  for (const [sql, expected] of deniedWrites) {
    await exec('begin');
    await prep();
    await populate();
    await exec(
      'set constraints private.continuous_successor_enrollment_complete immediate',
    );
    assert.equal(
      await scalar(
        'select count(*) from private.season1_continuous_successor_enrollment_seal',
      ),
      1,
    );
    await assert.rejects(exec(sql), expected);
    await exec('commit');
    assert.equal(
      await scalar('select count(*) from private.season1_continuous_ticket'),
      0,
    );
    assert.equal(
      await scalar(
        'select count(*) from private.season1_runtime_clock_binding',
      ),
      0,
    );
    assert.equal(
      await scalar(
        'select count(*) from private.season1_continuous_successor_enrollment_seal',
      ),
      0,
    );
  }
  await exec('begin');
  await prep();
  await populate();
  await exec('commit');
  assert.equal(
    await scalar('select count(*) from private.season1_continuous_ticket'),
    1,
  );
  assert.equal(
    await scalar('select count(*) from private.season1_runtime_clock_binding'),
    1,
  );
  assert.equal(
    await scalar(
      'select count(*) from private.season1_continuous_domain_family',
    ),
    6,
  );
  assert.equal(
    await scalar('select count(*) from private.season1_runtime_clock_start'),
    0,
  );
  assert.equal(
    await scalar(
      'select count(*) from private.season1_continuous_successor_enrollment_seal',
    ),
    1,
  );
  // Ordinary later source-revision update remains allowed. Roll back all
  // fixture changes, not the tested enrollment.
  await exec(
    "begin;set local role world_v2_revocation_fence_owner;select set_config('econmind.revocation_fence_world','" +
      world +
      "',true);update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id='" +
      world +
      "';reset role",
  );
  await exec('rollback');
  await exec('begin read only');
  assert.equal(
    await scalar(
      'select world_v2.inspect_continuous_enrollment_source_revision($1,5,false)',
      [world],
    ),
    5,
  );
  await exec('rollback');
  await assert.rejects(prep(), /UNRELEASED_FIRST_TICKET_REQUIRED/);
  console.log('CONTINUOUS_SUCCESSOR_TICKET_CLOCK_SYNTHETIC_BOUNDARY_PASS');
} finally {
  await db.close();
}
