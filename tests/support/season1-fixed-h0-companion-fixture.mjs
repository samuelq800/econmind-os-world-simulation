/** Local/hosted fixture support. The caller checks the labeled loopback container. */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  authorizeSeason1H0EnrollmentSql,
  prepareSeason1H0EnrollmentAuthorization,
  season1H0EnrollmentSigningBytes,
} from '../../scripts/season1-fixed-h0-enrollment.mjs';

export const fixtureWriter = 'world_v2_season1_h0_writer';
export const fixtureReader = 'world_v2_season1_h0_reader';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function prepareFixtureCompanion({
  admin,
  registrar,
  proposal,
  baseline,
  targetSha256,
  assertUninstalled,
  principalsInstalled = false,
}) {
  if (!principalsInstalled)
    await admin.query(`
      create role world_v2_season1_h0_writer login noinherit;
      create role world_v2_season1_h0_reader login noinherit;
      grant usage on schema world_v2 to world_v2_season1_h0_writer, world_v2_season1_h0_reader`);
  await admin.query(`
    create role h0_fixture_other login noinherit;
    grant usage on schema world_v2 to h0_fixture_other`);
  const { rows } = await registrar.query(
    'select rolname, oid from pg_roles where rolname = any($1::text[])',
    [['postgres', fixtureWriter, fixtureReader]],
  );
  const oids = new Map(rows.map(({ rolname, oid }) => [rolname, Number(oid)]));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const registration = {
    targetSha256,
    registrar: { name: 'postgres', oid: oids.get('postgres') },
    writer: {
      name: fixtureWriter,
      oid: oids.get(fixtureWriter),
      bindingSha256: hash('isolated fixture writer'),
    },
    reader: {
      name: fixtureReader,
      oid: oids.get(fixtureReader),
      bindingSha256: hash('isolated fixture reader'),
    },
    composerSha256: hash(
      readFileSync(
        new URL(
          '../../scripts/season1-fixed-h0-enrollment.mjs',
          import.meta.url,
        ),
      ),
    ),
    authorizationContext: {
      forwardReviewedMerge: '1'.repeat(40),
      approvedRegistrarRunSha256: hash('isolated fixture only'),
    },
    issuerPublicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
  };
  const input = {
    proposal,
    baseline,
    registration,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  };
  const envelope = (request) => {
    const authorization = prepareSeason1H0EnrollmentAuthorization(request);
    return {
      authorization,
      signature: sign(
        null,
        season1H0EnrollmentSigningBytes(authorization),
        privateKey,
      ).toString('base64url'),
    };
  };
  const signed = envelope(input);
  assert.throws(
    () => authorizeSeason1H0EnrollmentSql(input, { ...signed, signature: '' }),
    /ISSUER_SIGNATURE_INVALID/u,
  );
  assert.throws(
    () =>
      prepareSeason1H0EnrollmentAuthorization({
        ...input,
        registration: { ...registration, reader: registration.writer },
      }),
    /REGISTRATION_INVALID/u,
  );
  async function rejectsAtomically(request, reason) {
    const sql = authorizeSeason1H0EnrollmentSql(request, envelope(request));
    await assert.rejects(registrar.query(sql), reason);
    await registrar.query('rollback');
    await assertUninstalled();
  }
  await rejectsAtomically(
    {
      ...input,
      registration: { ...registration, targetSha256: hash('unrelated target') },
    },
    /COMPANION_TARGET_OR_REGISTRAR_DENIED/u,
  );
  // The registered names/OIDs still match; the live privilege change must stop installation.
  await admin.query('alter role world_v2_season1_h0_writer createrole');
  await rejectsAtomically(input, /COMPANION_RUNTIME_ROLE_DENIED/u);
  await admin.query('alter role world_v2_season1_h0_writer nocreaterole');

  const ddl = authorizeSeason1H0EnrollmentSql(input, signed);
  assert.equal(hash(ddl), signed.authorization.transactionSqlSha256);
  return ddl;
}

export async function verifyFixtureCompanionAcl(reader) {
  const { rows } = await reader.query(`
    select p.proname, a.grantee::text as grantee, a.grantor = p.proowner as owner_grant,
      a.is_grantable, a.privilege_type
    from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid in ('world_v2.initialize_season1_h0(text,text,text)'::regprocedure,
      'world_v2.audit_season1_h0(text,text)'::regprocedure,
      'world_v2.season1_h0_state(text,text,boolean)'::regprocedure)
      and a.grantee <> p.proowner order by p.proname`);
  const { rows: logins } = await reader.query(
    'select rolname, oid::text as oid from pg_roles where rolname = any($1::text[])',
    [[fixtureWriter, fixtureReader]],
  );
  const oids = new Map(logins.map(({ rolname, oid }) => [rolname, oid]));
  assert.deepEqual(rows, [
    {
      proname: 'audit_season1_h0',
      grantee: oids.get(fixtureReader),
      owner_grant: true,
      is_grantable: false,
      privilege_type: 'EXECUTE',
    },
    {
      proname: 'initialize_season1_h0',
      grantee: oids.get(fixtureWriter),
      owner_grant: true,
      is_grantable: false,
      privilege_type: 'EXECUTE',
    },
  ]);
}
