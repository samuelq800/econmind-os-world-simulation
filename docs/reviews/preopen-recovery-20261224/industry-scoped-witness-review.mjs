import { createHash } from 'node:crypto';
import { reviewIndustryFoundationPostflight } from './industry-foundation-postflight-review.mjs';

const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const q = (s) => "'" + s.replaceAll("'", "''") + "'";
const guard = `declare effective name;begin
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 if session_user<>'postgres' or current_setting('role')<>'none' or effective<>'postgres' or current_setting('transaction_read_only')<>'on' then
  raise exception 'INDUSTRY_H0_WITNESS_RESTRICTED_READ_ONLY_ADMIN_REQUIRED' using errcode='42501';
 end if;`;
const definitions = Object.freeze([
  Object.freeze({
    name: 'verify_industry_foundation_empty_h0',
    owner: 'world_v2_industry_source_owner',
    body: `\n${guard}
 perform set_config('econmind.industry_source_world','${world}',true);
 return not exists(select from world_v2.postwar_industry_first_day_source where world_id='${world}')
  and not exists(select from world_v2.postwar_industry_first_day_source_revocation where world_id='${world}')
  and not exists(select from world_v2.postwar_industry_work_publication where world_id='${world}');
end;\n`,
  }),
  Object.freeze({
    name: 'verify_industry_foundation_fence_h0',
    owner: 'world_v2_revocation_fence_owner',
    body: `\n${guard}
 perform set_config('econmind.revocation_fence_world','${world}',true);
 return (select count(*)=1 and coalesce(bool_and(revision=0),false)
  from world_v2.postwar_source_revocation_fence where world_id='${world}');
end;\n`,
  }),
]);
const fn = (d) => 'world_v2.' + d.name + '()';
const witnessDdl = definitions
  .map(
    (d) => `grant create on schema world_v2 to ${d.owner};
create function ${fn(d)} returns boolean language plpgsql stable security definer set search_path=pg_catalog as $$${d.body}$$;
alter function ${fn(d)} owner to ${d.owner};
revoke all on function ${fn(d)} from public;
grant execute on function ${fn(d)} to postgres;
revoke create on schema world_v2 from ${d.owner};`,
  )
  .join('\n');

const exact = `(select count(*) from (values
 ${definitions.map((d) => '(' + [q(fn(d)), q(d.owner), q(sha(d.body))].join(',') + ')').join(',\n ')}
 ) e(sig,owner,sha) join pg_proc p on p.oid=to_regprocedure(e.sig)
 join pg_roles own on own.oid=p.proowner and own.rolname=e.owner
 where p.prosecdef and p.provolatile='s' and p.proconfig=array['search_path=pg_catalog']
 and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=e.sha
 and exists(select from aclexplode(p.proacl) a where a.grantee=to_regrole('postgres') and a.privilege_type='EXECUTE' and not a.is_grantable)
 and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where a.grantee<>p.proowner and (a.grantee is distinct from to_regrole('postgres') or a.privilege_type<>'EXECUTE' or a.is_grantable))
 and not exists(select from pg_roles r where r.rolname in ('anon','authenticated','service_role','world_v2_industry_source_reader','world_v2_industry_source_publisher')
  and has_function_privilege(r.oid,p.oid,'EXECUTE')))`;
const singleWorld = `(select count(*)=1 and coalesce(bool_and(world_id='${world}' and world_version=0 and event_sequence=0),false) from world_v2.world_head)`;

/** Source-only alternative for the restricted native postgres role.
 * The old privileged readback is NOT production authority. The two new
 * functions are review candidates, not installed or granted anywhere.
 * Their scope-only witness must accompany a fresh atomic installation,
 * prior empty catalogs, exact one-world H0 and independent protected receipt.
 * Never call "global tables empty" from a row-security scoped proof. */
export function reviewIndustryScopedWitness(sources) {
  const original = reviewIndustryFoundationPostflight(sources);
  const lines = original.postflight.split('\n');
  const omitted = lines.filter(
    (x) =>
      x.startsWith("'new_business_tables_empty',") ||
      x.startsWith("'fence_seed_exact',"),
  );
  if (omitted.length !== 2)
    throw Error('EXACT_PRIVILEGED_WITNESS_SHAPE_REQUIRED');
  const catalog = lines.filter((x) => !omitted.includes(x)).join('\n');
  const mark = '\n) AS industry_foundation_postflight;';
  if (catalog.split(mark).length !== 2)
    throw Error('EXACT_CATALOG_MARKER_REQUIRED');
  const postflight = catalog.replace(
    mark,
    `,\n'only_world_h0',${singleWorld},
'witness_exact_count',${exact},
'scoped_initial_witness',case when ${exact}=2 and ${singleWorld} then jsonb_build_object(
 'industry_world_scope_empty',world_v2.verify_industry_foundation_empty_h0(),
 'fence_world_scope_revision_zero',world_v2.verify_industry_foundation_fence_h0()) else null end
) AS industry_foundation_postflight;`,
  );
  const reviewSql =
    "BEGIN;\nDO $$BEGIN RAISE EXCEPTION 'REVIEW_ONLY_UNBOUND_INDUSTRY_SCOPED_WITNESS'; END$$;\n" +
    witnessDdl +
    '\nROLLBACK;\n';
  return Object.freeze({
    scope: 'INDUSTRY_FIXED_H0_SCOPE_WITNESS_REVIEW_ONLY',
    sourcePins: original.sourcePins,
    witnessFunctions: Object.freeze(
      definitions.map((d) =>
        Object.freeze({
          signature: fn(d),
          owner: d.owner,
          bodySha256: sha(d.body),
        }),
      ),
    ),
    reviewSql,
    postflight,
    // Pure candidate for synthetic fixture or separately reviewed exact native installer.
    witnessDdl,
    catalogOnlyFieldsRetained: true,
    requiresFreshAtomicInstallReceipt: true,
    requiresFreshFenceDomainAndRoleScope: true,
    scopeOnlyNotGlobalEmpty: true,
    requiresIndependentNativeProtection: true,
    canInstall: false,
    canPublish: false,
    canStart: false,
  });
}
