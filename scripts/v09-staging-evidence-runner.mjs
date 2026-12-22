import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  lstat,
  open,
  readFile,
  realpath,
  rename,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { Client } from 'pg';

import {
  readMigrationGitProvenance,
  validateMigrationManifest,
  historicalWorldOnlyMigrations,
} from './migration-policy.mjs';
import {
  V09_STAGING_API_READER_ROLES,
  V09_STAGING_CANDIDATE_0021,
  V09_STAGING_MIGRATION_IDS,
  assertNoLinkedSupabaseProject,
  assertV09StagingMigrationAllowlist,
  assertV09DedicatedStagingExecution,
} from './v09-staging-evidence-policy.mjs';
import { assertV09PostgresTestEnvironment } from './v09-postgres-test-environment.mjs';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const RUN_MARKER_TABLE = 'v09_staging_run_marker';
const SQLSTATE_OBJECT_STATE = '55000';
const ACK_SLEEP_SECONDS = 15;
const ACK_SLEEP_MARKER = 'V09_ACKNOWLEDGEMENT_UNKNOWN';
const CLEANUP_INCOMPLETE = 'CLEANUP_INCOMPLETE';
const CRASH_PROTOCOL_UNAVAILABLE = 'CRASH_PROTOCOL_UNAVAILABLE';
const DURABLE_EVIDENCE_WRITE_FAILED = 'DURABLE_EVIDENCE_WRITE_FAILED';
const LINKED_PROJECT_PATH = path.join(
  repositoryRoot,
  'supabase/.temp/project-ref',
);
const DISPOSABLE_EXECUTION_CONFIRMATION =
  'EXECUTE_DISPOSABLE_V09_POSTGRES_EVIDENCE';
const DISPOSABLE_EVIDENCE_SCOPE = 'DISPOSABLE_LOOPBACK_POSTGRESQL';
const DISPOSABLE_DATABASE = /^econmind_v09(?:_[a-z0-9_]+)?$/u;
const DISPOSABLE_OUTPUT = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/u;
const executeFile = promisify(execFile);

const RUN_MIGRATION_TEARDOWN = Object.freeze([
  Object.freeze({
    // 0019 replaces a check constraint on the 0018 bundle table; dropping
    // that table removes it without a separate cross-version operation.
    constraints: [],
    functions: [],
    migrationId: '0019_world_v2_balanced_candidate_status',
    tables: [],
    triggers: [],
  }),
  Object.freeze({
    constraints: [],
    functions: [],
    migrationId: '0018_world_v2_country_candidate_intake',
    tables: [
      'country_candidate_profile',
      'country_candidate_artifact',
      'country_candidate_bundle',
    ],
    triggers: [
      {
        name: 'country_candidate_profile_immutable',
        table: 'country_candidate_profile',
      },
      {
        name: 'country_candidate_artifact_immutable',
        table: 'country_candidate_artifact',
      },
      {
        name: 'country_candidate_bundle_immutable',
        table: 'country_candidate_bundle',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'validate_narrow_transfer_approval_reference',
        sql: '()',
      },
    ],
    migrationId: '0017_world_v2_narrow_transfer_approval_reference',
    tables: ['narrow_transfer_approval_reference'],
    triggers: [
      {
        name: 'narrow_transfer_approval_reference_scope_is_verified',
        table: 'narrow_transfer_approval_reference',
      },
      {
        name: 'narrow_transfer_approval_reference_is_immutable',
        table: 'narrow_transfer_approval_reference',
      },
      {
        name: 'narrow_transfer_approval_reference_cannot_truncate',
        table: 'narrow_transfer_approval_reference',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'validate_opening_seed_insert',
        sql: '()',
      },
    ],
    migrationId: '0016_world_v2_opening_seed',
    tables: ['opening_seed'],
    triggers: [
      { name: 'opening_seed_is_immutable', table: 'opening_seed' },
      { name: 'opening_seed_insert_is_world_zero_only', table: 'opening_seed' },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'validate_narrow_transfer_proposal_update',
        sql: '()',
      },
    ],
    migrationId: '0015_world_v2_narrow_transfer_approvals',
    tables: ['narrow_transfer_approval_signature', 'narrow_transfer_proposal'],
    triggers: [
      {
        name: 'narrow_transfer_approval_signature_is_immutable',
        table: 'narrow_transfer_approval_signature',
      },
      {
        name: 'narrow_transfer_proposal_update_is_guarded',
        table: 'narrow_transfer_proposal',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [],
    migrationId: '0014_world_v2_current_negotiation_party_membership',
    tables: ['current_negotiation_party_membership'],
    triggers: [],
  }),
  Object.freeze({
    constraints: [],
    functions: [],
    migrationId: '0013_world_v2_read_projection_boundary',
    tables: ['read_projection', 'projection_entitlement'],
    triggers: [],
  }),
  Object.freeze({
    constraints: [],
    functions: [],
    migrationId: '0011_world_v2_current_commit_authorization',
    tables: ['current_commit_authorization'],
    triggers: [],
  }),
  Object.freeze({
    constraints: [
      {
        name: 'command_queue_claim_fencing_is_bound',
        table: 'command_queue',
      },
    ],
    functions: [],
    migrationId: '0010_world_v2_command_claim_fencing',
    tables: [],
    triggers: [],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'validate_authoritative_posting_payload',
        sql: '()',
      },
      {
        argumentCount: 2,
        name: 'validate_financial_posting_payload',
        sql: '(jsonb, world_v2.financial_posting_batch)',
      },
      {
        argumentCount: 2,
        name: 'validate_inventory_posting_payload',
        sql: '(jsonb, world_v2.inventory_posting)',
      },
      { argumentCount: 1, name: 'authoritative_sha256', sql: '(text)' },
      { argumentCount: 1, name: 'canonical_json', sql: '(jsonb)' },
    ],
    migrationId: '0009_world_v2_posting_payload_integrity',
    tables: [],
    triggers: [
      {
        name: 'financial_posting_payload_is_verified',
        table: 'financial_posting_batch',
      },
      {
        name: 'inventory_posting_payload_is_verified',
        table: 'inventory_posting',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'validate_current_materialization_update',
        sql: '()',
      },
      {
        argumentCount: 0,
        name: 'validate_authoritative_posting_evidence',
        sql: '()',
      },
    ],
    migrationId: '0007_world_v2_atomic_transition_facts',
    tables: [
      'current_materialization',
      'authoritative_commit_authorization',
      'financial_posting_batch',
      'inventory_posting',
    ],
    triggers: [
      {
        name: 'current_materialization_update_is_guarded',
        table: 'current_materialization',
      },
      {
        name: 'authoritative_commit_authorization_is_immutable',
        table: 'authoritative_commit_authorization',
      },
      {
        name: 'financial_posting_batch_is_immutable',
        table: 'financial_posting_batch',
      },
      {
        name: 'inventory_posting_is_immutable',
        table: 'inventory_posting',
      },
      {
        name: 'financial_posting_evidence_is_bound',
        table: 'financial_posting_batch',
      },
      {
        name: 'inventory_posting_evidence_is_bound',
        table: 'inventory_posting',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'reject_world_writer_lease_lineage_reset',
        sql: '()',
      },
    ],
    migrationId: '0006_world_v2_writer_lease_lineage_guard',
    tables: [],
    triggers: [
      {
        name: 'world_writer_lease_truncate_is_forbidden',
        table: 'world_writer_lease',
      },
      {
        name: 'world_writer_lease_delete_is_forbidden',
        table: 'world_writer_lease',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 5,
        name: 'assert_world_writer_commit_guard',
        sql: '(text, text, bigint, bigint, timestamptz)',
      },
      {
        argumentCount: 4,
        name: 'acquire_world_writer_lease',
        sql: '(text, text, timestamptz, bigint)',
      },
      {
        argumentCount: 0,
        name: 'validate_world_writer_lease_transition',
        sql: '()',
      },
    ],
    migrationId: '0005_world_v2_writer_lease_fencing',
    tables: ['world_writer_lease'],
    triggers: [
      {
        name: 'world_writer_lease_transition_is_guarded',
        table: 'world_writer_lease',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'reject_event_after_final_receipt',
        sql: '()',
      },
    ],
    migrationId: '0004_world_v2_receipt_event_set_integrity',
    tables: [],
    triggers: [
      {
        name: 'authoritative_event_cannot_extend_final_transition',
        table: 'authoritative_event',
      },
    ],
  }),
  Object.freeze({
    constraints: [
      {
        name: 'authoritative_event_transition_evidence_key',
        table: 'authoritative_event',
      },
      {
        name: 'command_submission_receipt_evidence_key',
        table: 'command_submission',
      },
    ],
    functions: [
      { argumentCount: 0, name: 'validate_outbox_update', sql: '()' },
      {
        argumentCount: 0,
        name: 'validate_consumer_receipt_update',
        sql: '()',
      },
      {
        argumentCount: 0,
        name: 'validate_command_queue_transition',
        sql: '()',
      },
      {
        argumentCount: 0,
        name: 'validate_command_receipt_evidence',
        sql: '()',
      },
    ],
    migrationId: '0003_world_v2_command_receipts_outbox',
    tables: [
      'notification_outbox',
      'event_consumer_receipt',
      'command_receipt',
      'command_queue',
    ],
    triggers: [
      { name: 'outbox_update_is_guarded', table: 'notification_outbox' },
      {
        name: 'consumer_receipt_update_is_guarded',
        table: 'event_consumer_receipt',
      },
      { name: 'command_queue_transition_is_guarded', table: 'command_queue' },
      { name: 'command_receipt_is_immutable', table: 'command_receipt' },
      {
        name: 'command_receipt_evidence_is_bound',
        table: 'command_receipt',
      },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [
      {
        argumentCount: 0,
        name: 'reject_authoritative_history_mutation',
        sql: '()',
      },
    ],
    migrationId: '0002_world_v2_command_event_ledger',
    tables: ['authoritative_event', 'command_submission', 'world_head'],
    triggers: [
      {
        name: 'authoritative_event_is_immutable',
        table: 'authoritative_event',
      },
      { name: 'command_submission_is_immutable', table: 'command_submission' },
    ],
  }),
  Object.freeze({
    constraints: [],
    functions: [],
    migrationId: '0001_world_v2_namespace',
    tables: ['schema_release'],
    triggers: [],
  }),
]);
const RUN_TABLES_REVERSE = Object.freeze([
  ...RUN_MIGRATION_TEARDOWN.flatMap((migration) => migration.tables),
  RUN_MARKER_TABLE,
]);
const RUN_FUNCTIONS_REVERSE = Object.freeze(
  RUN_MIGRATION_TEARDOWN.flatMap((migration) => migration.functions),
);
const RUN_TRIGGERS_REVERSE = Object.freeze(
  RUN_MIGRATION_TEARDOWN.flatMap((migration) => migration.triggers),
);
const RUN_POLICIES = Object.freeze([
  {
    name: 'read_projection_entitled_read',
    table: 'read_projection',
  },
  {
    name: 'projection_entitlement_self_read',
    table: 'projection_entitlement',
  },
  { name: 'v09_staging_owner_world_head', table: 'world_head' },
  { name: 'v09_staging_owner_lease', table: 'world_writer_lease' },
  { name: 'v09_staging_worker_world_head', table: 'world_head' },
  { name: 'v09_staging_worker_lease_select', table: 'world_writer_lease' },
  { name: 'v09_staging_worker_lease_insert', table: 'world_writer_lease' },
  { name: 'v09_staging_worker_lease_update', table: 'world_writer_lease' },
  { name: 'v09_staging_reader_world_head', table: 'world_head' },
  { name: 'v09_staging_reader_lease', table: 'world_writer_lease' },
]);
const API_READER_POLICIES_0020 = Object.freeze([
  {
    name: 'country_candidate_bundle_selected_source_server_read',
    table: 'country_candidate_bundle',
  },
  {
    name: 'country_candidate_artifact_selected_source_server_read',
    table: 'country_candidate_artifact',
  },
]);
const API_READER_POLICIES_0021 = Object.freeze([
  {
    name: 'country_candidate_artifact_selected_full_source_server_read',
    table: 'country_candidate_artifact',
  },
]);

