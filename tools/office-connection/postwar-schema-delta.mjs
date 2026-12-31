/** Reviewable SQL packaging only. No SQL driver, provider, credential, role
 * enrollment, migration registration or execution switch exists here. */
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const sha = (v) => createHash('sha256').update(v).digest('hex');
const id = /^[a-z][a-z0-9_]*$/u;
const digest = /^[a-f0-9]{64}$/u;
const h0EnrollmentTemplatePath =
  'database/proposals/season1-fixed-h0-enrollment-companion.sql';
const h0EnrollmentTemplateSha256 =
  '111e68b61e1f9a9caf43b28f9f14523f632bed0c43f1174d6ec4bb7afb8e29a9';
// CHUNKED representation, derivatives and preactivation guards belong to
// one separately protected source-import transaction. Even an additive
// fragment cannot be emitted by the ordinary standalone schema packager.
const chunkedProtectedPath =
  /^database\/proposals\/chunked-opening-[a-z0-9-]+\.sql$/u;
const chunkedProtectedAdditionalPaths = new Set([
  'database/proposals/postwar-physical-historical-noninventory-v2.sql',
  'database/proposals/postwar-complete-inventory-historical-reader-v2.sql',
  'database/proposals/postwar-complete-inventory-chunked-reader-v2.sql',
  'database/proposals/postwar-complete-inventory-chunked-capsule-v2.sql',
  'database/proposals/industry-chunked-opening/industry-compact-opening-custody.sql',
  'database/proposals/industry-chunked-opening/industry-chunked-register-adapter.sql',
  'database/proposals/industry-chunked-opening/industry-fresh-catalog-readback-review.sql',
  'database/proposals/central-bank-omo-chunked-opening-header.sql',
  'database/proposals/chunked-opening-office-projection-adapter.template.sql',
  'database/proposals/postwar-day-one-fx-chunked-source-proof.sql',
  'database/proposals/postwar-finance-social-chunked-opening-header.sql',
  'database/proposals/social-prefix-compact-source-bridge.sql',
  'database/proposals/chunked-source-consumer/inventory-index-reader.sql',
  'database/proposals/chunked-source-consumer/legacy-index-readers.sql',
  'database/proposals/chunked-source-consumer/legacy-publication-guard.sql',
]);
const chunkedProtectedSourceSha256 = new Set([
  'cff119d343a4e5ec4b29e18f6238122e9b5dd5b3492283cb5d629bb03a017304',
  'fe8b6f9ec6bec6134b43f9f56264160813ee729dda407b68de663f5e0170c6f4',
  '2345a9a24940f5706d6e5ba421d6259fb7471bb3a1c8390a93e4b733506e3791',
  '0eb06df532ce826d2b1926d40cd9ddac0972526b706663a330a4a4f073d9e0df',
  '8b692226fdb7c2e288fe8d28b3eec4f3dc8a68acead5691c8e3dcb5f0db448e4',
  '5f511eca7a40bd9b08fb5dd042220fc97738e94ebf7479b57084baa02642bfd9',
  '1b5c81a10cb19bf50af1658ef1bf03215b6a928cbaecfceab6de83ac8e6a36e3',
  'cf76bfd24b2a88c9a2a44aaa3b5a0fe3c4d31d1b9d33df25e50716d3a9074134',
  '35eee018869b85bd9308c6df84956578521c5ef637074562f162653928d7d3e0',
  'daf9ff3f6edb973e056dd54d9878c570e18b9564269cb750f23be4f47a729f2b',
  '672a083b3ecdfdf513bf98ea38e645304c0dbb578b59859bd111884c371a9f66',
  'c9978e97dff24cf3fd18fd6a2b35cdb43db66a8759138b967684341c59c71fc2',
  'b9732b1db0afb5436752deaf6db26e518384bc7f986bc4e8802e548107691c3c',
  '1dca44b13627c1dc19204ff024415e47722795ecf63f6d9d691dbf40a352c2db',
  '39498c8463f27f34f568091ee6a9614c14059ee7db3dffecee02bf99613097cc',
  '7aefd6e0c147c681a284c275e9c840e96c243ea5581d60cb3022e8486bfca957',
  '3ec80989c83bdbc7e4415a2a1c8510b60dc9a3f64473f0b0e1cca8349aa1cc34',
  '94d9ccaa46c0c1265321d52ebe00196f77825b16e60819070677cf4ca79ac9fa',
  '4daf444b6f280eacccad0569a1a7e38e1c60ea91c4f269dac4d7cc12faf6b8df',
  'df8af432b87d3fccc40727123dd4db0332c663f24f88ee03b9156b7289f80132',
  '8992f7b93e9023c7af34c9a402c693222d4311d7be4e41d5b7f3109f6aacf5b7',
]);

