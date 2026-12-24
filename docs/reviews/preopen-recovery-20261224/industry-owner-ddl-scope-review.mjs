/** Review-only classification of the fixed industrial DDL owner scope.
 * No SQL generation, role changes, network calls, or install authority.
 * A protected installer must prove fresh catalog and exact restoration itself. */
import { reviewIndustryFoundation } from './industry-foundation-source-review.mjs';
const own = 'world_v2_';
const roles = Object.freeze(
  [
    'actor_registry_owner',
    'admission_owner',
    'beneficial_rent_source_owner',
    'cb_omo_source_owner',
    'day_one_fx_source_owner',
    'finance_budget_source_owner',
    'industry_source_owner',
    'postwar_projection_owner',
    'social_source_owner',
  ].map((n) => own + n),
);
const parents = Object.freeze({
  runtime_admission_publication_permit: 'admission_owner',
  social_operating_source_registration: 'social_source_owner',
  social_operating_match_publisher: 'social_source_owner',
  finance_budget_policy_original: 'finance_budget_source_owner',
  finance_budget_capacity_original: 'finance_budget_source_owner',
  central_bank_omo_adoption: 'cb_omo_source_owner',
});
const parentRefs = Object.freeze({
  runtime_admission_publication_permit: [
    'runtime_admission_publication_revocation',
    'authorization_id',
  ],
  social_operating_source_registration: [
    'social_operating_source_revocation',
    'registration_ref',
  ],
  social_operating_match_publisher: [
    'social_operating_match_publisher_revocation',
    'grant_ref',
  ],
  finance_budget_policy_original: [
    'finance_budget_policy_revocation',
    'policy_ref',
  ],
  finance_budget_capacity_original: [
    'finance_budget_capacity_revocation',
    'capacity_ref',
  ],
  central_bank_omo_adoption: ['central_bank_omo_revocation', 'adoption_ref'],
});
const children = Object.freeze({
  runtime_admission_publication_revocation: 'admission_owner',
  social_operating_source_revocation: 'social_source_owner',
  social_operating_match_publisher_revocation: 'social_source_owner',
  finance_budget_policy_revocation: 'finance_budget_source_owner',
  finance_budget_capacity_revocation: 'finance_budget_source_owner',
  central_bank_omo_revocation: 'cb_omo_source_owner',
  postwar_day_one_fx_source_revocation: 'day_one_fx_source_owner',
  postwar_day_one_fx_quote_revocation: 'day_one_fx_source_owner',
  postwar_beneficial_rent_revocation: 'beneficial_rent_source_owner',
  postwar_beneficial_rent_publication_revocation:
    'beneficial_rent_source_owner',
  postwar_industry_original_revocation: 'industry_source_owner',
  world_command_execution_revocation: 'admission_owner',
  world_actor_binding_revocation: 'actor_registry_owner',
  world_actor_reader_scope_revocation: 'actor_registry_owner',
  postwar_office_projection_revocation: 'postwar_projection_owner',
});
const absent = Object.freeze([
  'captain_operating_source_adoption',
  'captain_operating_source_revocation',
  'postwar_narrow_trade_rights_admission',
  'postwar_narrow_trade_rights_revocation',
  'postwar_paged_current_revocation',
  'postwar_industry_first_day_source_revocation',
]);
const fixedRef = Object.freeze([
  'postwar_industry_original.registration_ref',
  'postwar_industry_original.world_id',
]);
const need = (x, c) => {
  if (!x) throw Error('INDUSTRY_DDL_OWNER_REVIEW_' + c);
};
const exactNames = (a, b) =>
  Array.isArray(a) &&
  a.length === b.length &&
  new Set(a).size === a.length &&
  a.every((n) => b.includes(n));
const freshTime = (x) =>
  typeof x === 'string' && Number.isFinite(Date.parse(x));
