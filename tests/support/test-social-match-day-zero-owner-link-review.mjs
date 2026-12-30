import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
const H = (x) => createHash('sha256').update(x).digest('hex'),
  native = process.env.ECONMIND_SOCIAL_OWNER_LINK_PG17 === '1';
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55498');
  const c = new Client({
    host: '127.0.0.1',
    port: 55498,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-social-owner-link-fixture',
    statement_timeout: 15000,
  });
  await c.connect();
  const p = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_social_owner_link_fixture');
  assert.equal(p.session_user, 'supabase_admin');
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55498);
  assert.equal(p.db, 'postgres');
  assert.equal(p.recovery, false);
  assert.match(p.version, /^17[0-9]{4}$/);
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
const sql = readFileSync(
  process.argv[2] ??
    new URL(
      '../../database/proposals/continuous-owner/social-match-day-zero-owner-link-review.sql',
      import.meta.url,
    ),
  'utf8',
);
const canon = readFileSync(
  process.argv[3] ??
    new URL(
      '../../database/proposals/canonical-json-scalar-fast-path.sql',
      import.meta.url,
    ),
  'utf8',
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_OWNER_LINK_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const own = 'world_v2_social_source_owner',
  pub = 'world_v2_social_source_publisher',
  rd = 'world_v2_social_source_reader';
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  country = 'COUNTRY_01',
  plan = 'PLAN_A',
  actor = 'ACTOR_SOCIAL',
  auth = '11111111-1111-4111-8111-111111111111',
  seed = 'SEED_FIXTURE',
  fprint = 'sha256:' + 'b'.repeat(64),
  admission = 'ADMISSION_FIXTURE',
  grant = 'GRANT_FIXTURE',
  reg = 'REG_FIXTURE';
let fp;
const rows = async (s, v) => (await db.query(s, v)).rows;
const scope = async () =>
  (
    await rows(
      "select current_setting('econmind.social_custody_world',true) s,current_setting('econmind.revocation_fence_world',true) f",
    )
  )[0];
const call = async (p = plan, x = fp) =>
  (
    await rows('select world_v2.fixture_outer_link($1,$2,$3,$4) s', [
      world,
      country,
      p,
      x,
    ])
  )[0].s;
try {
  if (!native)
    await db.exec(
      'CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;',
    );
  await db.exec(`
CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE ROLE ${own} NOLOGIN;CREATE ROLE ${pub} NOLOGIN;CREATE ROLE ${rd} NOLOGIN;CREATE ROLE fixture_worker LOGIN;
GRANT ${own} TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
GRANT ${rd} TO fixture_worker WITH ADMIN FALSE,INHERIT TRUE,SET TRUE;
CREATE SCHEMA world_v2 AUTHORIZATION postgres;CREATE SCHEMA private AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA world_v2 TO ${own},${pub},${rd};
CREATE TABLE world_v2.social_operating_source_registration(world_id text,country_id text,registration_ref text,seed_fingerprint text,admission_ref text);
CREATE TABLE world_v2.social_operating_source_revocation(registration_ref text);
CREATE TABLE world_v2.social_operating_match_publisher(world_id text,country_id text,grant_ref text,registration_ref text,admission_ref text,issuer_role name,actor_id text,auth_subject uuid,rule_version text,valid_from_day bigint,valid_until_day bigint,revision bigint);
CREATE TABLE world_v2.social_operating_match_publisher_revocation(grant_ref text);
CREATE TABLE world_v2.social_operating_match_publication(world_id text,plan_command_id text,rule_version text,grant_ref text,command_id text,command_fingerprint text);
${['social_operating_source_registration', 'social_operating_source_revocation', 'social_operating_match_publisher', 'social_operating_match_publisher_revocation', 'social_operating_match_publication'].map((t) => 'ALTER TABLE world_v2.' + t + ' OWNER TO ' + own + '; REVOKE ALL ON world_v2.' + t + ' FROM PUBLIC;').join('\n')}
ALTER TABLE world_v2.social_operating_source_registration ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.social_operating_source_registration FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped ON world_v2.social_operating_source_registration TO ${own} USING(world_id=current_setting('econmind.social_custody_world',true)) WITH CHECK(world_id=current_setting('econmind.social_custody_world',true));
ALTER TABLE world_v2.social_operating_match_publisher ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.social_operating_match_publisher FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped ON world_v2.social_operating_match_publisher TO ${own} USING(world_id=current_setting('econmind.social_custody_world',true)) WITH CHECK(world_id=current_setting('econmind.social_custody_world',true));
ALTER TABLE world_v2.social_operating_match_publication ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.social_operating_match_publication FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped ON world_v2.social_operating_match_publication TO ${own} USING(world_id=current_setting('econmind.social_custody_world',true)) WITH CHECK(world_id=current_setting('econmind.social_custody_world',true));
SET SESSION AUTHORIZATION postgres;
CREATE TABLE world_v2.world_head(world_id text,world_version bigint,event_sequence bigint);
INSERT INTO world_v2.world_head VALUES('${world}',0,0);
CREATE TABLE world_v2.world_writer_lease(world_id text);
CREATE TABLE world_v2.authoritative_event(world_id text,event_id text,causation_command_id text,event_type text,corrects_event_id text,world_version bigint,payload_sha256 text,event_fingerprint text,canonical_payload text,sim_time bigint,schema_version text,correlation_id text,event_sequence bigint);
CREATE TABLE world_v2.runtime_read_seat(world_id text);
CREATE TABLE world_v2.command_submission(world_id text,command_id text,command_type text,office_id text,country_id text,command_fingerprint text,sim_time bigint,canonical_payload text,idempotency_key text,payload_sha256 text,expected_world_version bigint,actor_id text,auth_subject uuid,schema_version text,correlation_id text,primary key(world_id,command_id));
CREATE TABLE world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,event_ids jsonb,world_version_after bigint);
CREATE TABLE world_v2.financial_posting_batch(world_id text,causation_command_id text);
CREATE TABLE world_v2.inventory_posting(world_id text,causation_command_id text);
CREATE TABLE world_v2.postwar_industry_work_publication(world_id text,schedule_command_id text,command_id text,source_ref text,rule_version text,command_fingerprint text);
CREATE TABLE private.season1_continuous_control(world_id text,registration_ref text,start_receipt_id text,revoked_at timestamptz);
CREATE TABLE private.season1_runtime_clock_binding(world_id text);
CREATE TABLE private.season1_runtime_schedule_intent(world_id text,start_receipt_id text,schedule_command_id text,command_fingerprint text,receipt_sha256 text,event_original jsonb,primary key(world_id,schedule_command_id));
CREATE FUNCTION private.season1_continuous_owner(text,text,text,boolean) RETURNS jsonb LANGUAGE sql VOLATILE AS $$SELECT jsonb_build_object('mode','RUNNING','startReceiptId','START')$$;
CREATE FUNCTION private.season1_runtime_clock_current(text) RETURNS jsonb LANGUAGE sql VOLATILE AS $$SELECT jsonb_build_object('simTime','60000','startReceiptId','START')$$;
CREATE FUNCTION private.continuous_industry_due_source(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
CREATE FUNCTION private.continuous_industry_wage_due_publication(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
CREATE TABLE world_v2.command_queue(world_id text,command_id text,authority_kind text,available_at_sim_time bigint);
CREATE TABLE world_v2.runtime_opening_admission(world_id text,seed_fingerprint text,admission_ref text,seed_id text);
GRANT SELECT ON world_v2.command_submission,world_v2.command_receipt,world_v2.command_queue,world_v2.runtime_opening_admission TO ${own};GRANT UPDATE(actor_id) ON world_v2.command_submission TO ${own};
CREATE FUNCTION world_v2.authoritative_sha256(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$SELECT encode(sha256(convert_to(value,'UTF8')),'hex')$$;
SET SESSION AUTHORIZATION supabase_admin;
CREATE FUNCTION world_v2.social_source_admission(p_world text) RETURNS world_v2.runtime_opening_admission LANGUAGE sql SECURITY DEFINER AS $$SELECT * FROM world_v2.runtime_opening_admission WHERE world_id=p_world$$;
ALTER FUNCTION world_v2.social_source_admission(text) OWNER TO ${own};
CREATE FUNCTION world_v2.publish_social_operating_paged_match_due(text,text,text,text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$SELECT$$;
ALTER FUNCTION world_v2.publish_social_operating_paged_match_due(text,text,text,text) OWNER TO ${own};
CREATE FUNCTION world_v2.lock_postwar_source_revocation_fences(p_world text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN IF session_user<>'fixture_worker' THEN RAISE EXCEPTION 'fixture session fence';END IF;PERFORM set_config('econmind.revocation_fence_world',p_world,true);END$$;
GRANT EXECUTE ON FUNCTION world_v2.lock_postwar_source_revocation_fences(text) TO ${own};
SET SESSION AUTHORIZATION postgres;
`);
  await db.exec(canon);
  await assert.rejects(
    db.exec(sql),
    /CONTINUOUS_SOCIAL_DAY_ZERO_OWNER_LINK_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  assert.equal(sql.split(sentinel).length, 2);
  await db.exec('UPDATE world_v2.world_head SET world_version=1');
  await assert.rejects(
    db.exec(sql.replace(sentinel, '')),
    /EXACT_BASELINE_REQUIRED/,
  );
  await db.exec('ROLLBACK;UPDATE world_v2.world_head SET world_version=0');
  await db.exec(sql.replace(sentinel, ''));
  const acl = (
    await rows(
      "select not has_table_privilege('postgres','world_v2.social_operating_match_publication','SELECT') no_raw,not has_schema_privilege('world_v2_social_source_owner','private','USAGE') private_closed,not has_schema_privilege('world_v2_social_source_owner','world_v2','CREATE') no_create,not pg_has_role('postgres','world_v2_social_source_owner','SET') no_set,not pg_has_role('postgres','world_v2_social_source_owner','USAGE') no_inherit,not has_function_privilege('world_v2_social_source_reader','world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text)','EXECUTE') no_reader,not has_function_privilege('world_v2_social_source_publisher','world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text)','EXECUTE') no_pub",
    )
  )[0];
  assert.ok(Object.values(acl).every((x) => x === true));
  await db.exec(
    'CREATE FUNCTION world_v2.fixture_outer_link(text,text,text,text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$SELECT world_v2.read_continuous_social_match_day_zero_publication($1,$2,$3,$4)$$;REVOKE ALL ON FUNCTION world_v2.fixture_outer_link(text,text,text,text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION world_v2.fixture_outer_link(text,text,text,text) TO fixture_worker;',
  );
  const capturedSql = readFileSync(
    process.argv[4] ??
      new URL(
        '../../database/proposals/continuous-owner/social-match-day-zero-capture-review.sql',
        import.meta.url,
      ),
    'utf8',
  );
  const drainSql = readFileSync(
    process.argv[5] ??
      new URL(
        '../../database/proposals/continuous-owner/social-match-day-zero-drain-review.sql',
        import.meta.url,
      ),
    'utf8',
  );
  const stageSql = readFileSync(
    process.argv[6] ??
      new URL(
        '../../database/proposals/continuous-owner/social-match-day-zero-publication-link-review.sql',
        import.meta.url,
      ),
    'utf8',
  );
  const wageSql = readFileSync(
    process.argv[7] ??
      new URL(
        '../../database/proposals/continuous-owner/industry-wage-drain-review.sql',
        import.meta.url,
      ),
    'utf8',
  );
  assert.equal(
    H(capturedSql),
    '01561374ba4994da8bb2e705594f5bc2070ea00def84913387564b2267390025',
  );
  assert.equal(
    H(drainSql),
    'ccfba488133628a402da093c8ff7435732c61eabf55895e3e13826bacb67009e',
  );
  assert.equal(
    H(stageSql),
    '98869ddb1ea7d38c51aed66b92c59c4a97a59fcdc9ca3f4d2ef866d842078509',
  );
  assert.equal(
    H(wageSql),
    'ffdc790176d2c264bbe8444c56c0141302cda43b82b76680f344337c77453187',
  );
  const captureSentinel =
    "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_CAPTURE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
  const stageSentinel =
    "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_PUBLICATION_LINK_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
  await db.exec(capturedSql.replace(captureSentinel, ''));
  const src = drainSql.match(
    /CREATE FUNCTION private\.continuous_social_match_day_zero_due_source\([\s\S]*?\nEND \$fn\$;/u,
  )?.[0];
  assert.ok(src);
  await db.exec(src);
  const st = wageSql.match(
    /create or replace function world_v2\.stage_continuous_due_intent\([\s\S]*?\nend \$fn\$;/iu,
  )?.[0];
  assert.ok(st);
  await db.exec(st);
  await assert.rejects(
    db.exec(stageSql),
    /CONTINUOUS_SOCIAL_DAY_ZERO_PUBLICATION_LINK_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  await db.exec(stageSql.replace(stageSentinel, ''));
  await db.exec(
    'REVOKE ALL ON FUNCTION world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) TO fixture_worker;CREATE TRIGGER fixture_capture AFTER INSERT ON world_v2.command_receipt FOR EACH ROW EXECUTE FUNCTION private.capture_continuous_social_match_day_zero();',
  );
  await db.query(
    "INSERT INTO private.season1_continuous_control VALUES($1,'REG','START',NULL)",
    [world],
  );
  await db.query(
    'INSERT INTO private.season1_runtime_clock_binding VALUES($1)',
    [world],
  );
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  // Exercise only the source boundary inside a disposable transaction.
  const sourceSql = readFileSync(
    'database/proposals/continuous-owner/social-day-zero-source-scope-review.sql',
    'utf8',
  );
  const rawPins = readFileSync(
    'config/postwar-genesis/social-match-day-zero-chunked-pins.v1.json',
    'utf8',
  );
  assert.equal(
    H(rawPins),
    '41f582e6056a795d2067015956889a30003ff8416b6a57a1fd6d8a39a1820060',
  );
  const pins = JSON.parse(rawPins);
  await assert.rejects(db.exec(sourceSql), /SOCIAL_SCOPE_REVIEW_ONLY_UNBOUND/);
  await db.exec('ROLLBACK');
  await db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await db.exec(`
    ALTER TABLE world_v2.social_operating_source_registration ADD COLUMN source_id text, ADD COLUMN source_payload_hash text, ADD COLUMN issuer_role name, ADD COLUMN revision bigint;
    CREATE FUNCTION world_v2.finance_social_exact_chunked_opening_sha(text,text) RETURNS text LANGUAGE sql AS $$select '${pins.canonicalSeedSha256}'::text$$;
    CREATE FUNCTION world_v2.fixture_scope(text,text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$begin return world_v2.verify_social_day_zero_source_scope($1,$2); end$$;
    ALTER FUNCTION world_v2.fixture_scope(text,text) OWNER TO ${own};
    GRANT USAGE ON SCHEMA world_v2 TO fixture_worker;
  `);
  await db.exec(
    sourceSql.slice(
      sourceSql.indexOf('CREATE FUNCTION'),
      sourceSql.lastIndexOf('COMMIT;'),
    ),
  );
  await db.query(
    'INSERT INTO world_v2.runtime_opening_admission VALUES($1,$2,$3,$4)',
    [world, pins.seedFingerprint, admission, pins.seedId],
  );
  await db.query(
    `INSERT INTO world_v2.social_operating_source_registration
    SELECT $1,c,'SOCIAL_REG_'||upper(encode(sha256(convert_to(jsonb_build_array($1::text,c,$2::text,$3::text)::text,'UTF8')),'hex')),$2,$4,$3,$5,'world_v2_social_source_publisher',1
    FROM unnest($6::text[]) c`,
    [
      world,
      pins.seedFingerprint,
      pins.operatingSourceId,
      admission,
      pins.operatingSourcePayloadHash,
      pins.countries.map((x) => x.countryId),
    ],
  );
  const checkScope = async (expected) => {
    await db.exec(
      "SET SESSION AUTHORIZATION fixture_worker; SET econmind.social_custody_world='PRIOR'; SET econmind.revocation_fence_world='FENCE'",
    );
    assert.equal(
      (
        await rows('select world_v2.fixture_scope($1,$2) ok', [
          world,
          admission,
        ])
      )[0].ok,
      expected,
    );
    assert.deepEqual(await scope(), { s: 'PRIOR', f: 'FENCE' });
    await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  };
  await checkScope(false);
  await db.exec(`INSERT INTO world_v2.social_operating_match_publisher
    SELECT world_id,country_id,'SOCIAL_MATCH_GRANT_'||upper(h),registration_ref,admission_ref,issuer_role,'ACTOR_SOCIAL_MATCH_'||upper(h),
    (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,'SOCIAL_JOB_MATCH_RULE_V1',0,1,1
    FROM (SELECT *,encode(sha256(convert_to(jsonb_build_array(world_id,country_id,registration_ref,'SOCIAL_JOB_MATCH_RULE_V1')::text,'UTF8')),'hex') h FROM world_v2.social_operating_source_registration) x`);
  await checkScope(true);
  for (const change of [
    "DELETE FROM world_v2.social_operating_match_publisher WHERE country_id='COUNTRY_70'",
    "UPDATE world_v2.social_operating_match_publisher SET actor_id='OTHER' WHERE country_id='COUNTRY_02'",
    "UPDATE world_v2.social_operating_source_registration SET source_payload_hash='OTHER' WHERE country_id='COUNTRY_04'",
    'INSERT INTO world_v2.social_operating_source_revocation SELECT registration_ref FROM world_v2.social_operating_source_registration LIMIT 1',
    'INSERT INTO world_v2.social_operating_match_publisher_revocation SELECT grant_ref FROM world_v2.social_operating_match_publisher LIMIT 1',
  ]) {
    await db.exec('SAVEPOINT changed');
    await db.exec(change);
    await checkScope(false);
    await db.exec('ROLLBACK TO changed');
  }
  await db.exec('ROLLBACK');
  await db.query(
    'INSERT INTO world_v2.runtime_opening_admission VALUES($1,$2,$3,$4)',
    [world, fprint, admission, seed],
  );
  await db.query(
    'INSERT INTO world_v2.social_operating_source_registration VALUES($1,$2,$3,$4,$5)',
    [world, country, reg, fprint, admission],
  );
  await db.query(
    "INSERT INTO world_v2.social_operating_match_publisher VALUES($1,$2,$3,$4,$5,'world_v2_social_source_publisher',$6,$7::uuid,'SOCIAL_JOB_MATCH_RULE_V1',0,1,1)",
    [world, country, grant, reg, admission, actor, auth],
  );
  const canonJson = async (v) =>
    (
      await rows('select world_v2.canonical_json($1::jsonb) s', [
        JSON.stringify(v),
      ])
    )[0].s;
  const planTerms = {
    schemaVersion: 'social-employment-service-plan-v1',
    locationId: 'CITY',
    skill: 'GENERAL',
    positionId: 'POS',
    servicePoolId: 'POOL',
    requestedMatches: '1',
    dueDayIndex: '0',
  };
  const planPayload = await canonJson(planTerms);
  const wire = {
    actorId: actor,
    authSubject: auth,
    commandId: plan,
    commandType: 'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1',
    countryId: country,
    expectedWorldVersion: '0',
    idempotencyKey: plan,
    officeId: 'SOCIAL',
    schemaVersion: 'command-v1',
    simTime: '60000',
    worldId: world,
  };
  fp =
    'sha256:' +
    H(
      'SHA-256\n' +
        (await canonJson({ ...wire, canonicalPayload: planPayload })),
    );
  const eventPayload = await canonJson({
    schemaVersion: 'social-employment-service-event-v1',
    command: { ...wire, correlationId: 'CORR', payload: planTerms },
    readFacts: { boundary: { dayIndex: '0' } },
    beforeStateHash: fprint,
    afterStateHash: fp,
  });
  const eventFp =
    'sha256:' +
    H(
      'SHA-256\n' +
        (await canonJson({
          causationCommandId: plan,
          correlationId: 'CORR',
          correctsEventId: null,
          eventId: 'PLAN_EVENT',
          eventType: 'SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1',
          canonicalPayload: eventPayload,
          schemaVersion: 'event-v1',
          sequence: '1',
          simTime: '60000',
          worldId: world,
          worldVersion: '1',
        })),
    );
  await db.query(
    "INSERT INTO world_v2.command_submission VALUES($1,$2,'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1','SOCIAL',$3,$4,60000,$5,$2,$6,0,$7,$8::uuid,'command-v1','CORR')",
    [
      world,
      plan,
      country,
      fp,
      planPayload,
      'sha256:' + H('SHA-256\n' + planPayload),
      actor,
      auth,
    ],
  );
  await db.query(
    "INSERT INTO world_v2.authoritative_event VALUES($1,'PLAN_EVENT',$2,'SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1',NULL,1,$3,$4,$5,60000,'event-v1','CORR',1)",
    [
      world,
      plan,
      'sha256:' + H('SHA-256\n' + eventPayload),
      eventFp,
      eventPayload,
    ],
  );
  await db.query(
    "INSERT INTO world_v2.command_receipt VALUES($1,$2,$3,'COMMITTED','[\"PLAN_EVENT\"]'::jsonb,1)",
    [world, plan, fp],
  );
  const dueEvent = (
    await rows(
      'select event_original from private.season1_runtime_schedule_intent',
    )
  )[0].event_original;
  const dueKey = (
    await rows(
      "select encode(sha256(convert_to(jsonb_build_array('season1-due-v1',$1::text,'START',$2::jsonb-'status')::text,'UTF8')),'hex') k",
      [world, JSON.stringify(dueEvent)],
    )
  )[0].k;
  const stage = async (k = dueKey) =>
    (
      await rows(
        "select world_v2.stage_continuous_due_intent($1,'REG',$2,$3::jsonb,'START') s",
        [world, k, JSON.stringify(dueEvent)],
      )
    )[0].s;
  await db.exec(
    "SET SESSION AUTHORIZATION fixture_worker;SELECT set_config('econmind.social_custody_world','OTHER_WORLD',false);SELECT set_config('econmind.revocation_fence_world','OTHER_FENCE',false)",
  );
  assert.equal(await call(), null);
  assert.equal(await stage(), null);
  await assert.rejects(stage('0'.repeat(64)), /CURRENT_OWNER_REQUIRED/);
  assert.deepEqual(await scope(), { s: 'OTHER_WORLD', f: 'OTHER_FENCE' });
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  const cmdid = (
    await rows(
      "SELECT 'COMMAND_SOCIAL_MATCH_'||upper(encode(sha256(convert_to(jsonb_build_array($1::text,$2::text,'SOCIAL_JOB_MATCH_RULE_V1')::text,'UTF8')),'hex')) id",
      [grant, fp],
    )
  )[0].id;
  const terms = {
    schemaVersion: 'social-job-match-settlement-v1',
    planCommandId: plan,
    planFingerprint: fp,
    dueDayIndex: '0',
    ruleVersion: 'SOCIAL_JOB_MATCH_RULE_V1',
  };
  const payload = (
    await rows('select world_v2.canonical_json($1::jsonb) s', [
      JSON.stringify(terms),
    ])
  )[0].s;
  const intent = {
    actorId: actor,
    authSubject: auth,
    commandId: cmdid,
    commandType: 'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1',
    countryId: country,
    expectedWorldVersion: '1',
    idempotencyKey: cmdid,
    officeId: null,
    canonicalPayload: payload,
    schemaVersion: 'command-v1',
    simTime: '60000',
    worldId: world,
  };
  const cmdfp =
    'sha256:' +
    H(
      'SHA-256\n' +
        (
          await rows('select world_v2.canonical_json($1::jsonb) s', [
            JSON.stringify(intent),
          ])
        )[0].s,
    );
  await db.query(
    "INSERT INTO world_v2.command_submission VALUES($1,$2,'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1',NULL,$3,$4,60000,$5,$2,$6,1,$7,$8::uuid,'command-v1','CORR')",
    [
      world,
      cmdid,
      country,
      cmdfp,
      payload,
      'sha256:' + H('SHA-256\n' + payload),
      actor,
      auth,
    ],
  );
  await db.query(
    "INSERT INTO world_v2.command_queue VALUES($1,$2,'VERSIONED_AUTOMATIC',60000)",
    [world, cmdid],
  );
  await db.query(
    "INSERT INTO world_v2.social_operating_match_publication VALUES($1,$2,'SOCIAL_JOB_MATCH_RULE_V1',$3,$4,$5)",
    [world, plan, grant, cmdid, cmdfp],
  );
  await db.exec('SET SESSION AUTHORIZATION fixture_worker');
  assert.deepEqual(await call(), {
    commandId: cmdid,
    commandFingerprint: cmdfp,
  });
  assert.deepEqual(await stage(), {
    dueKey,
    commandId: cmdid,
    commandFingerprint: cmdfp,
  });
  assert.deepEqual(await scope(), { s: 'OTHER_WORLD', f: 'OTHER_FENCE' });
  await assert.rejects(
    call(plan, 'sha256:' + 'c'.repeat(64)),
    /IMMUTABLE_PLAN_REQUIRED/,
  );
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.query(
    "UPDATE world_v2.command_queue SET authority_kind='AUTHENTICATED_OFFICE' WHERE world_id=$1",
    [world],
  );
  await db.exec('SET SESSION AUTHORIZATION fixture_worker');
  await assert.rejects(call(), /PUBLICATION_SCOPE_CHANGED/);
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.query(
    "UPDATE world_v2.command_queue SET authority_kind='VERSIONED_AUTOMATIC' where world_id=$1",
    [world],
  );
  await db.query(
    'INSERT INTO world_v2.social_operating_match_publisher_revocation VALUES($1)',
    [grant],
  );
  await db.exec('SET SESSION AUTHORIZATION fixture_worker');
  await assert.rejects(call(), /PUBLISHER_REVOKED_OR_MISSING/);
  await assert.rejects(stage(), /PUBLISHER_REVOKED_OR_MISSING/);
  assert.deepEqual(await scope(), { s: 'OTHER_WORLD', f: 'OTHER_FENCE' });
  console.log(
    'SOCIAL_DAY_ZERO_OWNER_LINK_AND_EXACT_STAGE_NARROW_MAPPING_ACL_PASS',
    native ? 'PG17' : 'PGLITE',
    JSON.stringify(acl),
  );
} finally {
  await db.close();
}