function hasApiReaderMigration(migrationIds) {
  return migrationIds.includes('0020_world_v2_official_country_reader');
}

function runPolicies(migrationIds) {
  return [
    ...RUN_POLICIES,
    ...(hasApiReaderMigration(migrationIds) ? API_READER_POLICIES_0020 : []),
    ...(migrationIds.includes(V09_STAGING_CANDIDATE_0021.migration_id)
      ? API_READER_POLICIES_0021
      : []),
  ];
}

function runRoles(approval, migrationIds) {
  return [
    ...Object.values(approval.roles),
    ...(hasApiReaderMigration(migrationIds)
      ? V09_STAGING_API_READER_ROLES
      : []),
  ];
}

function identifier(value) {
  return `"${value.replaceAll('"', '""')}"`;
}

function failed(message) {
  throw new Error(`V09 dedicated staging runner failed closed: ${message}`);
}

function stagedFailure(stage) {
  const error = new Error(
    `V09 dedicated staging runner failed closed: ${stage}`,
  );
  error.stage = stage;
  return error;
}

function failStage(stage) {
  throw stagedFailure(stage);
}

function errorStage(error, fallback) {
  return error && typeof error === 'object' && typeof error.stage === 'string'
    ? error.stage
    : fallback;
}

function rows(result) {
  return Array.isArray(result?.rows) ? result.rows : [];
}

function asText(value) {
  return value === undefined || value === null ? '' : String(value);
}

function publicEvidence(approval, runId) {
  return {
    commit_acknowledgement: { status: 'NOT_RUN' },
    cleanup: { markerBound: false, status: 'NOT_ATTEMPTED' },
    durable_evidence: { status: 'NOT_ATTEMPTED' },
    marker: {
      namespace: approval.disposable_namespace,
      roles: { ...approval.roles },
      run_id: runId,
      target_fingerprint: approval.target_fingerprint,
    },
    migrations: [],
    secret_redacted: true,
    schema_version: 'V09_STAGING_EVIDENCE-1',
    status: 'RUNNING',
    steps: [],
  };
}

function publicFailure(stage) {
  return {
    commit_acknowledgement: { status: 'NOT_RUN' },
    cleanup: { markerBound: false, status: 'NOT_ATTEMPTED' },
    durable_evidence: { status: 'NOT_ATTEMPTED' },
    failure: { stage },
    migrations: [],
    secret_redacted: true,
    schema_version: 'V09_STAGING_EVIDENCE-1',
    status: 'FAIL_CLOSED',
    steps: [],
  };
}

function redactDurableEvidence(value, key = '') {
  if (
    /(?:connection|credential|password|secret|database[_-]?url|service[_-]?key|anon[_-]?key|publishable[_-]?key)/iu.test(
      key,
    ) ||
    (typeof value === 'string' && /postgres(?:ql)?:\/\//iu.test(value))
  ) {
    return '[REDACTED]';
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redactDurableEvidence(entry));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entryValue]) => [
        entryKey,
        redactDurableEvidence(entryValue, entryKey),
      ]),
    );
  }
  return value;
}

async function safeRemove(pathname) {
  await unlink(pathname).catch((error) => {
    if (!(error && typeof error === 'object' && error.code === 'ENOENT')) {
      throw error;
    }
  });
}

export async function writeV09StagingEvidence({ evidence, evidencePath }) {
  if (
    typeof evidencePath !== 'string' ||
    !path.isAbsolute(evidencePath) ||
    path.resolve(evidencePath) !== evidencePath ||
    path.extname(evidencePath) !== '.json'
  ) {
    failStage(DURABLE_EVIDENCE_WRITE_FAILED);
  }
  const baseName = path.basename(evidencePath);
  const parent = await realpath(path.dirname(evidencePath));
  const destination = path.join(parent, baseName);
  let existing;
  try {
    existing = await lstat(destination);
  } catch (error) {
    if (!(error && typeof error === 'object' && error.code === 'ENOENT')) {
      throw error;
    }
  }
  if (existing) failStage(DURABLE_EVIDENCE_WRITE_FAILED);

  const temporary = path.join(parent, `.${baseName}.${randomUUID()}.tmp`);
  let handle;
  let parentHandle;
  let destinationCreated = false;
  try {
    handle = await open(temporary, 'wx', 0o600);
    const durable = redactDurableEvidence({
      ...evidence,
      durable_evidence: { status: 'PASS' },
    });
    await handle.writeFile(`${JSON.stringify(durable, null, 2)}\n`, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporary, destination);
    destinationCreated = true;
    parentHandle = await open(parent, 'r');
    await parentHandle.sync();
  } catch (error) {
    if (destinationCreated) {
      await safeRemove(destination).catch(() => undefined);
    }
    if (errorStage(error, '') === DURABLE_EVIDENCE_WRITE_FAILED) throw error;
    failStage(DURABLE_EVIDENCE_WRITE_FAILED);
  } finally {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
    if (parentHandle) {
      await parentHandle.close().catch(() => undefined);
    }
    await safeRemove(temporary).catch(() => undefined);
  }
}

async function readLinkedProjectRef() {
  try {
    return (await readFile(LINKED_PROJECT_PATH, 'utf8')).trim();
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function localEvidenceFailure(stage) {
  return {
    commit_acknowledgement: { status: 'NOT_RUN' },
    durable_evidence: { status: 'NOT_ATTEMPTED' },
    evidence_scope: DISPOSABLE_EVIDENCE_SCOPE,
    failure: { stage },
    gate_b_dedicated_staging: 'NOT_RUN',
    judgment: 'FAIL_CLOSED_LOCAL_EVIDENCE_NOT_CREATED',
    migrations: [],
    secret_redacted: true,
    status: 'FAIL_CLOSED',
    steps: [],
  };
}

function disposableInvalid(message) {
  throw new Error(`Unsafe V09 disposable PostgreSQL evidence: ${message}`);
}

function disposableOutputPath(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    !path.isAbsolute(value) ||
    path.resolve(value) !== value ||
    !DISPOSABLE_OUTPUT.test(path.basename(value))
  ) {
    disposableInvalid(
      'V09_DISPOSABLE_EVIDENCE_OUTPUT must be a normalized absolute .json path',
    );
  }
  return value;
}

function assertNoSupabaseCredentialEnvironment(environment) {
  for (const [name, value] of Object.entries(environment)) {
    if (/^(?:VITE_)?SUPABASE_/u.test(name) && value) {
      disposableInvalid(`${name} must be absent from disposable evidence`);
    }
  }
}

/**
 * Local/CI evidence policy. This is intentionally stricter than the generic
 * V09 test environment: a loopback-only target prevents this runner from ever
 * becoming a substitute path to a shared or Supabase PostgreSQL target.
 */
export function assertV09DisposablePostgresEvidenceExecution(
  environment = process.env,
) {
  const testTarget = assertV09PostgresTestEnvironment(environment);
  if (
    environment.V09_DISPOSABLE_EVIDENCE_CONFIRMATION !==
    DISPOSABLE_EXECUTION_CONFIRMATION
  ) {
    disposableInvalid('explicit disposable execution confirmation is required');
  }
  assertNoSupabaseCredentialEnvironment(environment);
  const evidenceOutputPath = disposableOutputPath(
    environment.V09_DISPOSABLE_EVIDENCE_OUTPUT,
  );
  let connection;
  try {
    connection = new URL(testTarget.connectionString);
  } catch {
    disposableInvalid('V09_TEST_DATABASE_URL must be a PostgreSQL URL');
  }
  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) {
    disposableInvalid('V09_TEST_DATABASE_URL must use PostgreSQL');
  }
  if (connection.search !== '' || connection.hash !== '') {
    disposableInvalid(
      'V09_TEST_DATABASE_URL must not contain query or fragment connection overrides',
    );
  }
  if (
    !/^[1-9][0-9]{0,4}$/u.test(connection.port) ||
    Number(connection.port) > 65535
  ) {
    disposableInvalid(
      'V09_TEST_DATABASE_URL must include an explicit numeric PostgreSQL port',
    );
  }
  if (
    !['127.0.0.1', '::1', '[::1]', 'localhost'].includes(connection.hostname)
  ) {
    disposableInvalid('V09_TEST_DATABASE_URL must use a loopback host');
  }
  const databaseName = decodeURIComponent(connection.pathname.slice(1));
  if (!DISPOSABLE_DATABASE.test(databaseName)) {
    disposableInvalid(
      'V09_TEST_DATABASE_URL must name an econmind_v09 disposable database',
    );
  }
  if (connection.username.length === 0) {
    disposableInvalid(
      'V09_TEST_DATABASE_URL must include the disposable admin role',
    );
  }
  if (!/^[a-z_][a-z0-9_]{0,62}$/u.test(connection.username)) {
    disposableInvalid('V09_TEST_DATABASE_URL must use a canonical role name');
  }
  const targetFingerprint = createHash('sha256')
    .update(
      [
        DISPOSABLE_EVIDENCE_SCOPE,
        testTarget.environment,
        testTarget.fingerprint,
        connection.hostname,
        connection.port,
        databaseName,
        connection.username,
      ].join('\n'),
      'utf8',
    )
    .digest('hex');
  return Object.freeze({
    approval: Object.freeze({
      admin_database_role: connection.username,
      disposable_namespace: 'world_v2',
      evidence_output_path: evidenceOutputPath,
      roles: Object.freeze({
        migration_owner: 'v09_staging_migration_owner',
        reader: 'v09_staging_reader',
        worker: 'v09_staging_worker',
      }),
      target_fingerprint: targetFingerprint,
    }),
    connectionString: testTarget.connectionString,
    target: Object.freeze({
      database_name: databaseName,
      host: connection.hostname,
      port: connection.port,
      role: connection.username,
      test_fingerprint: testTarget.fingerprint,
    }),
  });
}