const rowMap = (rows, key) => {
  need(Array.isArray(rows), 'CATALOG_ROWS');
  const m = new Map(rows.map((r) => [r?.[key], r]));
  need(
    m.size === rows.length && rows.every((r) => typeof r?.[key] === 'string'),
    'CATALOG_DUPLICATE',
  );
  return m;
};
const freezeDeep = (x) => {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(freezeDeep);
    Object.freeze(x);
  }
  return x;
};
export function classifyIndustryOwnerScope(sources, ddl, edge) {
  const original = reviewIndustryFoundation(sources);
  need(
    ddl?.read_only === true &&
      ddl.h0 === true &&
      ddl.identity?.session === 'postgres' &&
      ddl.identity?.current === 'postgres' &&
      ddl.identity?.role === 'none' &&
      ddl.identity?.superuser === false,
    'DDL_SESSION',
  );
  need(
    edge?.read_only === true &&
      edge.h0 === true &&
      edge.session === 'postgres' &&
      edge.role === 'none',
    'EDGE_SESSION',
  );
  need(
    freshTime(ddl.observed_at) && freshTime(edge.observed_at),
    'OBSERVATION_TIME',
  );
  need(
    edge.edge_count === 9 &&
      edge.owner_roles_existing === 9 &&
      edge.grantor_count === 1 &&
      exactNames(
        edge.membership_edges?.map((r) => r.name),
        roles,
      ),
    'EXACT_EDGE_SET',
  );
  need(
    edge.membership_edges.every(
      (e) =>
        e.grantor === 'supabase_admin' &&
        e.admin_option === true &&
        e.inherit_option === false &&
        e.set_option === false,
    ),
    'ORIGINAL_EDGE_OPTIONS',
  );
  need(
    Array.isArray(edge.ddl_candidates) &&
      edge.ddl_candidate_count === edge.ddl_candidates.length &&
      edge.ddl_candidates.every((e) => e.executable === false),
    'UNREVIEWED_EXISTING_ENTRYPOINT',
  );
  need(
    ddl.schema?.create === true &&
      ddl.schema?.create_grantable === true &&
      ddl.schema?.usage === true,
    'SCHEMA',
  );
  const owners = rowMap(ddl.owner_roles, 'owner');
  need(
    exactNames([...owners.keys()], ['postgres', ...roles]),
    'EXACT_OWNER_SCOPE',
  );
  for (const name of roles) {
    const o = owners.get(name);
    need(
      o.no_login_non_elevated === true &&
        o.member === true &&
        o.set === false &&
        o.usage === false,
      'OWNER_ROLE',
    );
  }
  const tables = rowMap(ddl.tables, 'table'),
    fk = rowMap(
      ddl.fk_columns?.map((x) => ({ ...x, key: x.table + '.' + x.column })),
      'key',
    );
  const postgresTables = [
    'command_queue',
    'command_receipt',
    'command_submission',
    'current_commit_authorization',
    'projection_entitlement',
    'runtime_opening_admission',
    'runtime_read_seat',
    'world_head',
    'world_writer_lease',
  ];
  for (const name of postgresTables) {
    const r = tables.get(name);
    need(
      r?.exists === true &&
        r.owner === 'postgres' &&
        r.owner_set === true &&
        r.owner_usage === true,
      'POSTGRES_TABLE',
    );
  }
  for (const name of [
    'current_commit_authorization',
    'projection_entitlement',
    'runtime_read_seat',
    'world_head',
  ]) {
    const r = tables.get(name);
    need(
      r.trigger === true && r.existing_fence_trigger === false,
      'POSTGRES_TRIGGER_BASELINE',
    );
  }
  for (const name of ['command_queue', 'command_submission'])
    need(tables.get(name).insert_grantable === true, 'POSTGRES_INSERT_SCOPE');
  need(
    tables.get('command_queue').select_grantable === true &&
      tables.get('command_queue').command_id_update_grantable === true,
    'POSTGRES_QUEUE_SCOPE',
  );
  need(
    tables.get('world_head').select_grantable === true,
    'POSTGRES_FENCE_SEED_SCOPE',
  );
  for (const name of [
    'command_submission.command_id',
    'command_submission.world_id',
    'world_head.world_id',
  ]) {
    const r = fk.get(name);
    need(
      r?.exists === true &&
        r.references === true &&
        r.references_grantable === true,
      'POSTGRES_FK',
    );
  }
  const ownerscope = {};
  const add = (r, o) => {
    (ownerscope[own + r] ??= []).push(o);
  };
  for (const [table, r] of Object.entries(parents)) {
    const t = tables.get(table);
    need(
      t?.exists === true &&
        t.owner === own + r &&
        t.owner_set === false &&
        t.owner_usage === false,
      'PARENT_OWNER',
    );
    const p = ddl.indirect_parent_columns?.filter((x) => x.parent === table);
    need(
      p?.length === 1 &&
        p[0].parent_exists === true &&
        p[0].child === parentRefs[table][0] &&
        p[0].column === parentRefs[table][1] &&
        p[0].existing_policy === false &&
        p[0].ref_select_grantable === false &&
        p[0].world_id_select_grantable === false,
      'PARENT_ACL',
    );
    add(r, {
      object: table,
      purpose: 'fixed fence parent reference scope and policies',
      columns: ['world_id', parentRefs[table][1]],
    });
  }
  for (const [table, r] of Object.entries(children)) {
    const t = tables.get(table);
    need(
      t?.exists === true &&
        t.owner === own + r &&
        t.owner_set === false &&
        t.owner_usage === false &&
        t.trigger === false &&
        t.existing_fence_trigger === false,
      'CHILD_OWNER',
    );
    add(r, { object: table, purpose: 'fixed revocation fence trigger' });
  }
  for (const key of fixedRef) {
    const t = fk.get(key);
    need(
      t?.exists === true &&
        t.references === false &&
        t.references_grantable === false,
      'INDUSTRY_REFERENCE',
    );
  }
  const origin = tables.get('postwar_industry_original');
  need(
    origin?.exists === true &&
      origin.owner === own + 'industry_source_owner' &&
      origin.owner_set === false &&
      origin.owner_usage === false,
    'INDUSTRY_ORIGINAL_OWNER',
  );
  add('industry_source_owner', {
    object: 'postwar_industry_original',
    purpose: 'first-day exact existing FK reference',
    columns: ['world_id', 'registration_ref'],
  });
  add('industry_source_owner', {
    object: 'new industry routines and tables',
    purpose: 'fixed new objects ownership and final ACL',
  });
  for (const table of absent) {
    const t = tables.get(table);
    need(
      t?.exists === false &&
        t.owner === null &&
        t.existing_fence_trigger === false,
      'FRESH_DOMAIN_DRIFT',
    );
  }
  need(exactNames(Object.keys(ownerscope), roles), 'EXACT_REQUIRED_OWNER_SET');
  return freezeDeep({
    classification: 'SOURCE_ONLY_EXISTING_ADMIN_EDGE_SCOPE_REVIEW',
    sourcePins: original.sourcePins,
    observedAt: { ddl: ddl.observed_at, edges: edge.observed_at },
    existingOwnerScopes: ownerscope,
    postgresOwnedPrerequisites: postgresTables,
    missingExternalDomains: absent.filter(
      (n) => n !== 'postwar_industry_first_day_source_revocation',
    ),
    requiresNewFixedFenceOwner: true,
    requiresFreshExactDomainAndRoleScope: true,
    requiresFreshProtectedOwnerAuthorization: true,
    requiresExactNoResidualMembershipOrUnreviewedAcl: true,
    requiresAtomicInstallAndRollback: true,
    canInstall: false,
    canChangePermissions: false,
    canPublish: false,
    canStart: false,
  });
}
