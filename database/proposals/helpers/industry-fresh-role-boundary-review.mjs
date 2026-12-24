/** Non-executable review fragments for exact fresh Industry roles only.
 * The existing protected target/admission guard remains before the fragments.
 * No broad role set, credential, live database or production dispatch. */
import { createHash } from 'node:crypto';
import {
  renderOwnerTransferReview,
  reviewOnlySentinel,
} from './industry-owner-transfer-review.mjs';
const names = Object.freeze([
  'world_v2_industry_source_owner',
  'world_v2_industry_source_publisher',
  'world_v2_industry_source_reader',
]);
const roleSet = names.map((x) => "'" + x + "'").join(',');
const owner = names[0];
const sha = (x) => createHash('sha256').update(x).digest('hex');
export function renderFreshRoleReview(inputs, catalog) {
  const source = renderOwnerTransferReview(inputs, catalog);
  if (!source.sourceSqlReview.includes(reviewOnlySentinel))
    throw Error('INDUSTRY_SOURCE_ONLY_SENTINEL_REQUIRED');
  const before = `DO $industry_role_fresh$ BEGIN IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none' OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper) OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper) OR EXISTS(SELECT FROM pg_roles WHERE rolname IN(${roleSet})) THEN RAISE EXCEPTION 'INDUSTRY_FRESH_FIXED_ROLES_REQUIRED' USING ERRCODE='42501';END IF;END $industry_role_fresh$;\nSET LOCAL createrole_self_grant='';\n${names.map((n) => `CREATE ROLE ${n} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;`).join('\n')}\n`;
  const restored = `DO $industry_role_restore$ DECLARE r record;BEGIN IF (SELECT count(*) FROM pg_roles WHERE rolname IN(${roleSet}))<>3 THEN RAISE EXCEPTION 'INDUSTRY_EXACT_FIXED_ROLES_REQUIRED';END IF; FOR r IN SELECT * FROM pg_roles WHERE rolname IN(${roleSet}) LOOP IF r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR (SELECT count(*) FROM pg_auth_members WHERE roleid=r.oid AND member='postgres'::regrole)<>1 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid=r.oid AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) OR pg_has_role('postgres',r.oid,'SET') OR pg_has_role('postgres',r.oid,'USAGE') OR has_schema_privilege(r.oid,'world_v2','CREATE') THEN RAISE EXCEPTION 'INDUSTRY_NATIVE_ROLE_EDGE_DRIFT';END IF;END LOOP;END $industry_role_restore$;\n`;
  const temporary = `GRANT ${owner} TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;\n`,
    cleanup = `REVOKE ${owner} FROM postgres GRANTED BY postgres;\n`;
  return {
    classification: 'REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE',
    sentinel: reviewOnlySentinel,
    sourceSqlReview: source.sourceSqlReview,
    compactSqlReview: source.compactSqlReview,
    fragments: { before, restored, temporary, cleanup },
    fragmentSha: sha(before + restored + temporary + cleanup),
    requires:
      'exact native H0/target, verified source lineage, actual existing admission owner scope and separate compact reader approval',
  };
}