async function immutableRunInput(target) {
  const [{ stdout }, manifest] = await Promise.all([
    executeFile('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot }),
    readFile(path.join(repositoryRoot, 'database/migrations/manifest.json')),
  ]);
  return Object.freeze({
    manifest_sha256: createHash('sha256').update(manifest).digest('hex'),
    repository_commit: stdout.trim(),
    target,
  });
}

function annotateDisposableEvidence(evidence, immutableInput, migrations) {
  const finalStatus = evidence.status === 'PASS' ? 'EVIDENCED' : 'FAIL';
  return {
    ...evidence,
    evidence_scope: DISPOSABLE_EVIDENCE_SCOPE,
    gate_b_dedicated_staging: 'NOT_RUN',
    immutable_input: {
      ...immutableInput,
      migrations: migrations.map((migration) => ({
        artifact_sha256: migration.artifact_sha256,
        migration_id: migration.migration_id,
        source_repo_commit: migration.source_repo_commit,
      })),
    },
    judgment:
      finalStatus === 'EVIDENCED'
        ? 'EVIDENCED_DISPOSABLE_LOCAL_ONLY_NOT_DEDICATED_STAGING'
        : 'FAIL_DISPOSABLE_LOCAL_ONLY_NOT_DEDICATED_STAGING',
    receipt_recovery: {
      required_focused_suite:
        'tests/world-core/v09-atomic-recovery-postgres.test.ts',
      status: 'NOT_RUN',
    },
    transport_tls_staging_equivalence: 'NOT_RUN',
  };
}

async function audited(evidence, id, operation) {
  const entry = { id, status: 'RUNNING' };
  evidence.steps.push(entry);
  try {
    const result = await operation();
    entry.status = 'PASS';
    return result;
  } catch (error) {
    entry.status = 'FAIL';
    throw error;
  }
}

async function command(client, step, text, values = []) {
  return client.execute({ step, text, values });
}

function cleanupDiagnosticCheckpoint(diagnostic, checkpointId, errorKind) {
  if (diagnostic !== undefined) {
    diagnostic.current = { checkpointId, errorKind };
  }
}

function cleanupDiagnosticClient(client, diagnostic) {
  if (diagnostic === undefined) return client;
  return Object.freeze({
    execute({ step, text, values }) {
      cleanupDiagnosticCheckpoint(diagnostic, step, 'SQL');
      return client.execute({ step, text, values });
    },
  });
}

function cleanupAssertRows(
  diagnostic,
  checkpointId,
  result,
  predicate,
  message,
) {
  cleanupDiagnosticCheckpoint(diagnostic, checkpointId, 'ASSERTION');
  assertRows(result, predicate, message);
}

function cleanupFailClosedAssertion(diagnostic, checkpointId) {
  cleanupDiagnosticCheckpoint(diagnostic, checkpointId, 'ASSERTION');
  failStage(CLEANUP_INCOMPLETE);
}

function cleanupDiagnosticSqlState(error) {
  const code =
    error && typeof error === 'object' && typeof error.code === 'string'
      ? error.code.toUpperCase()
      : undefined;
  return code !== undefined && /^[0-9A-Z]{5}$/u.test(code) ? code : null;
}

function recordCleanupDiagnostic(evidence, diagnostic, error) {
  if (diagnostic === undefined) return;
  const sqlstate = cleanupDiagnosticSqlState(error);
  const checkpoint = diagnostic.current ?? {
    checkpointId: 'CLEANUP_UNCLASSIFIED',
    errorKind: 'RUNTIME',
  };
  evidence.cleanup.diagnostic = {
    checkpoint_id: checkpoint.checkpointId,
    error_kind:
      checkpoint.errorKind === 'ASSERTION'
        ? 'ASSERTION'
        : sqlstate === null
          ? 'RUNTIME'
          : 'SQL',
    sqlstate,
    status: 'CAPTURED',
  };
}

export function hasNoExternalDependents([record]) {
  return record?.dependent_count === 0;
}

function assertRows(result, predicate, message) {
  if (!predicate(rows(result))) failed(message);
}

function assertLease(result, fencingToken, acquisitionKind, message) {
  const record = rows(result)[0];
  if (
    asText(record?.fencing_token) !== String(fencingToken) ||
    record?.acquisition_kind !== acquisitionKind
  ) {
    failed(message);
  }
}

function expectedDatabaseFailure(error, expectedMessage) {
  return (
    error &&
    typeof error === 'object' &&
    error.code === SQLSTATE_OBJECT_STATE &&
    asText(error.message).includes(expectedMessage)
  );
}

async function expectRejected(client, step, text, values, expectedMessage) {
  const savepoint = `v09_${step.toLowerCase()}`;
  await command(client, `${step}_SAVEPOINT`, `savepoint ${savepoint}`);
  try {
    await command(client, step, text, values);
  } catch (error) {
    if (!expectedDatabaseFailure(error, expectedMessage)) throw error;
    await command(
      client,
      `${step}_ROLLBACK`,
      `rollback to savepoint ${savepoint}`,
    );
    await command(client, `${step}_RELEASE`, `release savepoint ${savepoint}`);
    return;
  }
  await command(client, `${step}_RELEASE`, `release savepoint ${savepoint}`);
  failed(`${step} unexpectedly succeeded`);
}

export function createPgStagingClient({ connectionString }) {
  // This factory is intentionally called only after policy validation returns.
  const client = new Client({ connectionString });
  let terminalConnectionError;
  client.on('error', (error) => {
    terminalConnectionError ??= error;
  });
  function throwTerminalConnectionError() {
    if (terminalConnectionError !== undefined) {
      throw terminalConnectionError;
    }
  }
  return Object.freeze({
    async connect() {
      await client.connect();
      throwTerminalConnectionError();
    },
    async end() {
      let closeError;
      try {
        await client.end();
      } catch (error) {
        closeError = error;
      }
      throwTerminalConnectionError();
      if (closeError !== undefined) throw closeError;
    },
    async execute({ text, values }) {
      throwTerminalConnectionError();
      const result =
        values.length === 0 ? client.query(text) : client.query(text, values);
      const resolved = await result;
      throwTerminalConnectionError();
      return resolved;
    },
  });
}

async function loadValidatedV09MigrationChain(disposableHistoricalPrefix) {
  const manifest = JSON.parse(
    await readFile(
      path.join(repositoryRoot, 'database/migrations/manifest.json'),
      'utf8',
    ),
  );
  const migrations = Array.isArray(manifest.migrations)
    ? manifest.migrations
    : [];
  const artifacts = new Map();
  for (const migration of migrations) {
    artifacts.set(
      migration.path,
      await readFile(path.join(repositoryRoot, migration.path)),
    );
  }
  const provenance = await readMigrationGitProvenance(
    repositoryRoot,
    migrations,
  );
  const validation = validateMigrationManifest(manifest, artifacts, provenance);
  if (validation.status !== 'PASS') {
    failed('local migration provenance validation failed');
  }
  const historical = disposableHistoricalPrefix
    ? selectV09DisposableHistoricalPrefix(migrations)
    : historicalWorldOnlyMigrations(migrations);
  try {
    assertV09StagingMigrationAllowlist(historical);
  } catch {
    failed(
      'the runner accepts only the exact reviewed 0001–0020 chain or pinned 0021 candidate',
    );
  }
  return historical.map((migration) =>
    Object.freeze({
      artifact_sha256: migration.sha256,
      migration_id: migration.migration_id,
      source_repo_commit: migration.artifact_source_commit,
      sql: artifacts.get(migration.path).toString('utf8'),
    }),
  );
}

/** Full manifest/provenance validation precedes this selector in the loader.
 * historicalWorldOnlyMigrations rejects unknown or changed suffixes first;
 * only its exact known 0023 suffix is outside this historical fault rehearsal.
 * The staging allowlist and cleanup contract remain capped at 0021. */
export function selectV09DisposableHistoricalPrefix(migrations) {
  const historical = historicalWorldOnlyMigrations(migrations);
  const prefix =
    migrations.length === 23 &&
    historical.length === 22 &&
    historical.at(-1).migration_id ===
      '0023_world_v2_production_consumption_posting'
      ? historical.slice(0, -1)
      : historical;
  assertV09StagingMigrationAllowlist(prefix);
  return prefix;
}

export async function loadV09StagingMigrationChain() {
  return loadValidatedV09MigrationChain(false);
}

export async function loadV09DisposableMigrationChain() {
  return loadValidatedV09MigrationChain(true);
}

// Prove the lease gate on its existing schema without the global API-reader
// roles or the later inventory-posting suffix. Validate the complete current
// manifest and every artifact before taking the exact historical prefix.
export async function loadV09DedicatedLeaseMigrationChain() {
  const chain = await loadV09DisposableMigrationChain();
  const boundary = chain.findIndex(
    (entry) => entry.migration_id === '0020_world_v2_official_country_reader',
  );
  if (
    boundary !== 19 ||
    chain[boundary - 1]?.migration_id !==
      '0019_world_v2_balanced_candidate_status'
  )
    failed('dedicated V09 lease migration prefix differs from 0001–0019');
  return chain.slice(0, boundary);
}

async function preflightPristine(client, approval, migrations) {
  const namespace = await command(
    client,
    'PRECHECK_NAMESPACE_ABSENT',
    'select exists(select 1 from pg_namespace where nspname = $1) as exists',
    [approval.disposable_namespace],
  );
  assertRows(
    namespace,
    ([record]) => record?.exists === false,
    'refusing to reuse a pre-existing disposable namespace',
  );
  const roles = await command(
    client,
    'PRECHECK_ROLES_ABSENT',
    'select rolname from pg_roles where rolname = any($1::text[])',
    [
      runRoles(
        approval,
        migrations.map((migration) => migration.migration_id),
      ),
    ],
  );
  assertRows(
    roles,
    (records) => records.length === 0,
    'refusing to reuse pre-existing dedicated staging or API reader roles',
  );
}

async function provisionMarker(client, approval, databaseName, runId) {
  const schema = identifier(approval.disposable_namespace);
  const { migration_owner: owner, reader, worker } = approval.roles;
  for (const role of [owner, worker, reader]) {
    await command(
      client,
      `CREATE_ROLE_${role.toUpperCase()}`,
      `create role ${identifier(role)} nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls`,
    );
    await command(
      client,
      `GRANT_${role.toUpperCase()}_TO_ADMIN`,
      `grant ${identifier(role)} to current_user with inherit true, set true`,
    );
  }
  await command(
    client,
    'CREATE_DISPOSABLE_NAMESPACE',
    `create schema ${schema} authorization ${identifier(owner)}`,
  );
  await command(
    client,
    'GRANT_MIGRATION_OWNER_TEMPORARY_DATABASE_CREATE',
    `grant create on database ${identifier(databaseName)} to ${identifier(owner)}`,
  );
  await command(
    client,
    'SET_MIGRATION_OWNER',
    `set local role ${identifier(owner)}`,
  );
  await command(
    client,
    'CREATE_RUN_MARKER_TABLE',
    `create table ${schema}.${identifier(RUN_MARKER_TABLE)} (
       run_id text primary key,
       target_fingerprint text not null,
       migration_owner text not null,
       worker_role text not null,
       reader_role text not null,
       acknowledgement_state text not null default 'PENDING'
         check (acknowledgement_state in ('PENDING', 'COMMITTED'))
     )`,
  );
  await command(
    client,
    'WRITE_RUN_MARKER',
    `insert into ${schema}.${identifier(RUN_MARKER_TABLE)}
       (run_id, target_fingerprint, migration_owner, worker_role, reader_role)
     values ($1, $2, $3, $4, $5)`,
    [runId, approval.target_fingerprint, owner, worker, reader],
  );
}

async function applyMigrations(
  client,
  approval,
  databaseName,
  migrations,
  evidence,
  permitGlobalReaderRoleDdl,
) {
  const schema = identifier(approval.disposable_namespace);
  const owner = approval.roles.migration_owner;
  for (const migration of migrations) {
    const globalRoleMigration =
      migration.migration_id === '0020_world_v2_official_country_reader';
    if (globalRoleMigration) {
      if (!permitGlobalReaderRoleDdl)
        failed('global API reader role DDL is disposable-only');
      // Only after the pristine-role check, the marked disposable transaction
      // may temporarily use its admin role for 0020's CREATE ROLE statements.
      await command(client, 'RESET_OWNER_FOR_API_ROLE_MIGRATION', 'reset role');
    }
    await command(
      client,
      `APPLY_MIGRATION_${migration.migration_id.toUpperCase()}`,
      migration.sql,
    );
    await command(
      client,
      `RECORD_MIGRATION_${migration.migration_id.toUpperCase()}`,
      `insert into ${schema}.schema_release
         (migration_id, artifact_sha256, source_repo_commit, release_order)
       values ($1, $2, $3, $4)`,
      [
        migration.migration_id,
        migration.artifact_sha256,
        migration.source_repo_commit,
        evidence.migrations.length + 1,
      ],
    );
    evidence.migrations.push(migration.migration_id);
    if (globalRoleMigration) {
      await command(
        client,
        'REASSERT_OWNER_AFTER_API_ROLE_MIGRATION',
        `set local role ${identifier(owner)}`,
      );
    }
    if (migration.migration_id === V09_STAGING_MIGRATION_IDS[0]) {
      await command(
        client,
        'RESET_MIGRATION_OWNER_FOR_DATABASE_REVOKE',
        'reset role',
      );
      await command(
        client,
        'REVOKE_MIGRATION_OWNER_TEMPORARY_DATABASE_CREATE',
        `revoke create on database ${identifier(databaseName)} from ${identifier(owner)}`,
      );
      await command(
        client,
        'REASSERT_MIGRATION_OWNER_AFTER_DATABASE_REVOKE',
        `set local role ${identifier(owner)}`,
      );
    }
  }
}

async function configureOwnershipGrantsAndRls(client, approval) {
  const schema = identifier(approval.disposable_namespace);
  const { migration_owner: owner, reader, worker } = approval.roles;
  await command(
    client,
    'REVOKE_PUBLIC_SCHEMA',
    `revoke all on schema ${schema} from public`,
  );
  await command(
    client,
    'REVOKE_PUBLIC_TABLES',
    `revoke all on all tables in schema ${schema} from public`,
  );
  await command(
    client,
    'REVOKE_PUBLIC_FUNCTIONS',
    `revoke all on all functions in schema ${schema} from public`,
  );
  await command(
    client,
    'GRANT_SCHEMA_USAGE',
    `grant usage on schema ${schema} to ${identifier(worker)}, ${identifier(reader)}`,
  );
  await command(
    client,
    'GRANT_WORKER_LEASE_ACCESS',
    `grant select, insert, update on table ${schema}.world_head, ${schema}.world_writer_lease to ${identifier(worker)}`,
  );
  await command(
    client,
    'GRANT_WORKER_GUARDS',
    `grant execute on function
       ${schema}.acquire_world_writer_lease(text, text, timestamptz, bigint),
       ${schema}.assert_world_writer_commit_guard(text, text, bigint, bigint, timestamptz)
       to ${identifier(worker)}`,
  );
  await command(
    client,
    'GRANT_READER_READ_ONLY',
    `grant select on table ${schema}.world_head, ${schema}.world_writer_lease to ${identifier(reader)}`,
  );
  for (const table of ['world_head', 'world_writer_lease']) {
    await command(
      client,
      `ENABLE_FORCE_RLS_${table.toUpperCase()}`,
      `alter table ${schema}.${identifier(table)} enable row level security;
       alter table ${schema}.${identifier(table)} force row level security`,
    );
  }
  await command(
    client,
    'CREATE_RLS_POLICIES',
    `create policy v09_staging_owner_world_head on ${schema}.world_head
       for all to ${identifier(owner)} using (true) with check (true);
     create policy v09_staging_owner_lease on ${schema}.world_writer_lease
       for all to ${identifier(owner)} using (true) with check (true);
     create policy v09_staging_worker_world_head on ${schema}.world_head
       for all to ${identifier(worker)} using (true) with check (true);
     create policy v09_staging_worker_lease_select on ${schema}.world_writer_lease
       for select to ${identifier(worker)} using (true);
     create policy v09_staging_worker_lease_insert on ${schema}.world_writer_lease
       for insert to ${identifier(worker)} with check (true);
     create policy v09_staging_worker_lease_update on ${schema}.world_writer_lease
       for update to ${identifier(worker)} using (true) with check (true);
     create policy v09_staging_reader_world_head on ${schema}.world_head
       for select to ${identifier(reader)} using (true);
     create policy v09_staging_reader_lease on ${schema}.world_writer_lease
       for select to ${identifier(reader)} using (true)`,
  );
  const matrix = await command(
    client,
    'VERIFY_OWNERSHIP_GRANTS_RLS',
    `select
       n.nspowner::regrole::text as schema_owner,
       bool_and(c.relrowsecurity and c.relforcerowsecurity) as rls_forced,
       has_table_privilege($1, '${approval.disposable_namespace}.world_writer_lease', 'SELECT, INSERT, UPDATE, DELETE') as owner_write,
       has_table_privilege($2, '${approval.disposable_namespace}.world_writer_lease', 'DELETE') as worker_delete,
       has_table_privilege($3, '${approval.disposable_namespace}.world_writer_lease', 'INSERT, UPDATE, DELETE') as reader_write
     from pg_namespace n
     join pg_class c on c.relnamespace = n.oid
    where n.nspname = $4 and c.relname = any(array['world_head', 'world_writer_lease'])
    group by n.nspowner`,
    [owner, worker, reader, approval.disposable_namespace],
  );
  assertRows(
    matrix,
    ([record]) =>
      record?.schema_owner === approval.roles.migration_owner &&
      record?.rls_forced === true &&
      record?.owner_write === true &&
      record?.worker_delete === false &&
      record?.reader_write === false,
    'ownership, grant or RLS matrix does not match the dedicated staging contract',
  );
}

async function withRole(client, role, label, operation) {
  await command(client, `${label}_SET_ROLE`, `set role ${identifier(role)}`);
  try {
    return await operation();
  } finally {
    await command(client, `${label}_RESET_ROLE`, 'reset role');
  }
}

async function verifyRoleBoundaries(client, approval) {
  const table = `${approval.disposable_namespace}.world_writer_lease`;
  const worker = await withRole(
    client,
    approval.roles.worker,
    'VERIFY_WORKER',
    () =>
      command(
        client,
        'VERIFY_WORKER_LEAST_PRIVILEGE',
        `select
           has_table_privilege(current_user, $1, 'INSERT, UPDATE') as can_write,
           has_table_privilege(current_user, $1, 'DELETE') as can_delete,
           row_security_active($1::regclass) as rls_active`,
        [table],
      ),
  );
  assertRows(
    worker,
    ([record]) =>
      record?.can_write === true &&
      record?.can_delete === false &&
      record?.rls_active === true,
    'Worker role is not constrained to its least-privilege lease surface',
  );
  const reader = await withRole(
    client,
    approval.roles.reader,
    'VERIFY_READER',
    () =>
      command(
        client,
        'VERIFY_READER_READ_ONLY',
        `select
           has_table_privilege(current_user, $1, 'SELECT') as can_read,
           has_table_privilege(current_user, $1, 'INSERT, UPDATE, DELETE') as can_write,
           row_security_active($1::regclass) as rls_active`,
        [table],
      ),
  );
  assertRows(
    reader,
    ([record]) =>
      record?.can_read === true &&
      record?.can_write === false &&
      record?.rls_active === true,
    'Reader role is not read-only under the dedicated RLS boundary',
  );
}

async function runLeaseEvidence(client, approval) {
  const schema = identifier(approval.disposable_namespace);
  await command(
    client,
    'SEED_LEASE_WORLDS',
    `insert into ${schema}.world_head (world_id)
     values ('WORLD_STAGING_LEASE'), ('WORLD_STAGING_CRASH_BEFORE'), ('WORLD_STAGING_CRASH_AFTER')`,
  );
  assertLease(
    await command(
      client,
      'LEASE_ACQUIRE',
      `select fencing_token::text as fencing_token, acquisition_kind
         from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
      ['WORLD_STAGING_LEASE', 'WORKER_1', '2026-09-11T00:00:00.000Z', '1000'],
    ),
    1,
    'ACQUIRED',
    'initial lease acquisition did not yield fence 1',
  );
  assertLease(
    await command(
      client,
      'LEASE_RENEW',
      `select fencing_token::text as fencing_token, acquisition_kind
         from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
      ['WORLD_STAGING_LEASE', 'WORKER_1', '2026-09-11T00:00:00.500Z', '1000'],
    ),
    1,
    'RENEWED',
    'lease renewal did not preserve fence 1',
  );
  await expectRejected(
    client,
    'LEASE_ACTIVE_SECOND_WRITER_REJECTED',
    `select * from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
    ['WORLD_STAGING_LEASE', 'WORKER_2', '2026-09-11T00:00:00.750Z', '1000'],
    'WORLD_WRITER_LEASE_HELD',
  );
  await expectRejected(
    client,
    'LEASE_DELETE_REJECTED',
    `delete from ${schema}.world_writer_lease where world_id = $1`,
    ['WORLD_STAGING_LEASE'],
    'DELETE is forbidden',
  );
  await expectRejected(
    client,
    'LEASE_TRUNCATE_REJECTED',
    `truncate ${schema}.world_writer_lease`,
    [],
    'TRUNCATE is forbidden',
  );
  assertLease(
    await command(
      client,
      'LEASE_EXPIRED_TAKEOVER',
      `select fencing_token::text as fencing_token, acquisition_kind
         from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
      ['WORLD_STAGING_LEASE', 'WORKER_2', '2026-09-11T00:00:01.500Z', '1000'],
    ),
    2,
    'TAKEN_OVER',
    'expired lease takeover did not yield fence 2',
  );
  await expectRejected(
    client,
    'LEASE_OLD_FENCE_REJECTED',
    `select * from ${schema}.assert_world_writer_commit_guard($1, $2, $3::bigint, $4::bigint, $5::timestamptz)`,
    ['WORLD_STAGING_LEASE', 'WORKER_1', '1', '0', '2026-09-11T00:00:01.500Z'],
    'WORLD_WRITER_FENCE_STALE',
  );
}