// Season 1 start/continuous Clock is a separate protected family. It must
// never appear in the ordinary, explicitly non-Clock schema packaging path,
// including when the exact approved source bytes are mislabeled or moved.
const protectedContinuousClockPaths = new Set([
  'database/proposals/continuous-owner/register-domain-families-review.sql',
  'database/proposals/continuous-owner/social-day-zero-source-scope-review.sql',
  'database/proposals/continuous-owner/rent-source-scope-review.sql',
  'database/proposals/season1-runtime-clock-start.sql',
  'database/proposals/season1-runtime-clock-continuous.sql',
  'database/proposals/continuous-owner/industry-due-publication-link.sql',
  'database/proposals/continuous-owner/industry-schedule-registration.sql',
  'database/proposals/continuous-owner/industry-wage-due-source-review.sql',
  'database/proposals/continuous-owner/industry-wage-schedule-capture-review.sql',
  'database/proposals/continuous-owner/industry-wage-drain-review.sql',
  'database/proposals/continuous-owner/industry-wage-coverage-verifier-review.sql',
  'database/proposals/continuous-owner/industry-wage-owner-bridge-review.sql',
  'database/proposals/continuous-owner/industry-work-scope-bridge-review.sql',
  'database/proposals/continuous-owner/social-match-day-zero-capture-review.sql',
  'database/proposals/continuous-owner/social-match-day-zero-drain-review.sql',
  'database/proposals/continuous-owner/social-match-day-zero-owner-link-review.sql',
  'database/proposals/continuous-owner/social-match-day-zero-publication-link-review.sql',
  'database/proposals/continuous-owner/continuous-due-before-clock-review.sql',
  'database/proposals/continuous-owner/continuous-daily-scheduled-evidence-review.sql',
  'database/proposals/continuous-owner/continuous-beneficial-rent-due-original-review.sql',
  'database/proposals/continuous-owner/preopen-bridge.sql',
  'database/proposals/continuous-owner/registered-continuous-owner.sql',
  'database/proposals/continuous-owner/registered-domain-coverage.sql',
  'database/proposals/continuous-owner/registered-due-receipt.sql',
  'database/proposals/continuous-owner/registered-host-attestation.sql',
]);
const protectedContinuousClockSourceSha256 = new Set([
  // Preserve exact-byte exclusions for revised WAGE and DAILY source-only candidates.
  'b9bb5ec9184f40580f4f3f673d8f791c0e6c0180af4ad58eae4518791f6a7acb',
  'b01a6f2038132dfb20508e10bbd12c038110fcdbd5d4959ad25b7ca3bca73146',
  // Rent registration replay and exact causal event checks. Retain previous pins.
  '6f6d572b67133a0cfda2a0c6c3c6c76558f1bd7bddaa2f4a27722997c8cd946c',
  'c5ae9b61b4d36f726bd89b49d964cf34f241e6ab651ff1d07e6aabe8567e43b3',
  // Keep both Rent originals outside generic packaging.
  'c99c721d7c98c9acf51e4da2b762569a7c4f0959c6ca75599a29970de54837e2',
  // Protect the reviewed registration, Social and Rent candidates even
  // before installation, plus revised E01. Retain the previous E01 pin.
  'c2ad6c0a8b34dbca40725b05cae3990ad24977e274789f08a9e6a98b17ebea2a',
  'acfceccf817e147078ad1e25fdf334ac408bc83bcab12f60780918ebaffea053',
  '1aed3789f01b5b314d00e7c2cf420f332f0af95709e072710f798fed2c3606ec',
  'b2dccabfa156fcda458d598e7f1a32142b3f79c94c38e7132f45008bbf108f41',
  // Preserve protection for the exact revised Daily causal-event evidence.
  '8acdeb30aaddc85f9d6ef8b9391e98c6d3c23f1396c13dd9ae3738d0142c8af6',
  '1805249e6a3abe0aa06849d2a5e02e3d121b890c4eeb3fc6d74eeac1003ac477',
  'a7824c5932ba3001e7bb6b4682c628a943be273bcc8e74961a97d4a6c73279f6',
  '2615bcd40c8435a8c4b03eb4a61ff58a5a925efca4da70b1bcfa5b1611034cd7',
  '713b0154156fe09d7d02059b1043eadc08cda98e917e259b18b3ede1f014518d',
  '24797efb935bb623a7a2f57b0b7ba6562f70b8008c63dd2bf979e0c69a7b5438',
  '2acd0ac53399e3cf5eb274bad70e925e8461db0586d88e32316af1f76fa5d19d',
  '31769743a9307448e937e546b8a27a34a4c3bbfd23138d721b531a62512d12c0',
  '166bb277376403601b4f2589f3cf6e869aaa24bb40360ff4acfd51c53f06beb6',
  '0769c5f4526612b49a39a5d9e5e850e9714b5c20c5180a2465f81c1a1a233015',
  '84ad9ed72028e94e6a4dd6647fd96ff88c0efe329023f9d5d8f1a8e287f47335',
  '9747d59825cbe654d0772faf900d4b55f335c3bdb08c8619e44148eb9a16ae70',
  '5a7b1bbe0246f0eb9b19e0997e934639b38f2d0e70668dca610791cd4b6ba531',
  'ffdc790176d2c264bbe8444c56c0141302cda43b82b76680f344337c77453187',
  'c3bf49cb6e3bdc2e097e47fae4c553c42fcc661429a7d85dab74f876fdc8cf25',
  '95358a171315b3eeec466e536b31b8118cffb8e420f1762b99155155e1d65cb9',
  '6fe70608f995f6ffa510bbb3ace0fdd6e18dba5822297566a8faab29e7e9b25a',
  '6e1b55e91d7ecf607fd70057c59aea78482d84b0752e0e653d32ce03092475e4',
  '9622e6be4c140c57eeae50f99d49c8b59dec324b2ba8de286f6c6032c762aaf1',
  // Protect revised Social exact causal event evidence; retain earlier pin.
  'b1cd7144840de336bab519d545568fbf34d30a26a83fc84e37a835ff647b0cdb',
  // Retain prior exclusions and protect the posting visibility review.
  '01561374ba4994da8bb2e705594f5bc2070ea00def84913387564b2267390025',
  'ccfba488133628a402da093c8ff7435732c61eabf55895e3e13826bacb67009e',
  '17ad759c152cd245cc977a82e2fc7ff5ad430d69cb21c20e102ce056324521fa',
  '98869ddb1ea7d38c51aed66b92c59c4a97a59fcdc9ca3f4d2ef866d842078509',
  '2bd37233723a5d9d28f2ea5d482848fdc2683965023cbe192cf0d6d0f9f16b63',
  '6211c487f78fb2b4b5831cd201b46a686a446be77fa1476e8f4cbf749dfcc298',
  'a0bc3ca29f8f2b37a66b1c3056493bdeacb7795d1de762f9dc778de5a8023155',
  'a856efdb0b7fa0f7d709b6de80df4fa67e1247c4ec03551fd600ecb7297410fb',
]);

const forbidden =
  /\bdrop\b|\bdisable\s+(?:row\s+level\s+security|trigger)\b|\brow_security\s*(?:=|to)\s*off\b|\b(?:vacuum|reindex|alter\s+system|create\s+(?:database|tablespace)|prepare\s+transaction)\b|\bcreate\s+(?:unique\s+)?index\s+concurrently\b|\bcreate\s+(?:user|role)[^;\n]*\blogin\b|\bpassword\b|\\!/iu;
// One fixed, non-destructive CHECK extension for the existing shared
// derived-page table. All four prior office values remain valid. This exact
// adjacent replacement is packaged atomically; no general DROP exemption and
// no publication/approval is conferred by recognizing its source text.
const tradeCurrentOfficeCheckExtension =
  /alter\s+table\s+world_v2\.postwar_paged_current_document\s+drop\s+constraint\s+postwar_paged_current_document_office_id_check\s*;\s*alter\s+table\s+world_v2\.postwar_paged_current_document\s+add\s+constraint\s+postwar_paged_current_document_office_id_check\s+check\s*\(\s*office_id\s+in\s*\(\s*'FINANCE'\s*,\s*'CENTRAL_BANK'\s*,\s*'SOCIAL'\s*,\s*'CAPTAIN'\s*,\s*'TRADE'\s*\)\s*\)\s*;/giu;
// One reviewed existing-registry key replacement. The complete SQL bytes are
// pinned so its owner/RLS/column/function/history guards cannot be omitted or
// changed while retaining this narrow transaction-classification exception.
const waterGrantScopeUpgradeSha256 =
  '6f4dec7dbf60001e3c1953e326ce71e97d876b32c30e9e32c5100ccc486aa360';
const waterGrantScopeKeyReplacement =
  /alter\s+table\s+world_v2\.postwar_industry_water_grant_publication\s+drop\s+constraint\s+postwar_industry_water_grant_publication_pkey\s*;\s*alter\s+table\s+world_v2\.postwar_industry_water_grant_publication\s+add\s+constraint\s+postwar_industry_water_grant_publication_pkey\s+primary\s+key\s*\(\s*world_id\s*,\s*schedule_command_id\s*\)\s*;/giu;
// Compact rent source, protected registration and derived frontier are
// separately reviewed components; none is a standalone ordinary migration.
const protectedRentSourcePath =
  /^database\/proposals\/beneficial-rent-(?:compact-[a-z0-9-]+|paid-frontier-verification)\.sql$/u;
const protectedRentSourceSha256 = new Set([
  'f5e846282d89068edecc1769b55ddc4bfbcddd8830f40897da7e5f6a5def5ed3',
  '3a4b219e86768915558a98522c25f0b9f7fa0ff6f3cdfd416cc3ac048b02a7aa',
  '76b01343d29ca44ca818f9dab04672befb0a336b4d99471032e9f2b11a5ecfc7',
  '688191c95b8a20c5841afb9c1913fab35df832f3e193ebce3e4dc66bca52dd24',
]);
/** Conservative fixed-source classification, not a general SQL parser. Unknown
 * transaction shapes or unsafe commands stop packaging for explicit review. */
