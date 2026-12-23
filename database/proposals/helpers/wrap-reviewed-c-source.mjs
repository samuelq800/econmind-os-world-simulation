// Review-only exact protected SQL assembly. No connection, job dispatch,
// credential, approval, account creation or execution. Existing fixed owner
// roles must be independently enrolled by the same approved release chain.
// Fresh source installation only: existing objects need exact reviewed
// forward replacement. The actual protected release must separately bind
// the current production target, A source and native approval evidence.
import { createHash } from 'node:crypto';
const h = (x) => createHash('sha256').update(x).digest('hex');
const plans = Object.freeze({
  '271-omo': {
    sha: '95cea46e534a56c33e36cc5c2d0dc5da192a5f79d0ef3dbcdd7b4ebb028abd7e',
    owners: ['world_v2_cb_omo_source_owner'],
    requires: [
      'world_v2_cb_omo_source_publisher',
      'world_v2_cb_omo_source_reader',
    ],
  },
  '272-fx': {
    sha: 'ba469509a178cf779ec4e7a778eaf022e0d69cff82d74aec8a4fb438f032c35c',
    owners: ['world_v2_day_one_fx_source_owner'],
    requires: [
      'world_v2_day_one_fx_source_publisher',
      'world_v2_day_one_fx_source_reader',
    ],
  },
  '273-278-finance-social': {
    sha: 'af09234f9939d7ba5db57bd3f21d7e84868860583047b741f798d2ef48a2207d',
    owners: [
      'world_v2_finance_budget_source_owner',
      'world_v2_social_source_owner',
    ],
    requires: [
      'world_v2_finance_budget_source_publisher',
      'world_v2_finance_budget_source_reader',
      'world_v2_social_source_publisher',
      'world_v2_social_source_reader',
    ],
  },
  '273-social-startup': {
    sha: 'ec34e3a8fd134a879ef217f2029ff0d744a59c27601782d01767397779caa1ca',
    owners: ['world_v2_social_source_owner'],
    requires: [
      'world_v2_social_source_publisher',
      'world_v2_social_source_reader',
    ],
  },
  '274-social-prefix': {
    sha: 'f81020e52f225831d378da014416ae64bfaf4b11f80a11194ceb8843a1a29f3c',
    owners: [
      'world_v2_finance_budget_source_owner',
      'world_v2_postwar_projection_owner',
    ],
    requires: [
      'world_v2_postwar_projection_publisher',
      'world_v2_postwar_projection_reader',
      'world_v2_finance_budget_source_publisher',
      'world_v2_finance_budget_source_reader',
    ],
  },
  '276-social-licence': {
    sha: 'ce980bdbd78d01ab3ec940333e2d7ac7c97ee05416d8045541dda7561d681f13',
    owners: ['world_v2_postwar_projection_owner'],
    requires: [
      'world_v2_postwar_projection_publisher',
      'world_v2_postwar_projection_reader',
    ],
  },
  '277-social-match': {
    sha: '49477a0e7f4bed9591019d65d83d8d9936ae7ff86d4be64d8dbc31b7429335fe',
    owners: ['world_v2_social_source_owner'],
    requires: [
      'world_v2_social_source_publisher',
      'world_v2_social_source_reader',
    ],
  },
});
function roleGuard(owners, requires, label) {
  const all = [...owners, ...requires];
  const allNames = all.map((x) => "'" + x + "'").join(',');
  const names = owners.map((x) => "'" + x + "'").join(',');
  return `do $roles$ declare r record;begin
 if session_user<>'postgres' or current_user<>'postgres' or current_setting('role')<>'none'
 or not exists(select from pg_roles where rolname='postgres' and rolcreaterole and rolbypassrls and not rolsuper)
 or (select count(*) from pg_roles where rolname in (${allNames}))<>${all.length}
 or exists(select from pg_roles where rolname in (${allNames}) and(rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
 then raise exception 'C_SOURCE_PROTECTED_${label}_REQUIRED' using errcode='42501';end if;
 for r in select * from pg_roles where rolname in (${names}) loop
  if r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
   or (select count(*) from pg_auth_members m where m.roleid=r.oid and m.member='postgres'::regrole)<>1
   or not exists(select from pg_auth_members m where m.roleid=r.oid and m.member='postgres'::regrole and m.grantor='supabase_admin'::regrole and m.admin_option and not m.set_option and not m.inherit_option)
   or pg_has_role('postgres',r.oid,'SET') or pg_has_role('postgres',r.oid,'USAGE')
   or has_schema_privilege(r.oid,'world_v2','CREATE')
  then raise exception 'C_SOURCE_PROTECTED_${label}_OWNER_DRIFT' using errcode='42501';end if;
 end loop;
 end $roles$;\n`;
}
export function renderProtectedCSourceReview(kind, source) {
  const p = plans[kind];
  if (!p || typeof source !== 'string' || h(source) !== p.sha)
    throw Error('EXACT_REVIEWED_C_SOURCE_SHA_REQUIRED');
  const m = source.match(
    /^(?:\s*--[^\n]*\n)*\s*begin\s*;([\s\S]*)\bcommit\s*;\s*$/i,
  );
  if (!m) throw Error('EXACT_ONE_C_SOURCE_TRANSACTION_REQUIRED');
  // This code is intentionally an unapproved renderer and has no execution
  // switch. Original source-specific final H0/admission/publisher checks remain.
  const grants = p.owners
    .map(
      (r) =>
        `GRANT ${r} TO postgres WITH ADMIN FALSE,INHERIT TRUE,SET TRUE GRANTED BY postgres;\nGRANT CREATE ON SCHEMA world_v2 TO ${r};`,
    )
    .join('\n');
  const restore = p.owners
    .map(
      (r) =>
        `REVOKE CREATE ON SCHEMA world_v2 FROM ${r};\nREVOKE ${r} FROM postgres GRANTED BY postgres;`,
    )
    .join('\n');
  return (
    'BEGIN;\n' +
    roleGuard(p.owners, p.requires, 'BASELINE') +
    grants +
    '\n' +
    m[1] +
    '\n' +
    restore +
    '\n' +
    roleGuard(p.owners, p.requires, 'RESTORED') +
    'COMMIT;'
  );
}