async function createCrashClient(
  clientFactory,
  connectionString,
  approval,
  label,
) {
  const client = await clientFactory({ connectionString });
  try {
    await client.connect();
    const identity = await command(
      client,
      `${label}_VERIFY_CONNECTED_ADMIN`,
      'select current_user as current_user',
    );
    assertRows(
      identity,
      ([record]) => record?.current_user === approval.admin_database_role,
      'crash protocol connection differs from the owner-approved admin role',
    );
    return client;
  } catch (error) {
    await client.end().catch(() => undefined);
    throw error;
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function runCrashBeforeCommit(
  mainClient,
  clientFactory,
  connectionString,
  approval,
  evidence,
) {
  const schema = identifier(approval.disposable_namespace);
  const worker = approval.roles.worker;
  const beforeCommit = await createCrashClient(
    clientFactory,
    connectionString,
    approval,
    'CRASH_BEFORE',
  );
  try {
    await withRole(beforeCommit, worker, 'CRASH_BEFORE', async () => {
      await command(beforeCommit, 'CRASH_BEFORE_BEGIN', 'begin');
      assertLease(
        await command(
          beforeCommit,
          'CRASH_BEFORE_ACQUIRE',
          `select fencing_token::text as fencing_token, acquisition_kind
             from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
          [
            'WORLD_STAGING_CRASH_BEFORE',
            'WORKER_CRASHED',
            '2026-09-11T00:00:00.000Z',
            '1000',
          ],
        ),
        1,
        'ACQUIRED',
        'connection-loss setup did not acquire fence 1',
      );
    });
  } finally {
    // No commit: closing this client is the rollback branch of recovery.
    await beforeCommit.end();
  }
  const rolledBackMarker = await command(
    mainClient,
    'CRASH_BEFORE_RECOVER_EXACT_MARKER',
    `select acknowledgement_state,
            target_fingerprint,
            migration_owner,
            worker_role,
            reader_role
       from ${schema}.${identifier(RUN_MARKER_TABLE)}
      where run_id = $1 for update`,
    [evidence.marker.run_id],
  );
  assertRows(
    rolledBackMarker,
    ([record]) =>
      record?.acknowledgement_state === 'PENDING' &&
      record?.target_fingerprint === approval.target_fingerprint &&
      record?.migration_owner === approval.roles.migration_owner &&
      record?.worker_role === worker &&
      record?.reader_role === approval.roles.reader,
    'pre-commit recovery marker is not the exact rolled-back run',
  );
  await withRole(mainClient, worker, 'CRASH_BEFORE_RECOVERY', async () => {
    assertLease(
      await command(
        mainClient,
        'CRASH_BEFORE_RECOVERY',
        `select fencing_token::text as fencing_token, acquisition_kind
           from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
        [
          'WORLD_STAGING_CRASH_BEFORE',
          'WORKER_RECOVERED',
          '2026-09-11T00:00:00.000Z',
          '1000',
        ],
      ),
      1,
      'ACQUIRED',
      'connection loss before commit did not roll back the lease',
    );
  });
  evidence.commit_acknowledgement.rollback_before_commit = 'PASS';
}

async function waitForPostCommitSleep(recoveryClient, backendPid) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const observation = await command(
      recoveryClient,
      'ACK_OBSERVE_POST_COMMIT_SLEEP',
      `select pid::text as backend_pid,
              state,
              backend_type,
              wait_event_type,
              wait_event,
              query like $2 as matching_ack_sleep
         from pg_stat_activity
        where pid = $1::integer`,
      [backendPid, `%${ACK_SLEEP_MARKER}%`],
    );
    const record = rows(observation)[0];
    if (
      asText(record?.backend_pid) === asText(backendPid) &&
      record?.backend_type === 'client backend' &&
      record?.state === 'active' &&
      record?.wait_event_type === 'Timeout' &&
      record?.wait_event === 'PgSleep' &&
      record?.matching_ack_sleep === true
    ) {
      return;
    }
    await sleep(25);
  }
  failStage(CRASH_PROTOCOL_UNAVAILABLE);
}

async function runCommitAcknowledgementUnknown(
  clientFactory,
  connectionString,
  approval,
  evidence,
) {
  const schema = identifier(approval.disposable_namespace);
  const { migration_owner: owner, worker } = approval.roles;
  let acknowledgementClient;
  let acknowledgementPromise;
  let recoveryClient;
  try {
    acknowledgementClient = await createCrashClient(
      clientFactory,
      connectionString,
      approval,
      'ACK_PRIMARY',
    );
    const backend = await command(
      acknowledgementClient,
      'ACK_PRIMARY_BACKEND_PID',
      'select pg_backend_pid()::text as backend_pid',
    );
    const backendPid = asText(rows(backend)[0]?.backend_pid);
    if (!/^[1-9][0-9]*$/u.test(backendPid)) {
      failStage(CRASH_PROTOCOL_UNAVAILABLE);
    }
    await command(acknowledgementClient, 'ACK_BEGIN', 'begin');
    await command(
      acknowledgementClient,
      'ACK_SET_MIGRATION_OWNER',
      `set local role ${identifier(owner)}`,
    );
    const marker = await command(
      acknowledgementClient,
      'ACK_MARK_COMMIT_INTENT',
      `update ${schema}.${identifier(RUN_MARKER_TABLE)}
          set acknowledgement_state = 'COMMITTED'
        where run_id = $1
          and target_fingerprint = $2
          and migration_owner = $3
        returning acknowledgement_state`,
      [evidence.marker.run_id, approval.target_fingerprint, owner],
    );
    assertRows(
      marker,
      ([record]) => record?.acknowledgement_state === 'COMMITTED',
      'acknowledgement marker did not bind the current disposable run',
    );
    await command(
      acknowledgementClient,
      'ACK_SET_WORKER',
      `set local role ${identifier(worker)}`,
    );
    assertLease(
      await command(
        acknowledgementClient,
        'ACK_ACQUIRE_LEASE',
        `select fencing_token::text as fencing_token, acquisition_kind
           from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
        [
          'WORLD_STAGING_CRASH_AFTER',
          'WORKER_1',
          '2026-09-11T00:00:00.000Z',
          '1000',
        ],
      ),
      1,
      'ACQUIRED',
      'acknowledgement transaction did not acquire fence 1',
    );
    acknowledgementPromise = command(
      acknowledgementClient,
      'ACK_UNKNOWN_COMMIT_AND_SLEEP',
      `commit; /* ${ACK_SLEEP_MARKER} */ select pg_sleep(${ACK_SLEEP_SECONDS})`,
    );
    void acknowledgementPromise.catch(() => undefined);

    recoveryClient = await createCrashClient(
      clientFactory,
      connectionString,
      approval,
      'ACK_RECOVERY',
    );
    await waitForPostCommitSleep(recoveryClient, backendPid);
    const termination = await command(
      recoveryClient,
      'ACK_TERMINATE_EXACT_BACKEND',
      'select pg_terminate_backend($1::integer) as terminated',
      [backendPid],
    );
    assertRows(
      termination,
      ([record]) => record?.terminated === true,
      'exact post-commit backend could not be terminated',
    );
    const acknowledgementLost = await acknowledgementPromise.then(
      () => false,
      () => true,
    );
    if (!acknowledgementLost) failStage(CRASH_PROTOCOL_UNAVAILABLE);

    const recovered = await command(
      recoveryClient,
      'ACK_RECOVER_EXACT_MARKER',
      `select acknowledgement_state,
              target_fingerprint,
              migration_owner,
              worker_role,
              reader_role
         from ${schema}.${identifier(RUN_MARKER_TABLE)}
        where run_id = $1 for update`,
      [evidence.marker.run_id],
    );
    assertRows(
      recovered,
      ([record]) =>
        record?.acknowledgement_state === 'COMMITTED' &&
        record?.target_fingerprint === approval.target_fingerprint &&
        record?.migration_owner === owner &&
        record?.worker_role === worker &&
        record?.reader_role === approval.roles.reader,
      'post-commit recovery marker is not the exact committed run',
    );
    evidence.commit_acknowledgement = {
      outcome: 'COMMITTED_ACKNOWLEDGEMENT_LOST',
      rollback_before_commit:
        evidence.commit_acknowledgement.rollback_before_commit,
      status: 'PASS',
    };
  } catch (error) {
    if (errorStage(error, '') === CRASH_PROTOCOL_UNAVAILABLE) throw error;
    failStage(CRASH_PROTOCOL_UNAVAILABLE);
  } finally {
    if (recoveryClient) {
      await recoveryClient.end().catch(() => undefined);
    }
    if (acknowledgementClient) {
      await acknowledgementClient.end().catch(() => undefined);
    }
    if (acknowledgementPromise) {
      await acknowledgementPromise.catch(() => undefined);
    }
  }
}

async function runCrashProtocol(
  mainClient,
  clientFactory,
  connectionString,
  approval,
  evidence,
) {
  const schema = identifier(approval.disposable_namespace);
  const worker = approval.roles.worker;
  await runCrashBeforeCommit(
    mainClient,
    clientFactory,
    connectionString,
    approval,
    evidence,
  );
  await runCommitAcknowledgementUnknown(
    clientFactory,
    connectionString,
    approval,
    evidence,
  );
  await command(mainClient, 'CRASH_AFTER_BEGIN', 'begin');
  try {
    await withRole(mainClient, worker, 'CRASH_AFTER_HELD', () =>
      expectRejected(
        mainClient,
        'CRASH_AFTER_HELD_REJECTED',
        `select * from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
        [
          'WORLD_STAGING_CRASH_AFTER',
          'WORKER_2',
          '2026-09-11T00:00:00.500Z',
          '1000',
        ],
        'WORLD_WRITER_LEASE_HELD',
      ),
    );
    await withRole(mainClient, worker, 'CRASH_AFTER_TAKEOVER', async () => {
      assertLease(
        await command(
          mainClient,
          'CRASH_AFTER_TAKEOVER',
          `select fencing_token::text as fencing_token, acquisition_kind
             from ${schema}.acquire_world_writer_lease($1, $2, $3::timestamptz, $4::bigint)`,
          [
            'WORLD_STAGING_CRASH_AFTER',
            'WORKER_2',
            '2026-09-11T00:00:01.000Z',
            '1000',
          ],
        ),
        2,
        'TAKEN_OVER',
        'post-commit recovery did not preserve fencing lineage',
      );
    });
    await withRole(mainClient, worker, 'CRASH_AFTER_OLD_FENCE', () =>
      expectRejected(
        mainClient,
        'CRASH_AFTER_OLD_FENCE_REJECTED',
        `select * from ${schema}.assert_world_writer_commit_guard($1, $2, $3::bigint, $4::bigint, $5::timestamptz)`,
        [
          'WORLD_STAGING_CRASH_AFTER',
          'WORKER_1',
          '1',
          '0',
          '2026-09-11T00:00:01.000Z',
        ],
        'WORLD_WRITER_FENCE_STALE',
      ),
    );
  } finally {
    await command(mainClient, 'CRASH_AFTER_ROLLBACK', 'rollback');
  }
}

function cleanupInventoryKey(record) {
  if (typeof record?.inventory_key === 'string') {
    return record.inventory_key;
  }
  return [record?.kind, record?.name, record?.detail, record?.owner]
    .map((value) => asText(value))
    .join('|');
}

export function expectedV09StagingCleanupInventory(
  approval,
  migrationIds = V09_STAGING_MIGRATION_IDS,
) {
  const owner = approval.roles.migration_owner;
  return [
    ...RUN_TABLES_REVERSE.map((name) => `RELATION|${name}|r|${owner}`),
    ...RUN_FUNCTIONS_REVERSE.map(
      ({ argumentCount, name }) => `FUNCTION|${name}|${argumentCount}|${owner}`,
    ),
    ...RUN_TRIGGERS_REVERSE.map(
      ({ name, table }) => `TRIGGER|${name}|${table}|${owner}`,
    ),
    ...runPolicies(migrationIds).map(
      ({ name, table }) => `POLICY|${name}|${table}|${owner}`,
    ),
  ].sort();
}

async function verifyExactRunInventory(
  client,
  approval,
  migrationIds,
  diagnostic,
) {
  const inventory = await command(
    client,
    'CLEANUP_VERIFY_EXACT_ALLOWLIST',
    `select 'RELATION' as kind,
            c.relname as name,
            c.relkind::text as detail,
            pg_get_userbyid(c.relowner) as owner
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1
        and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
     union all
     select 'FUNCTION' as kind,
            p.proname as name,
            p.pronargs::text as detail,
            pg_get_userbyid(p.proowner) as owner
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1
     union all
     select 'TRIGGER' as kind,
            t.tgname as name,
            c.relname as detail,
            pg_get_userbyid(c.relowner) as owner
       from pg_trigger t
       join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1 and not t.tgisinternal
     union all
     select 'POLICY' as kind,
            p.polname as name,
            c.relname as detail,
            pg_get_userbyid(c.relowner) as owner
       from pg_policy p
       join pg_class c on c.oid = p.polrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1`,
    [approval.disposable_namespace],
  );
  const actual = rows(inventory).map(cleanupInventoryKey).sort();
  const expected = expectedV09StagingCleanupInventory(approval, migrationIds);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    cleanupFailClosedAssertion(diagnostic, 'CLEANUP_ASSERT_EXACT_ALLOWLIST');
  }
}

