import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyIndustryOwnerScope } from './industry-owner-ddl-scope-review.mjs';
const names = {
  firstday: 'postwar-industry-first-day-source.sql',
  custody: 'postwar-industry-work-custody.sql',
  publication: 'postwar-industry-work-publication.sql',
  fence: 'postwar-source-revocation-fence.sql',
};
const root = new URL('../../../database/proposals/', import.meta.url);
const src = Object.fromEntries(
  Object.entries(names).map(([k, v]) => [
    k,
    readFileSync(new URL(v, root), 'utf8'),
  ]),
);
const p = 'world_v2_';
const tablesByRole = {
  actor_registry_owner: [
    'world_actor_binding_revocation',
    'world_actor_reader_scope_revocation',
  ],
  admission_owner: [
    'runtime_admission_publication_permit',
    'runtime_admission_publication_revocation',
    'world_command_execution_revocation',
  ],
  beneficial_rent_source_owner: [
    'postwar_beneficial_rent_revocation',
    'postwar_beneficial_rent_publication_revocation',
  ],
  cb_omo_source_owner: [
    'central_bank_omo_adoption',
    'central_bank_omo_revocation',
  ],
  day_one_fx_source_owner: [
    'postwar_day_one_fx_source_revocation',
    'postwar_day_one_fx_quote_revocation',
  ],
  finance_budget_source_owner: [
    'finance_budget_policy_original',
    'finance_budget_capacity_original',
    'finance_budget_policy_revocation',
    'finance_budget_capacity_revocation',
  ],
  industry_source_owner: [
    'postwar_industry_original',
    'postwar_industry_original_revocation',
  ],
  postwar_projection_owner: ['postwar_office_projection_revocation'],
  social_source_owner: [
    'social_operating_source_registration',
    'social_operating_match_publisher',
    'social_operating_source_revocation',
    'social_operating_match_publisher_revocation',
  ],
};
const observed_at = '2026-12-24T18:00:00Z';
function fixture() {
  const roles = Object.keys(tablesByRole).map((x) => p + x);
  const tables = Object.entries(tablesByRole).flatMap(([r, ts]) =>
    ts.map((table) => ({
      table,
      exists: true,
      owner: p + r,
      owner_set: false,
      owner_usage: false,
      trigger: false,
      existing_fence_trigger: false,
    })),
  );
  for (const table of [
    'captain_operating_source_adoption',
    'captain_operating_source_revocation',
    'postwar_narrow_trade_rights_admission',
    'postwar_narrow_trade_rights_revocation',
    'postwar_paged_current_revocation',
    'postwar_industry_first_day_source_revocation',
  ])
    tables.push({
      table,
      exists: false,
      owner: null,
      existing_fence_trigger: false,
    });
  for (const table of [
    'command_queue',
    'command_receipt',
    'command_submission',
    'current_commit_authorization',
    'projection_entitlement',
    'runtime_opening_admission',
    'runtime_read_seat',
    'world_head',
    'world_writer_lease',
  ])
    tables.push({
      table,
      exists: true,
      owner: 'postgres',
      owner_set: true,
      owner_usage: true,
      trigger: true,
      existing_fence_trigger: false,
      select_grantable: true,
      insert_grantable: true,
      command_id_update_grantable: table === 'command_queue' ? true : null,
    });
  const refs = {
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
  };
  return {
    ddl: {
      observed_at,
      read_only: true,
      h0: true,
      identity: {
        session: 'postgres',
        current: 'postgres',
        role: 'none',
        superuser: false,
      },
      schema: { create: true, create_grantable: true, usage: true },
      owner_roles: [
        { owner: 'postgres' },
        ...roles.map((owner) => ({
          owner,
          no_login_non_elevated: true,
          member: true,
          set: false,
          usage: false,
        })),
      ],
      tables,
      indirect_parent_columns: Object.entries(refs).map(
        ([parent, [child, column]]) => ({
          parent,
          child,
          column,
          parent_exists: true,
          existing_policy: false,
          ref_select_grantable: false,
          world_id_select_grantable: false,
        }),
      ),
      fk_columns: [
        ...['world_id', 'registration_ref'].map((column) => ({
          table: 'postwar_industry_original',
          column,
          exists: true,
          references: false,
          references_grantable: false,
        })),
        ...['world_id', 'command_id'].map((column) => ({
          table: 'command_submission',
          column,
          exists: true,
          references: true,
          references_grantable: true,
        })),
        {
          table: 'world_head',
          column: 'world_id',
          exists: true,
          references: true,
          references_grantable: true,
        },
      ],
    },
    edge: {
      observed_at,
      read_only: true,
      h0: true,
      session: 'postgres',
      role: 'none',
      edge_count: 9,
      owner_roles_existing: 9,
      grantor_count: 1,
      membership_edges: roles.map((name) => ({
        name,
        grantor: 'supabase_admin',
        admin_option: true,
        inherit_option: false,
        set_option: false,
      })),
      ddl_candidate_count: 0,
      ddl_candidates: [],
    },
  };
}
test('exact historical scope is classified without granting any authority', () => {
  const { ddl, edge } = fixture();
  const r = classifyIndustryOwnerScope(src, ddl, edge);
  assert.equal(Object.keys(r.existingOwnerScopes).length, 9);
  assert.equal(r.missingExternalDomains.length, 5);
  assert.equal(r.postgresOwnedPrerequisites.length, 9);
  for (const x of [
    'canInstall',
    'canChangePermissions',
    'canPublish',
    'canStart',
  ])
    assert.equal(r[x], false);
  assert.equal(
    Object.isFrozen(r.existingOwnerScopes[p + 'industry_source_owner'][0]),
    true,
  );
});
test('drift in identity, admin/SET, parent, FK or missing domain fails closed', () => {
  const mutations = [
    (f) => (f.edge.membership_edges[0].admin_option = false),
    (f) => (f.edge.membership_edges[0].set_option = true),
    (f) => (f.edge.membership_edges[0].grantor = 'unknown'),
    (f) => f.edge.membership_edges.push(f.edge.membership_edges[0]),
    (f) => f.edge.ddl_candidates.push({ executable: true }),
    (f) => (f.ddl.identity.superuser = true),
    (f) => (f.ddl.tables[0].owner = 'postgres'),
    (f) => (f.ddl.indirect_parent_columns[0].ref_select_grantable = true),
    (f) => (f.ddl.indirect_parent_columns[0].column = 'unexpected'),
    (f) => (f.ddl.fk_columns[0].references = true),
    (f) =>
      (f.ddl.tables.find(
        (t) => t.table === 'command_queue',
      ).command_id_update_grantable = false),
    (f) => (f.ddl.tables.find((t) => t.table === 'world_head').trigger = false),
    (f) =>
      (f.ddl.fk_columns.find(
        (t) => t.table === 'command_submission',
      ).references = false),
    (f) => (f.ddl.tables.find((t) => t.exists === false).exists = true),
  ];
  for (const fn of mutations) {
    const f = fixture();
    fn(f);
    assert.throws(
      () => classifyIndustryOwnerScope(src, f.ddl, f.edge),
      /INDUSTRY_DDL_OWNER_REVIEW_/,
    );
  }
});
