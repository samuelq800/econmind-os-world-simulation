import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const own = 'world_v2_cb_omo_source_owner',
  pub = 'world_v2_cb_omo_source_publisher',
  rd = 'world_v2_cb_omo_source_reader',
  ad = 'world_v2_admission_owner';
const roles = [own, pub, rd],
  list = roles.map((x) => "'" + x + "'").join(',');
const owned = [
  'runtime_admission_publication_permit',
  'runtime_admission_publication_revocation',
];
const other = [
  'world_head',
  'opening_seed',
  'runtime_opening_admission',
  'current_commit_authorization',
  'world_writer_lease',
  'authoritative_event',
  'command_submission',
  'command_receipt',
  'financial_posting_batch',
  'inventory_posting',
];
const names = (a) => a.map((x) => "'" + x + "'").join(',');
const qualified = (a) => a.map((x) => 'world_v2.' + x).join(',');
const guardian = (role, condition = '') =>
  `(select count(*) from pg_auth_members where roleid='${role}'::regrole and member='postgres'::regrole)=1 and exists(select from pg_auth_members where roleid='${role}'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not inherit_option and not set_option) and not pg_has_role('postgres','${role}','SET') and not pg_has_role('postgres','${role}','USAGE') and not has_schema_privilege('${role}','world_v2','CREATE') ${condition}`;
const safe = `do $cb_safe$ begin if session_user<>'postgres' or current_user<>'postgres' or current_setting('role')<>'none' or not exists(select from pg_roles where rolname='postgres' and rolcreaterole and rolbypassrls and not rolsuper) or not exists(select from pg_roles where oid=10 and rolname='supabase_admin' and rolsuper) or exists(select from pg_roles where rolname in (${list})) or not exists(select from pg_roles where rolname='${ad}' and not(rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)) or not (${guardian(ad)}) or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relkind='r' and c.relname in (${names(owned)}) and c.relowner='${ad}'::regrole and not c.relrowsecurity and not c.relforcerowsecurity)<>2 or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relkind='r' and c.relname in (${names(other)}) and c.relowner='postgres'::regrole)<>10 or not exists(select from pg_class c where c.oid='world_v2.runtime_read_seat'::regclass and c.relowner='postgres'::regrole and c.relrowsecurity and c.relforcerowsecurity) then raise exception 'CB_OMO_FRESH_EXACT_BASELINE' using errcode='42501';end if;end $cb_safe$;
set local createrole_self_grant='';
${roles.map((r) => `create role ${r} nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;`).join('\n')}
`;
const restore = `do $cb_roles$ begin if (select count(*) from pg_roles where rolname in(${list}) and not(rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))<>3 or not (${[...roles, ad].map((r) => guardian(r)).join(' and ')}) then raise exception 'CB_OMO_FRESH_EXACT_ROLE_RESTORE';end if;end $cb_roles$;\n`;
const combined =
  'grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation,world_v2.current_commit_authorization,world_v2.world_writer_lease,world_v2.authoritative_event,world_v2.command_submission,world_v2.command_receipt,world_v2.financial_posting_batch,world_v2.inventory_posting to ' +
  own +
  ';';
const update =
  'grant update(authorization_id)on world_v2.runtime_admission_publication_permit to ' +
  own +
  ';';
// Existing PUBLIC admission policy reads exactly these seat identity columns;
// only the inaccessible source owner needs ACL, never publisher/reader/browser.
const split = `grant select on ${qualified(other)} to ${own};
grant select(world_id,auth_subject) on world_v2.runtime_read_seat to ${own};
grant ${ad} to postgres with admin false,inherit false,set true granted by postgres;
set local role ${ad};
grant select on ${qualified(owned)} to ${own};
${update}
reset role;
revoke ${ad} from postgres granted by postgres;
do $ad_restore$ begin if not (${guardian(ad)}) or not has_table_privilege('${own}','world_v2.runtime_admission_publication_permit','SELECT') or not has_table_privilege('${own}','world_v2.runtime_admission_publication_revocation','SELECT') or not has_column_privilege('${own}','world_v2.runtime_admission_publication_permit','authorization_id','UPDATE') then raise exception 'CB_OMO_ADMISSION_SCOPE_RESTORE';end if;end $ad_restore$;`;
export function renderFreshOmoReview(wrapped) {
  if (
    sha(wrapped) !==
      'ba9f8333de95f289a17dd9082d6d5db7c15baa6a55a55c8c537190b01046a32b' ||
    wrapped.split(combined).length !== 2 ||
    wrapped.split(update).length !== 2 ||
    !wrapped.startsWith('BEGIN;\n') ||
    !wrapped.endsWith('COMMIT;')
  )
    throw Error('CB_OMO_EXACT_WRAP_REQUIRED');
  // Intentionally unbound source-only output. Independently reviewed production guard required before any deployment.
  return wrapped
    .replace(
      /^BEGIN;\n/,
      () =>
        `BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'REVIEW_ONLY_UNBOUND_CB_OMO';END $review_only$;\n` +
        safe +
        restore,
    )
    .replace(update, '')
    .replace(combined, () => split)
    .replace(/COMMIT;$/, () => restore + 'COMMIT;');
}