async function verifyNoUnexpectedStandaloneObjects(
  client,
  approval,
  diagnostic,
) {
  const standaloneTypes = await command(
    client,
    'CLEANUP_VERIFY_NO_STANDALONE_TYPES',
    `select t.typname
      from pg_type t
       join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = $1
        and t.typrelid = 0
        and t.typelem = 0`,
    [approval.disposable_namespace],
  );
  if (rows(standaloneTypes).length !== 0) {
    cleanupFailClosedAssertion(
      diagnostic,
      'CLEANUP_ASSERT_NO_STANDALONE_TYPES',
    );
  }
  const operators = await command(
    client,
    'CLEANUP_VERIFY_NO_SCHEMA_OPERATORS',
    `select o.oprname
       from pg_operator o
       join pg_namespace n on n.oid = o.oprnamespace
      where n.nspname = $1`,
    [approval.disposable_namespace],
  );
  if (rows(operators).length !== 0) {
    cleanupFailClosedAssertion(
      diagnostic,
      'CLEANUP_ASSERT_NO_SCHEMA_OPERATORS',
    );
  }
}

async function verifyExactCleanupRoleBoundary(client, approval, diagnostic) {
  const roles = Object.values(approval.roles);
  const attributes = await command(
    client,
    'CLEANUP_VERIFY_EXACT_ROLE_ATTRIBUTES',
    `select rolname,
            rolcanlogin,
            rolsuper,
            rolcreaterole,
            rolcreatedb,
            rolinherit,
            rolreplication,
            rolbypassrls
       from pg_roles
      where rolname = any($1::text[])
      order by rolname`,
    [roles],
  );
  if (
    rows(attributes).length !== roles.length ||
    rows(attributes).some(
      (record) =>
        !roles.includes(record?.rolname) ||
        record?.rolcanlogin !== false ||
        record?.rolsuper !== false ||
        record?.rolcreaterole !== false ||
        record?.rolcreatedb !== false ||
        record?.rolinherit !== false ||
        record?.rolreplication !== false ||
        record?.rolbypassrls !== false,
    )
  ) {
    cleanupFailClosedAssertion(
      diagnostic,
      'CLEANUP_ASSERT_EXACT_ROLE_ATTRIBUTES',
    );
  }
  // PostgreSQL 16+ adds an admin-only grant from the bootstrap superuser
  // (catalog OID 10) when a non-superuser creates a role. The explicit SET
  // grant is a separate catalog row from the run's admin in that case.
  const memberships = await command(
    client,
    'CLEANUP_VERIFY_EXACT_ROLE_MEMBERSHIPS',
    `select granted.rolname as role_name,
            member.rolname as member_name,
            member.rolsuper as member_is_superuser,
            count(*)::integer as total_grants,
            count(*) filter (
              where membership.grantor = case when member.rolsuper then 10::oid else member.oid end
                and not membership.admin_option
                and membership.inherit_option and membership.set_option
            )::integer as explicit_set_grants,
            count(*) filter (
              where membership.grantor = 10::oid and membership.admin_option
                and not membership.inherit_option and not membership.set_option
            )::integer as automatic_admin_grants
       from pg_auth_members membership
       join pg_roles granted on granted.oid = membership.roleid
       join pg_roles member on member.oid = membership.member
      where granted.rolname = any($1::text[])
         or member.rolname = any($1::text[])
      group by granted.rolname, member.rolname, member.rolsuper
      order by granted.rolname, member.rolname`,
    [roles],
  );
  if (
    rows(memberships).length !== roles.length ||
    new Set(rows(memberships).map((record) => record?.role_name)).size !==
      roles.length ||
    rows(memberships).some((record) => {
      const automaticGrants = record?.member_is_superuser === false ? 1 : 0;
      return (
        !roles.includes(record?.role_name) ||
        record?.member_name !== approval.admin_database_role ||
        typeof record.member_is_superuser !== 'boolean' ||
        record.explicit_set_grants !== 1 ||
        record.automatic_admin_grants !== automaticGrants ||
        record.total_grants !== 1 + automaticGrants
      );
    })
  ) {
    cleanupFailClosedAssertion(
      diagnostic,
      'CLEANUP_ASSERT_EXACT_ROLE_MEMBERSHIPS',
    );
  }
}

