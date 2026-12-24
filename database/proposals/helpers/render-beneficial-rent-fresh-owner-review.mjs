/** Source-only composition of the exact original rent custody, compact scope
 * and registrar. No native release runner, credentials, or source publication. */
import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const own = 'world_v2_beneficial_rent_source_owner',
  pub = 'world_v2_beneficial_rent_source_publisher',
  rd = 'world_v2_beneficial_rent_source_reader',
  ad = 'world_v2_admission_owner';
const roles = [own, pub, rd];
const list = (xs) => xs.map((x) => "'" + x + "'").join(',');
const q = (xs) => xs.map((x) => 'world_v2.' + x).join(',');
const forced = [
  'opening_seed',
  'opening_seed_payload_manifest',
  'opening_seed_simulation_source',
  'runtime_opening_admission',
  'runtime_read_seat',
];
const ordinary = [
  'world_head',
  'current_commit_authorization',
  'authoritative_event',
  'command_submission',
  'command_receipt',
  'financial_posting_batch',
  'inventory_posting',
];
const admissions = [
  'runtime_admission_publication_permit',
  'runtime_admission_publication_revocation',
];
const sourceTables = [
  'postwar_beneficial_rent_source',
  'postwar_beneficial_rent_revocation',
  'postwar_beneficial_rent_publication',
  'postwar_beneficial_rent_publication_revocation',
];
const compact = 'beneficial_rent_compact_scope';
const noLogin = (r) =>
  `exists(select from pg_roles where rolname='${r}' and not(rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))`;
const originalAdmin = (r) =>
  `(select count(*) from pg_auth_members where roleid='${r}'::regrole)=1 and not exists(select from pg_auth_members where member='${r}'::regrole) and exists(select from pg_auth_members where roleid='${r}'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not inherit_option and not set_option) and not pg_has_role('postgres','${r}','SET') and not pg_has_role('postgres','${r}','USAGE') and not has_schema_privilege('${r}','world_v2','CREATE')`;
const catalog = (rels, role, flags) =>
  `(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relkind='r' and not c.relispartition and not c.relhassubclass and c.relname in(${list(rels)}) and c.relowner='${role}'::regrole and ${flags ? 'c.relrowsecurity and c.relforcerowsecurity' : 'not c.relrowsecurity and not c.relforcerowsecurity'})=${rels.length}`;
const noNewRuntime = `exists(select from world_v2.world_head where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and world_version=0 and event_sequence=0)
 and not exists(select from world_v2.world_writer_lease where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1')
 and not exists(select from world_v2.command_submission where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1')
 and not exists(select from world_v2.authoritative_event where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1')
 and not exists(select from world_v2.runtime_read_seat where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1')`;
const baseline = `do $rent_baseline$ begin if session_user<>'postgres' or current_user<>'postgres' or current_setting('role')<>'none'
 or not exists(select from pg_roles where rolname='postgres' and rolcreaterole and rolbypassrls and not rolsuper)
 or not exists(select from pg_roles where oid=10 and rolname='supabase_admin' and rolsuper)
 or exists(select from pg_roles where rolname in(${list(roles)}))
 or not(${noLogin(ad)} and ${originalAdmin(ad)})
 or not(${catalog(forced, 'postgres', true)} and ${catalog(ordinary, 'postgres', false)} and ${catalog(admissions, ad, false)})
 or not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relname='world_writer_lease' and c.relkind='r' and c.relowner='postgres'::regrole and not c.relispartition and not c.relhassubclass)
 then raise exception 'BENEFICIAL_RENT_FRESH_EXACT_BASELINE' using errcode='42501';end if;
 if not(${noNewRuntime}) then raise exception 'BENEFICIAL_RENT_FRESH_H0_REQUIRED' using errcode='55000';end if;end $rent_baseline$;
set local createrole_self_grant='';
${roles.map((r) => `create role ${r} nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;`).join('\n')}
`;
const rolesRestored = `do $rent_restore$ begin if not(${roles.map((r) => `(${noLogin(r)} and ${originalAdmin(r)})`).join(' and ')} and ${originalAdmin(ad)}) then raise exception 'BENEFICIAL_RENT_FRESH_ROLE_RESTORE';end if;end $rent_restore$;\n`;
const fullGrant = `grant select on world_v2.world_head,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to ${own};`;
const update = `grant update(authorization_id)on world_v2.runtime_admission_publication_permit to ${own};`;
const split = `grant select on world_v2.world_head,world_v2.runtime_opening_admission to ${own};
grant ${ad} to postgres with admin false,inherit false,set true granted by postgres;
set local role ${ad};
grant select on ${q(admissions)} to ${own};
${update}
reset role;
revoke ${ad} from postgres granted by postgres;
do $rent_ad_restore$ begin if not(${originalAdmin(ad)}) or not has_table_privilege('${own}','world_v2.runtime_admission_publication_permit','SELECT') or not has_table_privilege('${own}','world_v2.runtime_admission_publication_revocation','SELECT') or not has_column_privilege('${own}','world_v2.runtime_admission_publication_permit','authorization_id','UPDATE') then raise exception 'BENEFICIAL_RENT_ADMISSION_SCOPE_RESTORE';end if;end $rent_ad_restore$;`;
const strip = (
  s,
  envelope = /^(?:\s*--[^\n]*\n)*\s*begin;([\s\S]*)\bcommit;\s*$/i,
) => {
  const m = s.match(envelope);
  if (!m) throw Error('BENEFICIAL_RENT_EXACT_TRANSACTION_REQUIRED');
  return m[1];
};
const one = (s, a, b) => {
  if (s.split(a).length !== 2)
    throw Error('BENEFICIAL_RENT_EXACT_ANCHOR_REQUIRED');
  return s.replace(a, () => b);
};
const nested = (s, sentinel) =>
  strip(
    one(
      s,
      `DO $review_only$ BEGIN RAISE EXCEPTION '${sentinel}'; END $review_only$;\n`,
      '',
    ),
    /^(?:\s*--[^\n]*\n)*\s*begin isolation level read committed;([\s\S]*)\bcommit;\s*$/i,
  );
