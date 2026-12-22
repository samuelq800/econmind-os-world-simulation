/** Review-only compiler. Callers must obtain registration from a protected, reviewed source. */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const proposalCommit = '24cf2055582955b52ccbd59c1cb65e6f12758008';
const proposalSha256 =
  'e92e1e00215d0470260fa53b7b460a655ee7503d2f7f72822ce421ebf2dda4e7';
const baselineSha256 =
  'e675bd8bd18ba6c51aeffa674320dba3ac79299b7e12eeef834fe28547f9025e';
const companionSha256 =
  '111e68b61e1f9a9caf43b28f9f14523f632bed0c43f1174d6ec4bb7afb8e29a9';
const companionPath = new URL(
  '../database/proposals/season1-fixed-h0-enrollment-companion.sql',
  import.meta.url,
);
const marker =
  'revoke create on schema world_v2 from world_v2_season1_h0_owner;\n';
const domain = 'EconMindWorld/season1-fixed-h0-enrollment/v1\n';
const sha = /^[0-9a-f]{64}$/u;
const gitSha = /^[0-9a-f]{40}$/u;
const oid = (value) =>
  Number.isInteger(value) && value > 0 && value <= 4294967295;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function assertEnrollment(condition, code) {
  if (!condition) throw new Error(`SEASON1_H0_ENROLLMENT_${code}`);
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  }
  assertEnrollment(value !== undefined, 'VALUE_INVALID');
  return JSON.stringify(value);
}

export function season1H0EnrollmentSigningBytes(authorization) {
  return Buffer.from(domain + canonical(authorization));
}

function compose({ proposal, baseline, registration, expiresAt }, now) {
  assertEnrollment(
    Buffer.isBuffer(proposal) &&
      digest(proposal) === proposalSha256 &&
      Buffer.isBuffer(baseline) &&
      digest(baseline) === baselineSha256,
    'FROZEN_BYTES_INVALID',
  );
  const companion = readFileSync(companionPath);
  assertEnrollment(
    digest(companion) === companionSha256,
    'COMPANION_BYTES_INVALID',
  );
  const composerSha256 = digest(readFileSync(new URL(import.meta.url)));
  const {
    targetSha256,
    registrar,
    writer,
    reader,
    authorizationContext,
    issuerPublicKeyPem,
  } = registration ?? {};
  assertEnrollment(
    sha.test(targetSha256 ?? '') &&
      registrar?.name === 'postgres' &&
      writer?.name === 'world_v2_season1_h0_writer' &&
      reader?.name === 'world_v2_season1_h0_reader' &&
      [registrar.oid, writer.oid, reader.oid].every(oid) &&
      new Set([registrar.oid, writer.oid, reader.oid]).size === 3 &&
      [writer.bindingSha256, reader.bindingSha256].every((value) =>
        sha.test(value ?? ''),
      ) &&
      writer.bindingSha256 !== reader.bindingSha256 &&
      registration.composerSha256 === composerSha256 &&
      gitSha.test(authorizationContext?.forwardReviewedMerge ?? '') &&
      authorizationContext.forwardReviewedMerge !== proposalCommit &&
      sha.test(authorizationContext.approvedRegistrarRunSha256 ?? '') &&
      typeof issuerPublicKeyPem === 'string',
    'REGISTRATION_INVALID',
  );

  const deadline = Date.parse(expiresAt);
  assertEnrollment(
    typeof expiresAt === 'string' &&
      Number.isFinite(deadline) &&
      deadline > now &&
      new Date(deadline).toISOString() === expiresAt,
    'DEADLINE_INVALID',
  );

  const { migrations } = JSON.parse(baseline);
  const ledgerSha256 = digest(
    JSON.stringify(
      migrations.map((entry) => [
        entry.migration_id,
        entry.sha256,
        entry.artifact_source_commit,
        entry.release_order,
      ]),
    ),
  );
  const replacements = {
    REGISTRAR_OID: registrar.oid,
    TARGET_SHA: targetSha256,
    LEDGER_SHA: ledgerSha256,
    WRITER_OID: writer.oid,
    READER_OID: reader.oid,
    EXPIRES_AT: expiresAt,
  };
  const splice = companion
    .toString('utf8')
    .replace(/@([A-Z_]+)@/gu, (_, key) => {
      assertEnrollment(
        Object.hasOwn(replacements, key),
        'COMPANION_PLACEHOLDER_INVALID',
      );
      return String(replacements[key]);
    });
  const baseSql = proposal.toString('utf8');
  assertEnrollment(
    baseSql.split(marker).length === 2,
    'INSERTION_POINT_INVALID',
  );
  const sql = baseSql.replace(marker, () => marker + '\n' + splice);
  const authorization = {
    purpose: 'ENROLL_FIXED_SEASON1_H0_EXECUTE_ONLY',
    worldProposalCommit: proposalCommit,
    worldProposalSha256: proposalSha256,
    baselineSha256,
    companionSha256,
    composerSha256,
    targetSha256,
    registrar: { name: registrar.name, oid: registrar.oid },
    writer: {
      name: writer.name,
      oid: writer.oid,
      bindingSha256: writer.bindingSha256,
    },
    reader: {
      name: reader.name,
      oid: reader.oid,
      bindingSha256: reader.bindingSha256,
    },
    forwardReviewedMerge: authorizationContext.forwardReviewedMerge,
    approvedRegistrarRunSha256: authorizationContext.approvedRegistrarRunSha256,
    transactionSqlSha256: digest(sql),
    expiresAt,
  };
  return { authorization, sql, issuerPublicKeyPem };
}

export function prepareSeason1H0EnrollmentAuthorization(
  inputs,
  now = Date.now(),
) {
  return compose(inputs, now).authorization;
}

export function authorizeSeason1H0EnrollmentSql(
  inputs,
  signed,
  now = Date.now(),
) {
  const { authorization, sql, issuerPublicKeyPem } = compose(inputs, now);
  assertEnrollment(
    canonical(signed?.authorization ?? null) === canonical(authorization) &&
      typeof signed.signature === 'string',
    'SIGNED_SCOPE_MISMATCH',
  );

  let issuer;
  try {
    issuer = createPublicKey(issuerPublicKeyPem);
  } catch {
    assertEnrollment(false, 'ISSUER_INVALID');
  }
  const signature = Buffer.from(signed.signature, 'base64url');
  assertEnrollment(
    issuer.asymmetricKeyType === 'ed25519' &&
      signature.length === 64 &&
      signature.toString('base64url') === signed.signature &&
      verify(
        null,
        season1H0EnrollmentSigningBytes(authorization),
        issuer,
        signature,
      ),
    'ISSUER_SIGNATURE_INVALID',
  );
  return sql;
}