async function verifyExactApiReaderRoleBoundary(client, diagnostic) {
  const attributes = await command(
    client,
    'CLEANUP_VERIFY_API_READER_ROLE_ATTRIBUTES',
    `select rolname,
            rolcanlogin,
            rolsuper,
            rolcreaterole,
            rolcreatedb,
            rolinherit,
            rolreplication,
            rolbypassrls
       from pg_roles
      where rolname = any($1::text[])
      order by rolname`,
    [V09_STAGING_API_READER_ROLES],
  );
  if (
    rows(attributes).length !== V09_STAGING_API_READER_ROLES.length ||
    rows(attributes).some(
      (record) =>
        !V09_STAGING_API_READER_ROLES.includes(record?.rolname) ||
        record?.rolcanlogin !== false ||
        record?.rolsuper !== false ||
        record?.rolcreaterole !== false ||
        record?.rolcreatedb !== false ||
        record?.rolinherit !== false ||
        record?.rolreplication !== false ||
        record?.rolbypassrls !== false,
    )
  ) {
    cleanupFailClosedAssertion(
      diagnostic,
      'CLEANUP_ASSERT_API_READER_ROLE_ATTRIBUTES',
    );
  }
  const memberships = await command(
    client,
    'CLEANUP_VERIFY_API_READER_MEMBERSHIP',
    `select granted.rolname as role_name, member.rolname as member_name
       from pg_auth_members membership
       join pg_roles granted on granted.oid = membership.roleid
       join pg_roles member on member.oid = membership.member
      where granted.rolname = any($1::text[])
         or member.rolname = any($1::text[])
      order by granted.rolname, member.rolname`,
    [V09_STAGING_API_READER_ROLES],
  );
  if (
    rows(memberships).length !== 1 ||
    rows(memberships)[0]?.role_name !== 'world_v2_api_reader' ||
    rows(memberships)[0]?.member_name !== 'world_v2_api_login'
  ) {
    cleanupFailClosedAssertion(
      diagnostic,
      'CLEANUP_ASSERT_API_READER_MEMBERSHIP',
    );
  }
}

async function verifyNoRoleResidue(client, approval, migrationIds, diagnostic) {
  const residue = await command(
    client,
    'CLEANUP_VERIFY_NO_ROLE_RESIDUE',
    `select role.rolname,
            dependency.classid::regclass::text as class_name,
            dependency.objid::text as object_id,
            dependency.deptype
       from pg_shdepend dependency
       join pg_roles role on role.oid = dependency.refobjid
      where role.rolname = any($1::text[])
      order by role.rolname, class_name, object_id`,
    [runRoles(approval, migrationIds)],
  );
  if (rows(residue).length !== 0) {
    cleanupFailClosedAssertion(diagnostic, 'CLEANUP_ASSERT_NO_ROLE_RESIDUE');
  }
}