const denyDirect = (rels, principals) =>
  `not exists(select from pg_class c cross join(values ${principals.map((r) => "('" + r + "')").join(',')}) p(role_name) where c.oid in(${rels.map((t) => "'world_v2." + t + "'::regclass").join(',')}) and (has_table_privilege(p.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_any_column_privilege(p.role_name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))`;
const helpers = [
  'beneficial_rent_compact_canonical_json(jsonb)',
  'read_beneficial_rent_compact_scope(text,text,text,text,text,integer)',
];
const secureCatalog = `(${catalog(sourceTables, own, true)} and ${catalog([compact], 'postgres', true)})
 and ${denyDirect([...sourceTables, compact], [pub, rd, 'anon', 'authenticated', 'service_role'])}
 and ${denyDirect([compact, 'opening_seed_payload_manifest', 'opening_seed_simulation_source'], [own])}
 and ${[own, pub, rd, 'anon', 'authenticated', 'service_role'].flatMap((r) => helpers.map((f) => `not has_function_privilege('${r}','world_v2.${f}','EXECUTE')`)).join(' and ')}
 and not has_schema_privilege('${own}','world_v2','CREATE')
 and has_function_privilege('${pub}','world_v2.register_postwar_beneficial_rent_source(text,text,text)','EXECUTE')
 and not has_function_privilege('${rd}','world_v2.register_postwar_beneficial_rent_source(text,text,text)','EXECUTE')
 and has_function_privilege('${rd}','world_v2.read_postwar_beneficial_rent_paged_current(text,text)','EXECUTE')
 and exists(select from pg_proc p where p.oid='world_v2.register_postwar_beneficial_rent_source(text,text,text)'::regprocedure and p.proowner='${own}'::regrole and p.prosecdef)
 and ${noNewRuntime}`;
export function renderBeneficialRentFreshOwnerReview(
  custody,
  paged,
  scope,
  adapter,
) {
  if (
    sha(custody) !==
      'f5e0eb573d5ab1a28819d56a58d8f6d4c41683639b2001d11bc7bf6e80114da0' ||
    sha(paged) !==
      '8f4c02eb97c7d6b937886e1efbdf1b7e90ec34572bdfcebad79c121e7d66fc7f' ||
    sha(scope) !==
      'f70c4f80253990d5e41421b4aac0c48410d8a2fe0878a3696006f65a4ce2bd3c' ||
    sha(adapter) !==
      '3f7ede04398844a6e9972d362148cf9b4f067a4ee2eb880ed6eccde5bbfdad6d'
  )
    throw Error('BENEFICIAL_RENT_FRESH_EXACT_SOURCE_REQUIRED');
  let original = strip(custody);
  original = one(original, fullGrant, split);
  // The duplicated exact UPDATE statement is now issued by its actual owner.
  original = one(
    original,
    '\n' + update + '\n-- Only the inaccessible definer',
    '\n-- Only the inaccessible definer',
  );
  const schemaOnlyEmpty = `do $rent_empty$ begin if not(${secureCatalog}) or ${[...sourceTables, compact].map((t) => `exists(select from world_v2.${t})`).join(' or ')} then raise exception 'BENEFICIAL_RENT_FRESH_EMPTY_CATALOG_REQUIRED';end if;end $rent_empty$;\n`;
  // PostgreSQL authorizes ALTER/CREATE POLICY after owner transfer through
  // the exact temporary SET+USAGE edge. Restore the original ADMIN-only edge.
  return (
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'BENEFICIAL_RENT_FRESH_OWNER_REVIEW_ONLY_UNBOUND'; END $review_only$;\n" +
    baseline +
    rolesRestored +
    `grant ${own} to postgres with admin false,inherit true,set true granted by postgres;\n` +
    original +
    strip(paged) +
    nested(scope, 'BENEFICIAL_RENT_COMPACT_SCOPE_REVIEW_ONLY_UNBOUND') +
    nested(adapter, 'BENEFICIAL_RENT_CHUNKED_REGISTRAR_REVIEW_ONLY_UNBOUND') +
    schemaOnlyEmpty +
    `revoke ${own} from postgres granted by postgres;\n` +
    rolesRestored +
    `do $rent_final$ begin if not(${secureCatalog}) then raise exception 'BENEFICIAL_RENT_FRESH_FINAL_CATALOG_REQUIRED';end if;end $rent_final$;\nCOMMIT;`
  );
}
