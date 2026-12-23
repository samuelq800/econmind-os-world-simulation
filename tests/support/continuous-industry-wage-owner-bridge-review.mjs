/** Isolated actual role/ACL boundary test. Reuses the exact source fixture,
 * but makes postgres non-super and private source tables owner-only before
 * installing the reviewed bridge in the disposable DB. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { renderWageOwnerBridgeReview } from '../../database/proposals/helpers/render-continuous-wage-owner-bridge-review.mjs';
const H = (x) => createHash('sha256').update(x).digest('hex'),
  dir = new URL('../../database/proposals/continuous-owner/', import.meta.url);
const original = readFileSync(
  new URL('./industry-wage-due-source-review.mjs', import.meta.url),
  'utf8',
);
assert.equal(
  H(original),
  'f0ae1b9b0073c595e67e1729217b9db58fd7647241611b43f3f98d23f5d51d2a',
);
const src = readFileSync(
  new URL('industry-wage-due-source-review.sql', dir),
  'utf8',
);
const p = renderWageOwnerBridgeReview(src);
assert.equal(
  p.sha256,
  '6fe70608f995f6ffa510bbb3ace0fdd6e18dba5822297566a8faab29e7e9b25a',
);
assert.equal(
  p.sql,
  readFileSync(new URL('industry-wage-owner-bridge-review.sql', dir), 'utf8'),
);
assert.throws(() => renderWageOwnerBridgeReview(src + ' '), /EXACT_SOURCE/);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WAGE_OWNER_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(p.sql.split(sentinel).length, 2);
const bootstrap = 'try {\n  await db.exec(';
assert.equal(original.split(bootstrap).length, 2);
let fixture = original
  .replace("user: 'fixture_super'", "user: 'supabase_admin'")
  .replace(
    "assert.equal(p.session_user, 'fixture_super')",
    "assert.equal(p.session_user, 'supabase_admin')",
  );
fixture = fixture.replace(
  bootstrap,
  () => `try {
 if(!native)await db.exec('CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;');
 await db.exec("CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;SET SESSION AUTHORIZATION postgres;SET createrole_self_grant='';");
 await db.exec(`,
);
const after = '} finally {\n  await db.close();';
assert.equal(fixture.split(after).length, 2);
const own = 'world_v2_industry_source_owner',
  pub = 'world_v2_industry_source_publisher',
  rd = 'world_v2_industry_source_reader';
const privateTables = [
  'postwar_industry_first_day_source',
  'postwar_industry_first_day_source_revocation',
  'postwar_industry_original_revocation',
  'postwar_industry_wage_publication',
];
const owned = privateTables
  .map(
    (t) =>
      'ALTER TABLE world_v2.' +
      t +
      ' OWNER TO ' +
      own +
      ';ALTER TABLE world_v2.' +
      t +
      ' ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.' +
      t +
      ' FORCE ROW LEVEL SECURITY;CREATE POLICY owner_scope ON world_v2.' +
      t +
      ' TO ' +
      own +
      " USING(world_id=current_setting('econmind.industry_source_world',true)) WITH CHECK(world_id=current_setting('econmind.industry_source_world',true));",
  )
  .join('\n');
const setup = `
CREATE ROLE ${own} NOLOGIN;CREATE ROLE ${pub} NOLOGIN;CREATE ROLE ${rd} NOLOGIN;
SET SESSION AUTHORIZATION supabase_admin;
GRANT USAGE ON SCHEMA world_v2 TO ${own},${pub},${rd};
${owned}
GRANT SELECT ON world_v2.command_submission,world_v2.command_receipt,world_v2.authoritative_event,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation,world_v2.financial_posting_batch,world_v2.inventory_posting TO ${own};
SET SESSION AUTHORIZATION postgres;
`;
const injection = `
 await db.exec(${JSON.stringify(setup)});
 await assert.rejects(source(),/permission denied/i);
 await db.exec("SELECT set_config('econmind.industry_source_world','OTHER_WORLD_FIXTURE',false)");
 await assert.rejects(db.exec(${JSON.stringify(p.sql)}),/CONTINUOUS_WAGE_OWNER_BRIDGE_REVIEW_ONLY_UNBOUND/);await db.exec('ROLLBACK');
 await db.exec(${JSON.stringify(p.sql.replace(sentinel, ''))});
 const bridged=await source();assert.equal(bridged.expectedCommandId,command);assert.equal(bridged.workEventId,'WORK_EVENT');
 assert.deepEqual(await publication(),{commandId:command,commandFingerprint:wageFP});
 const context=(await db.query("select current_setting('econmind.industry_source_world',true) s")).rows[0];assert.equal(context.s,'OTHER_WORLD_FIXTURE');
 const acl=(await db.query("select not has_schema_privilege('${own}','private','USAGE') private_closed,not has_schema_privilege('${own}','world_v2','CREATE') no_create,not pg_has_role('postgres','${own}','SET') no_set,not pg_has_role('postgres','${own}','USAGE') no_inherit,not has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') no_raw,not has_function_privilege('${pub}','world_v2.read_continuous_industry_wage_source_owner(text,jsonb)','EXECUTE') no_pub,not has_function_privilege('${rd}','world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)','EXECUTE') no_reader")).rows[0];assert.ok(Object.values(acl).every(x=>x===true));
 await db.exec('SET SESSION AUTHORIZATION supabase_admin');
 await db.query("INSERT INTO world_v2.postwar_industry_first_day_source_revocation VALUES ($1,'SOURCE_1')",[w]);
 await db.exec('SET SESSION AUTHORIZATION postgres');
 assert.equal(await source(),null);assert.equal(await publication(),null);
 const restored=(await db.query("select current_setting('econmind.industry_source_world',true) s")).rows[0];assert.equal(restored.s,'OTHER_WORLD_FIXTURE');
 console.log('CONTINUOUS_WAGE_OWNER_BRIDGE_NARROW_SCOPE_RESTORE_FIXTURE_PASS',native?'PG17':'PGLITE',JSON.stringify(acl));
`;
fixture = fixture.replace(after, () => injection + after);
const tmp = new URL(
  './industry-wage-owner-bridge-disposable-fixture.mjs',
  import.meta.url,
);
writeFileSync(tmp, fixture, { flag: 'wx', mode: 0o600 });
try {
  const out = execFileSync(process.execPath, [fileURLToPath(tmp)], {
    encoding: 'utf8',
    env: process.env,
    timeout: 90000,
  });
  assert.match(
    out,
    /CONTINUOUS_WAGE_OWNER_BRIDGE_NARROW_SCOPE_RESTORE_FIXTURE_PASS/,
  );
  console.log(out);
} finally {
  unlinkSync(tmp);
}