export function classifyDeltaTransaction(bytes) {
  const sql = bytes.toString('utf8');
  if (protectedRentSourceSha256.has(sha(bytes)))
    throw Error('CONTINUOUS_RENT_REQUIRES_PROTECTED_SOURCE_INSTALLER');
  if (!Buffer.from(sql, 'utf8').equals(bytes) || sql.includes('\0'))
    throw Error('VALID_UTF8_SQL_REQUIRED');
  if (sha(bytes) === h0EnrollmentTemplateSha256)
    throw Error('H0_ENROLLMENT_COMPANION_REQUIRES_PROTECTED_INSTALLER');
  if (protectedContinuousClockSourceSha256.has(sha(bytes)))
    throw Error('CLOCK_PROPOSAL_REQUIRES_PROTECTED_CONTINUOUS_INSTALLER');
  if (chunkedProtectedSourceSha256.has(sha(bytes)))
    throw Error('CHUNKED_OPENING_REQUIRES_PROTECTED_SOURCE_INSTALLER');
  const classified =
    sha(bytes) === waterGrantScopeUpgradeSha256
      ? sql.replace(waterGrantScopeKeyReplacement, '')
      : sql;
  if (forbidden.test(classified.replace(tradeCurrentOfficeCheckExtension, '')))
    throw Error('DESTRUCTIVE_CREDENTIAL_OR_NONTRANSACTIONAL_SQL_DENIED');
  const outer = sql
    .replace(/(\$[a-z_0-9]*\$)[\s\S]*?\1/giu, ' ')
    .replace(/\/\*[\s\S]*?\*\//gu, ' ')
    .replace(/--[^\n]*/gu, ' ')
    .trim();
  const begin = [...outer.matchAll(/\bbegin\s*;/giu)].length;
  const commit = [...outer.matchAll(/\bcommit\s*;/giu)].length;
  if (/\b(?:rollback|savepoint|start\s+transaction|abort)\b/iu.test(outer))
    throw Error('UNSUPPORTED_TRANSACTION_CONTROL_REQUIRES_REVIEW');
  if (
    begin === 1 &&
    commit === 1 &&
    /^begin\s*;/iu.test(outer) &&
    /commit\s*;$/iu.test(outer)
  )
    return { sourceEnvelope: 'SOURCE_BEGIN_COMMIT', wrapped: false, bytes };
  if (begin || commit) throw Error('UNSUPPORTED_TRANSACTION_ENVELOPE');
  return {
    sourceEnvelope: 'WRAPPED_SINGLE_TRANSACTION',
    wrapped: true,
    bytes: Buffer.from('begin;\n' + sql + '\ncommit;\n'),
  };
}

/** Pure unapproved plan. Only preparePostwarSchemaDelta performs immutable Git
 * validation through the existing companion candidate/catalog tools. */
export function createUnapprovedSchemaDeltaPlan(candidate, sources) {
  const { manifest, pins } = candidate;
  if (
    !/^[a-f0-9]{40}$/u.test(pins.sourceCommit ?? '') ||
    /^0+$/u.test(pins.sourceCommit) ||
    pins.installationAllowed !== false ||
    manifest.production_publisher !== 'main-site-release-chain'
  )
    throw Error('EXPLICIT_UNAPPROVED_IMMUTABLE_SOURCE_REQUIRED');
  const all = pins.proposals;
  const selected = all.filter(
    (p) =>
      p.id !== 'isolated-world-clock' && !p.disposition.startsWith('EXCLUDED_'),
  );
  if (selected.some((p) => protectedRentSourcePath.test(p.path)))
    throw Error('CONTINUOUS_RENT_REQUIRES_PROTECTED_SOURCE_INSTALLER');
  const selectedIds = new Set(selected.map((p) => p.id));
  if (selectedIds.size !== selected.length) throw Error('DUPLICATE_PROPOSAL');
  const baseline = new Set(manifest.migrations.map((m) => m.migration_id));
  const seen = new Set(),
    functions = new Map(),
    chunks = [];
  for (const p of selected) {
    if (protectedContinuousClockPaths.has(p.path))
      throw Error('CLOCK_PROPOSAL_REQUIRES_PROTECTED_CONTINUOUS_INSTALLER');
    if (p.path === h0EnrollmentTemplatePath)
      throw Error('H0_ENROLLMENT_COMPANION_REQUIRES_PROTECTED_INSTALLER');
    if (
      chunkedProtectedPath.test(p.path) ||
      chunkedProtectedAdditionalPaths.has(p.path)
    )
      throw Error('CHUNKED_OPENING_REQUIRES_PROTECTED_SOURCE_INSTALLER');
    if (
      !id.test(p.id.replaceAll('-', '_')) ||
      p.path !== `database/proposals/${p.id}.sql` ||
      p.dependencies.some((d) => !selectedIds.has(d) || !seen.has(d)) ||
      p.baselineDependencies.some((d) => !baseline.has(d))
    )
      throw Error('DEPENDENCY_ORDER_OR_BASELINE_REQUIRED');
    const bytes = sources.get(p.path);
    if (
      !Buffer.isBuffer(bytes) ||
      !digest.test(p.sha256) ||
      sha(bytes) !== p.sha256
    )
      throw Error('SOURCE_ARTIFACT_HASH_DIFFERS');
    const transaction = classifyDeltaTransaction(bytes);
    const sequence = String(chunks.length + 1).padStart(2, '0');
    const entry = {
      id: p.id,
      disposition: p.disposition,
      dependencies: p.dependencies,
      sourceRoleDeps: p.sourceRoleDeps ?? {},
      baselineDependencies: p.baselineDependencies,
      sourcePath: p.path,
      sourceSha256: p.sha256,
      sourceBytes: bytes.length,
      packagedSourcePath: `source/${sequence}-${p.id}.sql`,
      transactionPath: `transactions/${sequence}-${p.id}.sql`,
      transactionSha256: sha(transaction.bytes),
      transactionBytes: transaction.bytes.length,
      transactionEnvelope: transaction.sourceEnvelope,
      nonTransactionalParts: [],
      executionAllowed: false,
      preconditions: {
        relationsMustBeAbsent: p.createdRelations,
        rolesMustBeAbsent: p.createdRoles,
        existingObjectDisposition:
          'CONFLICT_STOP_NO_IF_NOT_EXISTS_OR_OBJECT_REUSE',
        reusedRoles: p.reusedRoles.map((role) => ({
          role,
          attributes: [
            'NOLOGIN',
            'NOSUPERUSER',
            'NOBYPASSRLS',
            'NOCREATEDB',
            'NOCREATEROLE',
            'NOREPLICATION',
          ],
          enrollmentApproved: false,
        })),
        functions: p.definedFunctions.map((name) => ({
          name,
          predecessorProposal: functions.get(name) ?? null,
          expectedDefinitionSha256: null,
          requirement: functions.has(name)
            ? 'VERIFY_EXACT_REVIEWED_PREDECESSOR_BEFORE_REPLACE_OR_RENAME'
            : 'ABSENT_OR_EXPLICIT_BASELINE_OVERRIDE_REVIEW_REQUIRED',
        })),
        renamedFunctionTargets: p.renamedFunctions ?? [],
        observed: false,
      },
      recovery: {
        beforeCommit: 'ROLLBACK_CURRENT_OPEN_TRANSACTION_ONLY_IF_OUTCOME_KNOWN',
        afterCommit: 'RETAIN_PREVIOUS_COMMITTED_CHUNKS_FORWARD_FIX_ONLY',
        uncertainCommit:
          'UNKNOWN_STOP_NO_RETRY_VERIFY_CATALOG_AND_RELEASE_LEDGER',
        automaticRollback: false,
        destructiveRollback: false,
      },
    };
    chunks.push({ entry, source: bytes, transaction: transaction.bytes });
    seen.add(p.id);
    for (const name of p.definedFunctions) functions.set(name, p.id);
  }
  return {
    chunks,
    manifest: {
      schemaVersion: 'postwar-schema-delta-review-package-v1',
      classification: 'UNAPPROVED_SOURCE_ONLY_SCHEMA_DELTA_NOT_INSTALLATION',
      sourceCommit: pins.sourceCommit,
      sourceTree: pins.sourceTree,
      baselineManifestSha256: pins.manifestSha256,
      companionPolicySha256: pins.expandedPolicySha256,
      baseline: manifest.migrations.map((m) => ({
        id: m.migration_id,
        releaseOrder: m.release_order,
        path: m.path,
        sha256: m.sha256,
        sourceCommit: m.artifact_source_commit,
      })),
      inventoriedProposalCount: all.length,
      packagedProposalCount: chunks.length,
      excludedNotPackaged: all
        .filter((p) => !selectedIds.has(p.id))
        .map((p) => ({
          id: p.id,
          reason: 'EXCLUDED_NOT_AN_INSTALL_DEPENDENCY',
        })),
      isolatedClockSqlIncluded: false,
      installationAllowed: false,
      productionApproval: 'NOT_GRANTED',
      migrationRegistrationPerformed: false,
      databaseOperations: 0,
      networkRequests: 0,
      credentialsCreated: 0,
      productionVerifiedOffices: 0,
      productionOfficeDenominator: 6,
      acrossFilesAtomic: false,
      targetSchemaObserved: false,
      targetApplicability:
        'FRESH_DELTA_ONLY_UNTIL_CATALOG_CONFLICTS_ARE_RECONCILED',
      preconditions: {
        catalog: 'preflight/catalog.sql',
        catalogReadbackStatus: 'NOT_RUN',
        baselineReleaseLedgerQuery: 'baseline-release-precondition.sql',
        releaseLedger:
          'ALL_PINNED_BASELINE_IDS_HASHES_ORDERS_REQUIRE_SEPARATE_CONTROLLED_READBACK',
        conflictPolicy:
          'EXISTING_DELTA_RELATIONS_OR_ROLES_STOP_NO_DROP_OR_SILENT_REUSE',
        functionConflictPolicy:
          'CATALOG_SIGNATURE_OWNER_SEARCH_PATH_AND_DEFINITION_HASH_REVIEW_REQUIRED',
        optionalOfflineRole: pins.externalRolePrerequisite ?? null,
        noRoleEnrollmentImplied: true,
      },
      steps: chunks.map((c) => c.entry),
      recoveryBoundary:
        'NO_AUTOMATIC_SCHEMA_ROLLBACK; catalog read-only ROLLBACK does not undo committed DDL',
    },
  };
}

/** Fixed source-only forward for a complete existing installation. Guarded SQL
 * checks exact predecessor bodies/metadata/ACL and preserves schema ACL/OIDs. */
export const PENDING_TARGET_FORWARD_MANIFEST_PATH =
  'database/proposals/postwar-pending-programme-target-prefix.manifest.json';
export const LOGISTICS_V2_UTILITY_FORWARD_MANIFEST_PATH =
  'database/proposals/postwar-industry-logistics-v2-utility-forward.manifest.json';
export function createUnapprovedPendingTargetForwardPlan(
  candidate,
  sources,
  manifestBytes,
) {
  return createFixedGuardedForwardPlan(candidate, sources, manifestBytes, {
    id: 'postwar-pending-programme-target-prefix',
    path: PENDING_TARGET_FORWARD_MANIFEST_PATH,
    prefix: 'PENDING_TARGET',
    manifestSha256:
      '58a0baca366439988ea12d953ae6747abec85c43b71fa5016fdddb86446bdf9d',
    oidPolicy: 'PRESERVE_ALL_SEVEN_REPLACED_OIDS',
  });
}
export function createUnapprovedLogisticsV2UtilityForwardPlan(
  candidate,
  sources,
  manifestBytes,
) {
  return createFixedGuardedForwardPlan(candidate, sources, manifestBytes, {
    id: 'postwar-industry-logistics-v2-utility-forward',
    path: LOGISTICS_V2_UTILITY_FORWARD_MANIFEST_PATH,
    prefix: 'LOGISTICS_V2_UTILITY',
    manifestSha256:
      'f0853193166d73884e3dcbb8b4d4702d810e6fad0945c2863d462f43cf2cfafe',
    oidPolicy: 'PRESERVE_REPLACED_FUNCTION_OID',
  });
}
function createFixedGuardedForwardPlan(
  candidate,
  sources,
  manifestBytes,
  fixed,
) {
  if (sha(manifestBytes) !== fixed.manifestSha256)
    throw Error(`EXACT_${fixed.prefix}_FORWARD_MANIFEST_REQUIRED`);
  const forward = JSON.parse(manifestBytes.toString('utf8'));
  const full = createUnapprovedSchemaDeltaPlan(candidate, sources);
  const chunk = full.chunks.find((c) => c.entry.id === fixed.id);
  if (
    !chunk ||
    chunk.entry.sourceSha256 !== forward.sqlSha256 ||
    forward.installationAllowed !== false ||
    forward.productionApproval !== 'NOT_GRANTED'
  )
    throw Error(`EXACT_${fixed.prefix}_FORWARD_SOURCE_REQUIRED`);
  for (const [file, hash] of Object.entries(forward.requiredPredecessorFiles))
    if (!sources.has(file) || sha(sources.get(file)) !== hash)
      throw Error(`${fixed.prefix}_PREDECESSOR_SOURCE_DIFFERS`);
  const required = new Set();
  const entries = new Map(full.chunks.map((c) => [c.entry.id, c.entry]));
  const includeDependency = (id) => {
    if (required.has(id)) return;
    const entry = entries.get(id);
    if (!entry) throw Error(`${fixed.prefix}_INSTALLED_DEPENDENCY_REQUIRED`);
    required.add(id);
    for (const dependency of entry.dependencies) includeDependency(dependency);
  };
  for (const dependency of chunk.entry.dependencies)
    includeDependency(dependency);
  chunk.entry = {
    ...chunk.entry,
    packagedSourcePath: `source/01-${fixed.id}.sql`,
    transactionPath: `transactions/01-${fixed.id}.sql`,
    preconditions: {
      ...chunk.entry.preconditions,
      existingObjectDisposition: 'EXACT_INSTALLED_PREDECESSORS_REQUIRED',
      functions: forward.replacedFunctions,
      newFunctionsMustBeAbsent: forward.newFunctions,
      successors: forward.successorFunctions,
      schemaAcl: 'REQUIRE_UNCHANGED_AFTER_TEMPORARY_CREATE',
      functionOids: fixed.oidPolicy,
      requiredInstalledDependencies: chunk.entry.dependencies,
      replay: 'ALREADY_APPLIED_STOP_INSPECT_NO_RETRY',
    },
  };
  return {
    chunks: [chunk],
    forwardSource: {
      path: fixed.path,
      bytes: manifestBytes,
    },
    manifest: {
      ...full.manifest,
      schemaVersion: 'postwar-schema-forward-review-package-v1',
      classification: `UNAPPROVED_EXACT_${fixed.prefix}_FORWARD_NOT_INSTALLATION`,
      packagedProposalCount: 1,
      packagedForwardCount: 1,
      replacedExistingFunctionCount: forward.replacedFunctions.length,
      newFunctionCount: forward.newFunctions.length,
      targetApplicability: 'EXACT_INSTALLED_COMPLETE_PREREQUISITES_REQUIRED',
      isolatedRehearsal: 'AUTHORIZED_NOT_RUN',
      explicitForwardManifest: {
        path: fixed.path,
        sha256: sha(manifestBytes),
      },
      requiredInstalledProposalIds: full.chunks
        .filter((c) => required.has(c.entry.id))
        .map((c) => c.entry.id),
      steps: [chunk.entry],
      acrossFilesAtomic: true,
      preconditions: {
        ...full.manifest.preconditions,
        conflictPolicy: 'EXACT_PREDECESSOR_BODY_OWNER_ACL_CHECK_OR_STOP',
        freshChainReplay: 'FORBIDDEN_ON_EXISTING_INSTALLATION',
      },
    },
  };
}

/** Explicit later function-only forward. The historical five-plus-two list and
 * the default fresh-delta plan are deliberately not extended or relabeled. */
export const LOGISTICS_FORWARD_MANIFEST_PATH =
  'database/upgrades/postwar-industry-logistics-multicountry-scope.manifest.json';
export const SOCIAL_CREATION_FORWARD_MANIFEST_PATH =
  'database/upgrades/postwar-social-employment-creation.manifest.json';
export const SOCIAL_CREATION_ORDINAL_FORWARD_MANIFEST_PATH =
  'database/upgrades/postwar-social-employment-creation-ordinal.manifest.json';
export function createUnapprovedSchemaForwardPlan(
  candidate,
  forward,
  sources,
  manifestSha256,
) {
  const { pins, manifest } = candidate;
  const u = forward.upgrade;
  const proposal = pins.proposals.find((p) => p.id === forward.targetProposal);
  if (
    forward.schemaVersion !== 'postwar-function-forward-manifest-v1' ||
    forward.id !== 'postwar-industry-logistics-multicountry-scope-v1' ||
    forward.classification !==
      'UNAPPROVED_FUNCTION_ONLY_FORWARD_NOT_FRESH_INSTALL' ||
    forward.installationAllowed !== false ||
    forward.productionApproval !== 'NOT_GRANTED' ||
    !digest.test(manifestSha256) ||
    !/^[a-f0-9]{40}$/u.test(pins.sourceCommit ?? '') ||
    pins.installationAllowed !== false ||
    manifest.production_publisher !== 'main-site-release-chain' ||
    u?.id !== 'postwar-industry-logistics-multicountry-scope-upgrade' ||
    u.path !== 'database/upgrades/' + u.id + '.sql' ||
    !proposal ||
    proposal.sha256 !== forward.targetProposalSha256 ||
    JSON.stringify(u.dependencies) !==
      JSON.stringify([
        'postwar-industry-logistics-custody',
        'postwar-source-revocation-fence',
      ]) ||
    u.dependencies.some((id) => !pins.proposals.some((p) => p.id === id))
  )
    throw Error('EXPLICIT_PINNED_LOGISTICS_FORWARD_REQUIRED');
  const bytes = sources.get(u.path);
  if (
    !Buffer.isBuffer(bytes) ||
    !digest.test(u.sha256) ||
    sha(bytes) !== u.sha256 ||
    bytes.length !== u.bytes
  )
    throw Error('FORWARD_SOURCE_ARTIFACT_HASH_DIFFERS');
  const signatures = [
    'world_v2.postwar_industry_logistics_order_scope(text,text,text)',
    'world_v2.read_postwar_industry_logistics_committed_orders(text,text,text,text,text,text,text,text,bigint,bigint,text,text)',
  ];
  if (
    !Array.isArray(u.functions) ||
    u.functions.length !== 2 ||
    u.functions.some(
      (f, i) =>
        f.qualifiedSignature !== signatures[i] ||
        f.owner !== 'world_v2_industry_source_owner' ||
        f.securityDefiner !== true ||
        f.searchPath !== 'pg_catalog' ||
        !digest.test(f.oldBodySha256) ||
        !digest.test(f.newBodySha256) ||
        JSON.stringify(f.executeRoles) !==
          JSON.stringify(
            i === 0
              ? []
              : [
                  'world_v2_finance_budget_source_reader',
                  'world_v2_postwar_projection_owner',
                  'world_v2_social_source_reader',
                ],
          ) ||
        !bytes
          .toString('utf8')
          .includes(
            "('" +
              f.qualifiedSignature.slice('world_v2.'.length) +
              "','" +
              f.oldBodySha256 +
              "','" +
              f.newBodySha256 +
              "'",
          ),
    )
  )
    throw Error('EXACT_TWO_EXISTING_LOGISTICS_FUNCTION_TARGETS_REQUIRED');
  const transaction = classifyDeltaTransaction(bytes);
  if (transaction.wrapped) throw Error('FORWARD_EXPLICIT_TRANSACTION_REQUIRED');
  const entry = {
    id: u.id,
    disposition: forward.classification,
    dependencies: u.dependencies,
    sourcePath: u.path,
    sourceSha256: u.sha256,
    sourceBytes: bytes.length,
    packagedSourcePath: 'source/01-' + u.id + '.sql',
    transactionPath: 'transactions/01-' + u.id + '.sql',
    transactionSha256: sha(transaction.bytes),
    transactionBytes: transaction.bytes.length,
    transactionEnvelope: transaction.sourceEnvelope,
    nonTransactionalParts: [],
    executionAllowed: false,
    preconditions: {
      functions: u.functions,
      existingObjectDisposition: forward.existingObjectRequirement,
      metadataPolicy: forward.metadataPolicy,
      observed: false,
    },
    recovery: {
      ...forward.recovery,
      automaticRollback: false,
      destructiveRollback: false,
    },
  };
  return {
    chunks: [{ entry, source: bytes, transaction: transaction.bytes }],
    manifest: {
      schemaVersion: 'postwar-schema-forward-review-package-v1',
      classification: 'UNAPPROVED_EXPLICIT_FUNCTION_FORWARD_NOT_INSTALLATION',
      sourceCommit: pins.sourceCommit,
      sourceTree: pins.sourceTree,
      baselineManifestSha256: pins.manifestSha256,
      companionPolicySha256: pins.expandedPolicySha256,
      baseline: manifest.migrations.map((m) => ({
        id: m.migration_id,
        releaseOrder: m.release_order,
        path: m.path,
        sha256: m.sha256,
        sourceCommit: m.artifact_source_commit,
      })),
      explicitForwardManifest: {
        path: LOGISTICS_FORWARD_MANIFEST_PATH,
        sha256: manifestSha256,
        predecessorCommit: forward.predecessorCommit,
        targetSourceCommit: forward.targetSourceCommit,
      },
      packagedProposalCount: 0,
      packagedForwardCount: 1,
      installationPath: 'EXISTING_EXACT_FUNCTIONS_FORWARD_ONLY',
      mutuallyExclusiveWith: 'FRESH_SCHEMA_DELTA_FROM_SAME_CANDIDATE',
      freshProposalSqlIncluded: false,
      steps: [entry],
      installationAllowed: false,
      productionApproval: 'NOT_GRANTED',
      migrationRegistrationPerformed: false,
      databaseOperations: 0,
      networkRequests: 0,
      credentialsCreated: 0,
      isolatedClockSqlIncluded: false,
      acrossFilesAtomic: false,
      targetSchemaObserved: false,
      targetApplicability:
        'EXACT_EXISTING_FUNCTION_PREDECESSORS_OR_SUCCESSORS_REQUIRE_CATALOG_READBACK',
      historicalUpgradeManifestsModified: false,
    },
  };
}

/** One additional fixed increment, verified by its already pinned read-only
 * loader. No arbitrary manifest, SQL, source initializer or execution callback. */
export async function createUnapprovedSocialCreationForwardPlan(
  candidate,
  sourceRoot,
) {
  return createSocialForwardPlan(candidate, sourceRoot, false);
}
export async function createUnapprovedSocialCreationOrdinalForwardPlan(
  candidate,
  sourceRoot,
) {
  return createSocialForwardPlan(candidate, sourceRoot, true);
}
async function createSocialForwardPlan(candidate, sourceRoot, ordinal) {
  if (!path.isAbsolute(sourceRoot)) throw Error('ABSOLUTE_PATHS_REQUIRED');
  const manifestPath = ordinal
    ? SOCIAL_CREATION_ORDINAL_FORWARD_MANIFEST_PATH
    : SOCIAL_CREATION_FORWARD_MANIFEST_PATH;
  const functionCount = ordinal ? 1 : 13;
  const newFunctionCount = ordinal ? 0 : 3;
  const newRelationCount = ordinal ? 0 : 1;
  const id = ordinal
    ? 'postwar-social-employment-creation-ordinal'
    : 'postwar-social-employment-creation';
  const loaderPath =
    'tests/support/postwar-social-employment-creation-forward.ts';
  const loaderBytes = await regular(path.join(sourceRoot, loaderPath));
  const {
    preparePostwarSocialEmploymentCreationForward,
    preparePostwarSocialEmploymentCreationOrdinalForward,
  } = await import(pathToFileURL(path.join(sourceRoot, loaderPath)).href);
  const prepared = await (
    ordinal
      ? preparePostwarSocialEmploymentCreationOrdinalForward
      : preparePostwarSocialEmploymentCreationForward
  )(sourceRoot);
  const manifestBytes = await regular(path.join(sourceRoot, manifestPath));
  const forward = JSON.parse(manifestBytes.toString('utf8'));
  const { pins, manifest } = candidate;
  const newSignatures = [
    'world_v2.prepare_postwar_social_employment_creation_licences(text)',
    'world_v2.postwar_social_employment_creation_effect_scoped(text,text,jsonb,jsonb,bigint)',
    'world_v2.postwar_social_created_pool(text,text,text,bigint)',
  ];
  if (
    !/^[a-f0-9]{40}$/u.test(pins.sourceCommit ?? '') ||
    pins.installationAllowed !== false ||
    manifest.production_publisher !== 'main-site-release-chain' ||
    forward.id !==
      (ordinal
        ? 'postwar-social-employment-creation-ordinal-v1'
        : 'postwar-social-employment-creation-dc5-v2') ||
    forward.schemaVersion !== 'postwar-function-forward-manifest-v1' ||
    forward.classification !==
      'UNAPPROVED_FIXED_INCREMENT_NOT_FRESH_PROPOSAL_REPLAY' ||
    forward.installationAllowed !== false ||
    forward.productionApproval !== 'NOT_GRANTED' ||
    sha(manifestBytes) !== prepared.manifestSha256 ||
    forward.upgrade.sha256 !== prepared.sha256 ||
    forward.upgrade.existingFunctionCount !== functionCount ||
    forward.upgrade.newFunctionCount !== newFunctionCount ||
    forward.upgrade.newRelationCount !== newRelationCount ||
    prepared.functions.length !== functionCount ||
    JSON.stringify(forward.newSupplementFunctions.map((f) => f.signature)) !==
      JSON.stringify(ordinal ? [] : newSignatures) ||
    [
      ...forward.sourcePins.map((p) => ({ path: p.path, sha256: p.newSha256 })),
      forward.newSupplement,
    ].some(
      (p) =>
        !pins.proposals.some(
          (actual) => actual.path === p.path && actual.sha256 === p.sha256,
        ),
    )
  )
    throw Error('EXACT_SOCIAL_CREATION_FORWARD_AND_CANDIDATE_PINS_REQUIRED');
  const bytes = Buffer.from(prepared.sql, 'utf8');
  const transaction = classifyDeltaTransaction(bytes);
  if (
    transaction.wrapped ||
    bytes.length !== forward.upgrade.bytes ||
    sha(bytes) !== prepared.sha256
  )
    throw Error('SOCIAL_CREATION_EXACT_TRANSACTION_REQUIRED');
  const entry = {
    id,
    disposition: forward.classification,
    sourcePath: prepared.forwardPath,
    sourceSha256: prepared.sha256,
    sourceBytes: bytes.length,
    packagedSourcePath: `source/01-${id}.sql`,
    transactionPath: `transactions/01-${id}.sql`,
    transactionSha256: sha(transaction.bytes),
    transactionBytes: transaction.bytes.length,
    transactionEnvelope: transaction.sourceEnvelope,
    nonTransactionalParts: [],
    executionAllowed: false,
    preconditions: {
      functions: forward.functions,
      newSupplement: forward.newSupplement,
      newFunctions: forward.newSupplementFunctions,
      newRelation: ordinal
        ? null
        : 'postwar_social_employment_creation_licence',
      metadataPolicy: ordinal
        ? 'EXACT_V1_INITIALIZER_PREDECESSOR_ONLY_AND_COMPLETE_SUPPLEMENT_STRUCTURE'
        : 'EXACT_PREDECESSOR_OR_SUCCESSOR_AND_COMPLETE_SUPPLEMENT_STRUCTURE',
      operator: forward.operatorPreconditions,
      observed: false,
    },
    recovery: {
      uncertainCommit: prepared.uncertainCommit,
      automaticRollback: false,
      destructiveRollback: false,
    },
  };
  return {
    chunks: [{ entry, source: bytes, transaction: transaction.bytes }],
    forwardSource: {
      path: manifestPath,
      bytes: manifestBytes,
    },
    forwardLoader: { path: loaderPath, sha256: sha(loaderBytes) },
    manifest: {
      schemaVersion: 'postwar-schema-forward-review-package-v1',
      classification: 'UNAPPROVED_EXPLICIT_SOCIAL_INCREMENT_NOT_INSTALLATION',
      sourceCommit: pins.sourceCommit,
      sourceTree: pins.sourceTree,
      baselineManifestSha256: pins.manifestSha256,
      companionPolicySha256: pins.expandedPolicySha256,
      baseline: manifest.migrations.map((m) => ({
        id: m.migration_id,
        releaseOrder: m.release_order,
        path: m.path,
        sha256: m.sha256,
        sourceCommit: m.artifact_source_commit,
      })),
      explicitForwardManifest: {
        path: manifestPath,
        sha256: prepared.manifestSha256,
        predecessorCommit: prepared.predecessorWorldCommit,
        targetSourceCommit: prepared.targetSourceCommit,
      },
      fixedReadOnlyLoader: { path: loaderPath, sha256: sha(loaderBytes) },
      packagedProposalCount: 0,
      packagedForwardCount: 1,
      replacedExistingFunctionCount: functionCount,
      addedFunctionCount: newFunctionCount,
      addedRelationCount: newRelationCount,
      steps: [entry],
      installationPath: ordinal
        ? 'EXACT_V1_INITIALIZER_BODY_REPAIR_ONLY'
        : 'EXACT_DC5_SCHEMA_INCREMENT_WITH_LICENCE_SUPPLEMENT_ONLY',
      mutuallyExclusiveWith: 'FRESH_SCHEMA_DELTA_FROM_SAME_CANDIDATE',
      freshProposalSqlIncluded: false,
      installationAllowed: false,
      productionApproval: 'NOT_GRANTED',
      migrationRegistrationPerformed: false,
      databaseOperations: 0,
      networkRequests: 0,
      credentialsCreated: 0,
      isolatedClockSqlIncluded: false,
      acrossFilesAtomic: false,
      targetSchemaObserved: false,
      historicalUpgradeManifestsModified: false,
      sourceInitializer: prepared.sourceInitializer,
      operatorPrecondition: prepared.operatorPrecondition,
      targetApplicability: ordinal
        ? 'EXACT_V1_CATALOG_ONLY_REPEAT_REJECTED_NO_HOT_UPGRADE'
        : 'EXACT_SEALED_PREDECESSOR_CATALOG_OR_EXACT_SUCCESSOR_ONLY_NO_HOT_UPGRADE',
      independentChangesNotCovered: forward.notCovered,
    },
  };
}

async function regular(file) {
  if (!(await lstat(file)).isFile() || (await realpath(file)) !== file)
    throw Error('REGULAR_COMPANION_MODULE_REQUIRED');
  return readFile(file);
}
/** @param {{sourceRoot: string, candidateSha: string, companionRoot: string, outputDirectory: string, forwardManifestPath?: string}} options */
export async function preparePostwarSchemaDelta({
  sourceRoot,
  candidateSha,
  companionRoot,
  outputDirectory,
  forwardManifestPath,
}) {
  for (const v of [sourceRoot, companionRoot, outputDirectory])
    if (typeof v !== 'string' || !path.isAbsolute(v))
      throw Error('ABSOLUTE_PATHS_REQUIRED');
  sourceRoot = await realpath(sourceRoot);
  companionRoot = await realpath(companionRoot);
  outputDirectory = path.join(
    await realpath(path.dirname(outputDirectory)),
    path.basename(outputDirectory),
  );
  for (const root of [sourceRoot, companionRoot])
    if (outputDirectory === root || outputDirectory.startsWith(root + path.sep))
      throw Error('OUTPUT_OUTSIDE_BOTH_REPOSITORIES_REQUIRED');
  const loaderFile = path.join(
    companionRoot,
    'scripts/world-v2-postwar-proposal-candidate.mjs',
  );
  const catalogFile = path.join(
    companionRoot,
    'scripts/world-v2-postwar-production-preflight.mjs',
  );
  const dependencies = await Promise.all(
    [loaderFile, catalogFile].map(async (file) => ({
      path: file,
      sha256: sha(await regular(file)),
    })),
  );
  const { loadPostwarExpandedProposalCandidate } = await import(
    pathToFileURL(loaderFile).href
  );
  const { preparePostwarProductionPreflight } = await import(
    pathToFileURL(catalogFile).href
  );
  const candidate = await loadPostwarExpandedProposalCandidate(
    sourceRoot,
    candidateSha,
  );
  const sources = new Map(
    await Promise.all(
      candidate.pins.proposals.map(async (p) => [
        p.path,
        await readFile(path.join(sourceRoot, p.path)),
      ]),
    ),
  );
  let plan;
  if (
    [
      SOCIAL_CREATION_FORWARD_MANIFEST_PATH,
      SOCIAL_CREATION_ORDINAL_FORWARD_MANIFEST_PATH,
    ].includes(forwardManifestPath)
  ) {
    plan = await (
      forwardManifestPath === SOCIAL_CREATION_ORDINAL_FORWARD_MANIFEST_PATH
        ? createUnapprovedSocialCreationOrdinalForwardPlan
        : createUnapprovedSocialCreationForwardPlan
    )(candidate, sourceRoot);
    for (const chunk of plan.chunks)
      sources.set(chunk.entry.sourcePath, chunk.source);
  } else if (
    [
      PENDING_TARGET_FORWARD_MANIFEST_PATH,
      LOGISTICS_V2_UTILITY_FORWARD_MANIFEST_PATH,
    ].includes(forwardManifestPath)
  ) {
    plan = (
      forwardManifestPath === PENDING_TARGET_FORWARD_MANIFEST_PATH
        ? createUnapprovedPendingTargetForwardPlan
        : createUnapprovedLogisticsV2UtilityForwardPlan
    )(
      candidate,
      sources,
      await regular(path.join(sourceRoot, forwardManifestPath)),
    );
  } else if (forwardManifestPath !== undefined) {
    if (forwardManifestPath !== LOGISTICS_FORWARD_MANIFEST_PATH)
      throw Error('ONLY_EXPLICIT_FIXED_FORWARD_MANIFEST_ALLOWED');
    const forwardBytes = await regular(
      path.join(sourceRoot, forwardManifestPath),
    );
    const forward = JSON.parse(forwardBytes.toString('utf8'));
    const upgradePath = forward.upgrade?.path;
    if (
      upgradePath !==
      'database/upgrades/postwar-industry-logistics-multicountry-scope-upgrade.sql'
    )
      throw Error('EXPLICIT_PINNED_LOGISTICS_FORWARD_REQUIRED');
    sources.set(upgradePath, await regular(path.join(sourceRoot, upgradePath)));
    plan = createUnapprovedSchemaForwardPlan(
      candidate,
      forward,
      sources,
      sha(forwardBytes),
    );
    plan.forwardSource = { path: forwardManifestPath, bytes: forwardBytes };
  } else plan = createUnapprovedSchemaDeltaPlan(candidate, sources);
  await mkdir(outputDirectory); // Exclusive; never overwrite an earlier package.
  await mkdir(path.join(outputDirectory, 'source'));
  await mkdir(path.join(outputDirectory, 'transactions'));
  if (plan.forwardSource)
    await writeFile(
      path.join(outputDirectory, 'forward-manifest.json'),
      plan.forwardSource.bytes,
      { flag: 'wx' },
    );
  for (const c of plan.chunks) {
    await writeFile(
      path.join(outputDirectory, c.entry.packagedSourcePath),
      c.source,
      { flag: 'wx' },
    );
    await writeFile(
      path.join(outputDirectory, c.entry.transactionPath),
      c.transaction,
      { flag: 'wx' },
    );
  }
  const preflight = await preparePostwarProductionPreflight({
    sourceRoot,
    candidateSha,
    outputDirectory: path.join(outputDirectory, 'preflight'),
  });
  if (
    preflight.sourceCommit !== candidateSha ||
    preflight.sourceTree !== candidate.pins.sourceTree
  )
    throw Error('CANDIDATE_CHANGED_DURING_DELTA_PACKAGING');
  if (
    plan.forwardSource &&
    sha(await regular(path.join(sourceRoot, plan.forwardSource.path))) !==
      sha(plan.forwardSource.bytes)
  )
    throw Error('FORWARD_MANIFEST_CHANGED_DURING_PACKAGING');
  if (
    plan.forwardLoader &&
    sha(await regular(path.join(sourceRoot, plan.forwardLoader.path))) !==
      plan.forwardLoader.sha256
  )
    throw Error('FIXED_SOCIAL_FORWARD_LOADER_CHANGED');
  plan.manifest.generatorSha256 = sha(
    await readFile(fileURLToPath(import.meta.url)),
  );
  plan.manifest.companionDependencies = dependencies;
  plan.manifest.catalogQuerySha256 = preflight.catalogQuerySha256;
  const literal = (value) => "'" + String(value).replaceAll("'", "''") + "'";
  const baselineSql = `-- Rendered metadata precondition only; not executed or approved.\nbegin isolation level repeatable read read only;\nwith expected(migration_id,artifact_sha256,source_repo_commit,release_order)as(values\n${plan.manifest.baseline.map((m) => `(${literal(m.id)},${literal(m.sha256)},${literal(m.sourceCommit)},${m.releaseOrder})`).join(',\n')}\n),actual as(select migration_id,artifact_sha256,source_repo_commit,release_order from world_v2.schema_release)\nselect coalesce(e.migration_id,a.migration_id)as migration_id,case when e.migration_id is null then'UNEXPECTED_REGISTERED_MIGRATION'when a.migration_id is null then'MISSING_BASELINE_RELEASE'when e.artifact_sha256<>a.artifact_sha256 or e.source_repo_commit<>a.source_repo_commit or e.release_order<>a.release_order then'BASELINE_RELEASE_MISMATCH'else'MATCH'end as status\nfrom expected e full join actual a using(migration_id)order by migration_id;\nrollback;\n`;
  plan.manifest.baselineReleasePreconditionSha256 = sha(baselineSql);
  await writeFile(
    path.join(outputDirectory, 'baseline-release-precondition.sql'),
    baselineSql,
    { flag: 'wx' },
  );
  await writeFile(
    path.join(outputDirectory, 'RECOVERY.md'),
    (plan.forwardLoader
      ? plan.manifest.replacedExistingFunctionCount === 1
        ? '# Explicit Social ordinal initializer repair\n\nThis packages one exact V1 initializer body replacement. It adds no relation/function, repeats are refused, and all other predecessor catalog metadata must match. Stop and drain consumers and publication transactions. After confirmed DDL receipt only, run the controlled licence initializer separately; unknown COMMIT requires catalog/receipt inspection without blind retry.\n\n'
        : '# Explicit Social schema increment review\n\nThis fixed alternative adds one licence supplement table and three functions, and replaces thirteen exact existing bodies. It is mutually exclusive with fresh proposal installation and does not include other logistics/opening-repair receipts. Stop and drain all consumers and source-publication transactions first; no hot upgrade. Source licence initialization is a separate controlled publisher transaction after a confirmed schema receipt and is NOT performed by this package. Unknown COMMIT requires STOP and actual catalog/receipt inspection, not automatic retry.\n\n'
      : plan.forwardSource
        ? '# Explicit function-only forward\n\nThis mode packages only the selected later upgrade for an existing exact schema. It is mutually exclusive with the fresh schema-delta path from this same candidate; never execute fresh proposals followed by this forward as one chain. Inspect its exact predecessor/successor body hashes and preserved owner/ACL before applying. Do not install the fresh proposals or rerun/relabel the historical five-upgrade/two-fresh manifest. No database version is inferred.\n\n'
        : '') +
      `# Unapproved schema delta\n\nNo SQL has run. No production registration or approval is granted.\n\nReview the exact baseline release ledger and preflight/catalog.sql output first. Resolve every existing relation/role conflict; do not drop or silently reuse objects. Check existing function signatures, owners, search paths and definition hashes against each approved predecessor. Catalog names alone cannot establish compatible bodies. Optional offline group enrollment remains separately reviewed; online readers must never inherit raw-seed access.\n\nTransactions are per source file, not one atomic ${plan.chunks.length}-file operation. Source files with BEGIN/COMMIT retain their exact envelope; files without one receive an explicit single transaction in transactions/. Both hashes are recorded. No nontransactional part is accepted by the conservative classifier; this is not a complete SQL semantic proof.\n\nIf failure occurs before known COMMIT, only the current open transaction may be rolled back. Earlier committed chunks remain. If COMMIT acknowledgement is uncertain, stop with UNKNOWN_STOP_NO_RETRY and inspect catalogs plus the controlled release ledger; never rerun CREATE ROLE/TABLE blindly. After committed DDL or economic facts, prepare a new reviewed forward-fix. No destructive or automatic rollback script is supplied. The catalog query's ROLLBACK only ends its read-only inspection.\n\nThis package omits isolated-world-clock SQL and starts no World/Clock. Publish only through a separately approved exact delta in main-site-release-chain; the existing historic workflow is not automatically enabled for this package. Production acceptance remains 0/6.\n`,
    { flag: 'wx' },
  );
  if (
    plan.forwardSource &&
    (sha(await regular(path.join(sourceRoot, plan.forwardSource.path))) !==
      sha(plan.forwardSource.bytes) ||
      (
        await Promise.all(
          plan.chunks.map(
            async (c) =>
              sha(await regular(path.join(sourceRoot, c.entry.sourcePath))) !==
              c.entry.sourceSha256,
          ),
        )
      ).some(Boolean))
  )
    throw Error('FORWARD_SOURCE_CHANGED_DURING_PACKAGING');
  if (
    plan.forwardLoader &&
    sha(await regular(path.join(sourceRoot, plan.forwardLoader.path))) !==
      plan.forwardLoader.sha256
  )
    throw Error('FIXED_SOCIAL_FORWARD_LOADER_CHANGED');
  // The completion manifest is last: an interrupted package cannot look final.
  for (const dependency of dependencies)
    if (sha(await regular(dependency.path)) !== dependency.sha256)
      throw Error('COMPANION_MODULE_CHANGED_DURING_PACKAGING');
  const finalCandidate = await loadPostwarExpandedProposalCandidate(
    sourceRoot,
    candidateSha,
  );
  if (finalCandidate.pins.sourceTree !== candidate.pins.sourceTree)
    throw Error('CANDIDATE_CHANGED_DURING_DELTA_PACKAGING');
  await writeFile(
    path.join(outputDirectory, 'delta-manifest.json'),
    JSON.stringify(plan.manifest, null, 2) + '\n',
    { flag: 'wx' },
  );
  return {
    status: plan.forwardSource
      ? 'UNAPPROVED_SCHEMA_FORWARD_PACKAGED_NOT_EXECUTED'
      : 'UNAPPROVED_SCHEMA_DELTA_PACKAGED_NOT_EXECUTED',
    sourceCommit: candidateSha,
    packagedProposals: plan.manifest.packagedProposalCount,
    ...(plan.forwardSource ? { packagedForwards: plan.chunks.length } : {}),
    outputDirectory,
    installationAllowed: false,
    databaseOperations: 0,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const args = process.argv.slice(2),
    flags = [
      '--source-root',
      '--candidate-sha',
      '--companion-root',
      '--output-directory',
    ];
  if (
    ![8, 10].includes(args.length) ||
    !flags.every((f, i) => args[i * 2] === f) ||
    (args.length === 10 &&
      (args[8] !== '--forward-manifest' ||
        ![
          LOGISTICS_FORWARD_MANIFEST_PATH,
          SOCIAL_CREATION_FORWARD_MANIFEST_PATH,
          SOCIAL_CREATION_ORDINAL_FORWARD_MANIFEST_PATH,
          PENDING_TARGET_FORWARD_MANIFEST_PATH,
          LOGISTICS_V2_UTILITY_FORWARD_MANIFEST_PATH,
        ].includes(args[9])))
  )
    throw Error('ONLY_SOURCE_SHA_COMPANION_FRESH_OUTPUT_ARGUMENTS_ALLOWED');
  const result = await preparePostwarSchemaDelta({
    sourceRoot: args[1],
    candidateSha: args[3],
    companionRoot: args[5],
    outputDirectory: args[7],
    ...(args.length === 10 ? { forwardManifestPath: args[9] } : {}),
  });
  process.stdout.write(JSON.stringify(result) + '\n');
}