async function verifyNoRunResidue(client, approval, migrationIds, diagnostic) {
  const namespace = await command(
    client,
    'CLEANUP_VERIFY_NAMESPACE_ABSENT',
    'select nspname from pg_namespace where nspname = $1',
    [approval.disposable_namespace],
  );
  if (rows(namespace).length !== 0) {
    cleanupFailClosedAssertion(diagnostic, 'CLEANUP_ASSERT_NAMESPACE_ABSENT');
  }
  const roles = await command(
    client,
    'CLEANUP_VERIFY_ROLES_ABSENT',
    'select rolname from pg_roles where rolname = any($1::text[])',
    [runRoles(approval, migrationIds)],
  );
  if (rows(roles).length !== 0) {
    cleanupFailClosedAssertion(diagnostic, 'CLEANUP_ASSERT_ROLES_ABSENT');
  }
}

export async function cleanupMarkedBoundary(
  client,
  approval,
  evidence,
  { captureDiagnostic = false, disposableRoleCleanupAuthorized = false } = {},
) {
  const schema = identifier(approval.disposable_namespace);
  const { migration_owner: owner, reader, worker } = approval.roles;
  const migrationIds = evidence.migrations ?? [];
  const apiReaderCreated = hasApiReaderMigration(migrationIds);
  if (apiReaderCreated && !disposableRoleCleanupAuthorized) {
    evidence.cleanup.status = CLEANUP_INCOMPLETE;
    failStage(CLEANUP_INCOMPLETE);
  }
  const diagnostic = captureDiagnostic ? { current: undefined } : undefined;
  const cleanupClient = cleanupDiagnosticClient(client, diagnostic);
  evidence.cleanup.status = 'RUNNING';
  try {
    const identity = await command(
      cleanupClient,
      'CLEANUP_VERIFY_CONNECTED_ADMIN',
      'select current_user as current_user',
    );
    cleanupAssertRows(
      diagnostic,
      'CLEANUP_ASSERT_CONNECTED_ADMIN',
      identity,
      ([record]) => record?.current_user === approval.admin_database_role,
      'cleanup connection differs from the owner-approved admin role',
    );
    await command(cleanupClient, 'CLEANUP_BEGIN', 'begin');
    await command(
      cleanupClient,
      'CLEANUP_SET_MIGRATION_OWNER',
      `set local role ${identifier(owner)}`,
    );
    const marker = await command(
      cleanupClient,
      'CLEANUP_VERIFY_MARKER',
      `select run_id,
              target_fingerprint,
              migration_owner,
              worker_role,
              reader_role,
              acknowledgement_state
         from ${schema}.${identifier(RUN_MARKER_TABLE)}
        where run_id = $1 for update`,
      [evidence.marker.run_id],
    );
    cleanupAssertRows(
      diagnostic,
      'CLEANUP_ASSERT_MARKER_BOUND',
      marker,
      ([record]) =>
        record?.run_id === evidence.marker.run_id &&
        record?.target_fingerprint === approval.target_fingerprint &&
        record?.migration_owner === owner &&
        record?.worker_role === worker &&
        record?.reader_role === reader &&
        ['PENDING', 'COMMITTED'].includes(record?.acknowledgement_state),
      'cleanup marker does not bind this exact disposable run',
    );
    const ownership = await command(
      cleanupClient,
      'CLEANUP_VERIFY_SCHEMA_OWNERSHIP',
      `with namespace_objects as (
         select c.relowner as object_owner
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = $1
         union all
         select p.proowner as object_owner
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = $1
         union all
         select t.typowner as object_owner
           from pg_type t
           join pg_namespace n on n.oid = t.typnamespace
          where n.nspname = $1
       )
       select n.nspowner::regrole::text as schema_owner,
              bool_and(o.object_owner::regrole::text = $2) as all_objects_owned
         from pg_namespace n
         join namespace_objects o on true
        where n.nspname = $1
        group by n.nspowner`,
      [approval.disposable_namespace, owner],
    );
    cleanupAssertRows(
      diagnostic,
      'CLEANUP_ASSERT_SCHEMA_OWNERSHIP',
      ownership,
      ([record]) =>
        record?.schema_owner === owner && record?.all_objects_owned === true,
      'cleanup refuses a namespace that includes non-run-owned objects',
    );
    await verifyExactRunInventory(
      cleanupClient,
      approval,
      migrationIds,
      diagnostic,
    );
    await verifyNoUnexpectedStandaloneObjects(
      cleanupClient,
      approval,
      diagnostic,
    );
    await verifyExactCleanupRoleBoundary(cleanupClient, approval, diagnostic);
    if (apiReaderCreated)
      await verifyExactApiReaderRoleBoundary(cleanupClient, diagnostic);
    const externalDependents = await command(
      cleanupClient,
      'CLEANUP_VERIFY_NO_EXTERNAL_DEPENDENTS',
      `with run_objects as (
         select 'pg_class'::regclass as class_id, c.oid as object_id
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = $1
         union all
         select 'pg_proc'::regclass as class_id, p.oid as object_id
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = $1
         union all
         select 'pg_type'::regclass as class_id, t.oid as object_id
           from pg_type t
           join pg_namespace n on n.oid = t.typnamespace
          where n.nspname = $1
       ), external_user_dependents as (
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_class c
             on d.classid = 'pg_class'::regclass and c.oid = d.objid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_attrdef default_value
             on d.classid = 'pg_attrdef'::regclass and default_value.oid = d.objid
           join pg_class relation on relation.oid = default_value.adrelid
           join pg_namespace n on n.oid = relation.relnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_policy policy
             on d.classid = 'pg_policy'::regclass and policy.oid = d.objid
           join pg_class relation on relation.oid = policy.polrelid
           join pg_namespace n on n.oid = relation.relnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_proc p
             on d.classid = 'pg_proc'::regclass and p.oid = d.objid
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_type t
             on d.classid = 'pg_type'::regclass and t.oid = d.objid
           join pg_namespace n on n.oid = t.typnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_operator op
             on d.classid = 'pg_operator'::regclass and op.oid = d.objid
           join pg_namespace n on n.oid = op.oprnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_constraint c
             on d.classid = 'pg_constraint'::regclass and c.oid = d.objid
           join pg_class relation on relation.oid = c.conrelid
           join pg_namespace n on n.oid = relation.relnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_rewrite rewrite
             on d.classid = 'pg_rewrite'::regclass and rewrite.oid = d.objid
           join pg_class relation on relation.oid = rewrite.ev_class
           join pg_namespace n on n.oid = relation.relnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
         union
         select distinct n.nspname as namespace
           from pg_depend d
           join run_objects r
             on r.class_id = d.refclassid and r.object_id = d.refobjid
           join pg_trigger trigger
             on d.classid = 'pg_trigger'::regclass and trigger.oid = d.objid
           join pg_class relation on relation.oid = trigger.tgrelid
           join pg_namespace n on n.oid = relation.relnamespace
          where n.nspname <> $1 and n.nspname <> 'information_schema'
            and n.nspname !~ '^pg_'
       )
       select count(*)::integer as dependent_count
         from external_user_dependents`,
      [approval.disposable_namespace],
    );
    cleanupAssertRows(
      diagnostic,
      'CLEANUP_ASSERT_NO_EXTERNAL_DEPENDENTS',
      externalDependents,
      hasNoExternalDependents,
      'cleanup refuses an external dependency outside this run namespace',
    );
    for (const policy of runPolicies(migrationIds).reverse()) {
      await command(
        cleanupClient,
        `CLEANUP_DROP_POLICY_${policy.name.toUpperCase()}`,
        `drop policy ${identifier(policy.name)} on ${schema}.${identifier(policy.table)} restrict`,
      );
    }
    const migrationTeardown = async (migration) => {
      for (const trigger of migration.triggers) {
        await command(
          cleanupClient,
          `CLEANUP_${migration.migrationId.toUpperCase()}_DROP_TRIGGER_${trigger.name.toUpperCase()}`,
          `drop trigger ${identifier(trigger.name)} on ${schema}.${identifier(trigger.table)} restrict`,
        );
      }
      for (const routine of migration.functions) {
        await command(
          cleanupClient,
          `CLEANUP_${migration.migrationId.toUpperCase()}_DROP_FUNCTION_${routine.name.toUpperCase()}`,
          `drop function ${schema}.${identifier(routine.name)}${routine.sql} restrict`,
        );
      }
      for (const table of migration.tables) {
        await command(
          cleanupClient,
          `CLEANUP_${migration.migrationId.toUpperCase()}_DROP_TABLE_${table.toUpperCase()}`,
          `drop table ${schema}.${identifier(table)} restrict`,
        );
      }
      for (const constraint of migration.constraints) {
        await command(
          cleanupClient,
          `CLEANUP_${migration.migrationId.toUpperCase()}_DROP_CONSTRAINT_${constraint.name.toUpperCase()}`,
          `alter table ${schema}.${identifier(constraint.table)} drop constraint ${identifier(constraint.name)} restrict`,
        );
      }
    };
    for (const migration of RUN_MIGRATION_TEARDOWN.slice(0, -1)) {
      await migrationTeardown(migration);
    }
    await command(
      cleanupClient,
      'CLEANUP_RUN_MARKER_DROP_TABLE_RESTRICT',
      `drop table ${schema}.${identifier(RUN_MARKER_TABLE)} restrict`,
    );
    await migrationTeardown(
      RUN_MIGRATION_TEARDOWN[RUN_MIGRATION_TEARDOWN.length - 1],
    );
    await command(
      cleanupClient,
      'CLEANUP_DROP_EXACT_SCHEMA_RESTRICT',
      `drop schema ${schema} restrict`,
    );
    await command(cleanupClient, 'CLEANUP_RESET_ROLE', 'reset role');
    if (apiReaderCreated) {
      await command(
        cleanupClient,
        'CLEANUP_REVOKE_API_READER_FROM_LOGIN',
        'revoke "world_v2_api_reader" from "world_v2_api_login"',
      );
      for (const role of [...V09_STAGING_API_READER_ROLES].reverse()) {
        await command(
          cleanupClient,
          `CLEANUP_DROP_API_ROLE_${role.toUpperCase()}_RESTRICT`,
          `drop role ${identifier(role)}`,
        );
      }
    }
    for (const role of [owner, worker, reader]) {
      await command(
        cleanupClient,
        `CLEANUP_REVOKE_${role.toUpperCase()}_FROM_ADMIN`,
        `revoke ${identifier(role)} from current_user`,
      );
    }
    await verifyNoRoleResidue(
      cleanupClient,
      approval,
      migrationIds,
      diagnostic,
    );
    for (const role of [owner, worker, reader]) {
      // PostgreSQL DROP ROLE has no CASCADE form: outstanding dependencies fail.
      await command(
        cleanupClient,
        `CLEANUP_DROP_ROLE_${role.toUpperCase()}_RESTRICT`,
        `drop role ${identifier(role)}`,
      );
    }
    await verifyNoRunResidue(cleanupClient, approval, migrationIds, diagnostic);
    await command(cleanupClient, 'CLEANUP_COMMIT', 'commit');
    evidence.cleanup.status = 'PASS';
  } catch (error) {
    recordCleanupDiagnostic(evidence, diagnostic, error);
    await command(client, 'CLEANUP_ROLLBACK', 'rollback').catch(
      () => undefined,
    );
    evidence.cleanup.status = CLEANUP_INCOMPLETE;
    failStage(CLEANUP_INCOMPLETE);
  }
}

async function persistDurableEvidence({ approval, evidence, writeEvidence }) {
  try {
    await writeEvidence({
      evidence,
      evidencePath: approval.evidence_output_path,
    });
    evidence.durable_evidence = { status: 'PASS' };
  } catch {
    evidence.durable_evidence = { status: 'FAIL' };
    evidence.status = 'FAIL_CLOSED';
    evidence.failure = { stage: DURABLE_EVIDENCE_WRITE_FAILED };
  }
  return evidence;
}

/**
 * Executes a dedicated, owner-contract-bound evidence run. The caller controls
 * the client factory so unit tests can inject a fake client; the default real
 * factory is invoked only after policy validation has completely passed.
 */
async function runV09AuthorizedPostgresEvidence({
  authorized,
  clientFactory = createPgStagingClient,
  loadLinkedProjectRef = readLinkedProjectRef,
  loadMigrationChain = loadV09StagingMigrationChain,
  runId = randomUUID(),
  writeEvidence = writeV09StagingEvidence,
  annotateEvidence = (evidence) => evidence,
  captureCleanupDiagnostic = false,
  permitGlobalReaderRoleDdl = false,
}) {
  const evidence = publicEvidence(authorized.approval, runId);
  let canRun = true;
  try {
    await audited(evidence, 'LINKED_PROJECT_PRECHECK', async () => {
      assertNoLinkedSupabaseProject(await loadLinkedProjectRef());
    });
  } catch {
    evidence.status = 'FAIL_CLOSED';
    evidence.failure = { stage: 'LINKED_PROJECT_PRECHECK' };
    canRun = false;
  }

  let migrations;
  if (canRun) {
    try {
      migrations = await audited(evidence, 'LOCAL_MANIFEST', async () => {
        const chain = await loadMigrationChain();
        if (
          !permitGlobalReaderRoleDdl &&
          chain.some((migration) =>
            [
              '0020_world_v2_official_country_reader',
              V09_STAGING_CANDIDATE_0021.migration_id,
            ].includes(migration.migration_id),
          )
        )
          failed(
            'dedicated staging has no global API reader role DDL approval',
          );
        return chain;
      });
    } catch {
      evidence.status = 'FAIL_CLOSED';
      evidence.failure = { stage: 'LOCAL_MANIFEST' };
      canRun = false;
    }
  }

  let client;
  let cleanupRequired = false;
  let commitAttempted = false;
  let transactionCommitted = false;
  let transactionOpen = false;
  let markerWritten = false;
  if (canRun) {
    try {
      client = await audited(evidence, 'CREATE_CLIENT', () =>
        clientFactory({ connectionString: authorized.connectionString }),
      );
      await audited(evidence, 'CONNECT', () => client.connect());
      await audited(evidence, 'VERIFY_CONNECTED_ADMIN', async () => {
        const identity = await command(
          client,
          'VERIFY_CONNECTED_ADMIN_ROLE',
          'select current_user as current_user',
        );
        assertRows(
          identity,
          ([record]) =>
            record?.current_user === authorized.approval.admin_database_role,
          'connected database role differs from the owner-approved admin role',
        );
      });
      await audited(evidence, 'PRISTINE_BOUNDARY', () =>
        preflightPristine(client, authorized.approval, migrations),
      );
      await audited(evidence, 'BEGIN_TRANSACTION', async () => {
        await command(client, 'BEGIN_EVIDENCE_TRANSACTION', 'begin');
        transactionOpen = true;
        await command(
          client,
          'SET_LOCK_TIMEOUT',
          "set local lock_timeout = '5s'",
        );
        await command(
          client,
          'SET_STATEMENT_TIMEOUT',
          "set local statement_timeout = '30s'",
        );
      });
      await audited(evidence, 'PROVISION_MARKER', async () => {
        await provisionMarker(
          client,
          authorized.approval,
          authorized.target.database_name,
          runId,
        );
        markerWritten = true;
        evidence.cleanup.markerBound = true;
      });
      await audited(evidence, 'APPLY_MIGRATIONS', () =>
        applyMigrations(
          client,
          authorized.approval,
          authorized.target.database_name,
          migrations,
          evidence,
          permitGlobalReaderRoleDdl,
        ),
      );
      await audited(evidence, 'LEASE_EVIDENCE', () =>
        runLeaseEvidence(client, authorized.approval),
      );
      await audited(evidence, 'OWNERSHIP_GRANTS_RLS', () =>
        configureOwnershipGrantsAndRls(client, authorized.approval),
      );
      await audited(evidence, 'COMMIT_TRANSACTION', async () => {
        commitAttempted = true;
        await command(client, 'COMMIT_EVIDENCE_TRANSACTION', 'commit');
        transactionOpen = false;
        transactionCommitted = true;
        cleanupRequired = markerWritten;
      });
      await audited(evidence, 'ROLE_BOUNDARY_EVIDENCE', () =>
        verifyRoleBoundaries(client, authorized.approval),
      );
      await audited(evidence, 'CRASH_CONNECTION_LOSS', () =>
        runCrashProtocol(
          client,
          clientFactory,
          authorized.connectionString,
          authorized.approval,
          evidence,
        ),
      );
      evidence.status = 'PASS';
    } catch (error) {
      evidence.status = 'FAIL_CLOSED';
      evidence.failure = {
        stage: errorStage(error, evidence.steps.at(-1)?.id ?? 'UNKNOWN'),
      };
      if (client && transactionOpen) {
        const rollbackConfirmed = await command(
          client,
          'ROLLBACK_AFTER_FAILURE',
          'rollback',
        ).then(
          () => true,
          () => false,
        );
        if (markerWritten && !commitAttempted && rollbackConfirmed) {
          evidence.cleanup.status = 'TRANSACTION_ROLLED_BACK';
        }
        if (markerWritten && (!rollbackConfirmed || commitAttempted)) {
          cleanupRequired = true;
        }
      } else if (markerWritten && (transactionCommitted || commitAttempted)) {
        cleanupRequired = true;
      }
    } finally {
      if (client) {
        try {
          await audited(evidence, 'END_PRIMARY_CLIENT', () => client.end());
        } catch {
          evidence.status = 'FAIL_CLOSED';
          evidence.failure = { stage: 'CLIENT_CLOSE' };
        }
      }
      if (cleanupRequired) {
        let cleanupClient;
        try {
          cleanupClient = await audited(evidence, 'CREATE_CLEANUP_CLIENT', () =>
            clientFactory({ connectionString: authorized.connectionString }),
          );
          await audited(evidence, 'CONNECT_CLEANUP_CLIENT', () =>
            cleanupClient.connect(),
          );
          await audited(evidence, 'CLEANUP_MARKED_BOUNDARY', () =>
            cleanupMarkedBoundary(
              cleanupClient,
              authorized.approval,
              evidence,
              {
                captureDiagnostic: captureCleanupDiagnostic,
                disposableRoleCleanupAuthorized: permitGlobalReaderRoleDdl,
              },
            ),
          );
        } catch (error) {
          evidence.status = 'FAIL_CLOSED';
          evidence.failure = {
            stage: errorStage(error, CLEANUP_INCOMPLETE),
          };
        } finally {
          if (cleanupClient) {
            try {
              await audited(evidence, 'END_CLEANUP_CLIENT', () =>
                cleanupClient.end(),
              );
            } catch {
              evidence.status = 'FAIL_CLOSED';
              evidence.failure = { stage: 'CLEANUP_CLIENT_CLOSE' };
            }
          }
        }
      }
    }
  }
  return persistDurableEvidence({
    approval: authorized.approval,
    evidence: annotateEvidence(evidence),
    writeEvidence,
  });
}

/**
 * Dedicated staging wrapper. The reusable executor above receives an already
 * policy-authorized target; this wrapper remains the only staging entry point.
 */
export async function runV09DedicatedStagingEvidence({
  approval,
  clientFactory = createPgStagingClient,
  environment = process.env,
  loadLinkedProjectRef = readLinkedProjectRef,
  leaseOnly = false,
  loadMigrationChain = leaseOnly
    ? loadV09DedicatedLeaseMigrationChain
    : loadV09StagingMigrationChain,
  runId = randomUUID(),
  writeEvidence = writeV09StagingEvidence,
}) {
  let authorized;
  try {
    authorized = assertV09DedicatedStagingExecution(environment, approval, {
      leaseOnly,
    });
  } catch {
    return publicFailure('POLICY_REJECTED');
  }
  return runV09AuthorizedPostgresEvidence({
    authorized,
    clientFactory,
    loadLinkedProjectRef,
    loadMigrationChain,
    runId,
    writeEvidence,
    ...(leaseOnly
      ? {
          annotateEvidence: (evidence) => ({
            ...evidence,
            evidence_scope: 'DEDICATED_STAGING_V09_LEASE_ONLY',
            inventory_suffix_0023: 'NOT_RUN',
          }),
        }
      : {}),
  });
}

/**
 * Runs the same migration, RLS/grant, socket-loss/reconnect and cleanup body
 * against an explicitly confirmed loopback PostgreSQL database. Its durable
 * output is intentionally marked local-only and can never close the dedicated
 * staging Gate B evidence gap.
 */
export async function runV09DisposablePostgresEvidence({
  environment = process.env,
  clientFactory = createPgStagingClient,
  loadLinkedProjectRef = readLinkedProjectRef,
  loadMigrationChain = loadV09DisposableMigrationChain,
  runId = randomUUID(),
  writeEvidence = writeV09StagingEvidence,
} = {}) {
  let authorized;
  try {
    authorized = assertV09DisposablePostgresEvidenceExecution(environment);
  } catch {
    return localEvidenceFailure('POLICY_REJECTED');
  }

  let immutableInput;
  try {
    immutableInput = await immutableRunInput(authorized.target);
  } catch {
    return localEvidenceFailure('IMMUTABLE_INPUT_UNAVAILABLE');
  }
  let resolvedMigrations = [];
  return runV09AuthorizedPostgresEvidence({
    authorized,
    clientFactory,
    loadLinkedProjectRef,
    loadMigrationChain: async () => {
      const migrations = await loadMigrationChain();
      resolvedMigrations = migrations;
      return migrations;
    },
    runId,
    writeEvidence,
    captureCleanupDiagnostic: true,
    permitGlobalReaderRoleDdl: true,
    annotateEvidence: (evidence) =>
      annotateDisposableEvidence(evidence, immutableInput, resolvedMigrations),
  });
}
