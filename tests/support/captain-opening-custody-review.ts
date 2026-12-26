/** Source review only. No connection, role switch, publication or admission.
 * A caller with separately authorized visibility must already hold a read-only
 * snapshot. This compares custody bytes, never H0, signatures or eligibility.
 */
import { createHash } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
import type { SqlExecutor } from '../../apps/world-worker/src/persistence/sql-database.js';
import {
  createAdoptedCaptainOpeningCandidate,
  type AdoptedCaptainOpeningCandidate,
  type AdoptedCaptainOpeningPolicy,
} from '../../apps/world-worker/src/preparation/postwar-captain-opening-source.js';

// Only aggregate evidence crosses the database boundary. Never invoke the
// release role's FOR SHARE recovery routines from an independent reader.
const compare = `with expected as (
  select * from jsonb_to_recordset($2::jsonb)
    as x(country text, ref text, digest text)
), registry as (
  select r.*, r.packet_text::jsonb as packet
    from world_v2.captain_source_publication_registry r where r.world_id=$1
), adopted as (
  select * from world_v2.captain_operating_source_adoption where world_id=$1
), matched as (
  select r.country_id
    from expected x
    join registry r on (r.country_id,r.adoption_ref,r.packet_sha256)=(x.country,x.ref,x.digest)
    join adopted a using (adoption_ref,world_id,country_id,seed_fingerprint,original_admission_evidence_sha256)
    cross join lateral (select r.packet->'adoption' as body) p
   where r.packet_sha256=encode(sha256(convert_to(r.packet_text,'UTF8')),'hex')
     and (r.seed_id,r.seed_fingerprint,r.world_admission_ref)=($3,$4,$5)
     and (a.issuer_ref,a.custodian_ref,a.admission_ref,a.admission_revision,a.original_admission_evidence_sha256)
       = (p.body->>'issuerRef',p.body->>'custodianRef',p.body->>'admissionRef',p.body->>'admissionRevision',p.body->>'originalAdmissionEvidenceSha256')
     and not exists (select from world_v2.captain_operating_source_revocation v where v.adoption_ref=a.adoption_ref)
     and (select count(*)=2 and count(*) filter(where o.record_kind='GENESIS')=1
              and count(*) filter(where o.record_kind='REASON')=1
              and bool_and(o.fact_ref is not distinct from
                 (case when o.record_kind='GENESIS' then r.packet->'genesis' else r.packet->'reasons'->0 end)->>'factRef'
               and o.original_sha256=encode(sha256(convert_to(o.original_text,'UTF8')),'hex')
               and o.original_text is not distinct from r.packet->'originalTexts'->>o.fact_ref)
            from world_v2.captain_operating_original o where o.adoption_ref=a.adoption_ref)
)
select current_setting('transaction_read_only')='on' as read_only,
       not (row_security_active('world_v2.captain_source_publication_registry')
         or row_security_active('world_v2.captain_operating_source_adoption')
         or row_security_active('world_v2.captain_operating_original')
         or row_security_active('world_v2.captain_operating_source_revocation')) as unfiltered,
       (select count(*)::int from registry) as packets,
       (select count(*)::int from adopted) as adoptions,
       count(distinct country_id)::int as matched from matched`;

export async function reviewCaptainCustodyBytes(
  tx: SqlExecutor,
  policy: AdoptedCaptainOpeningPolicy,
  candidate: AdoptedCaptainOpeningCandidate,
) {
  const expected = createAdoptedCaptainOpeningCandidate(policy, {
    worldId: candidate.worldId,
    seedId: candidate.seedId,
    seedFingerprint: candidate.seedFingerprint,
    worldAdmissionRef: candidate.worldAdmissionRef,
    countryIds: candidate.packets.map((p) => p.adoption.countryId),
  });
  if (canonicalSerialize(expected) !== canonicalSerialize(candidate))
    throw new Error('CAPTAIN_REVIEW_EXACT_CANDIDATE_REQUIRED');
  const manifest = expected.packets.map((p) => ({
    country: p.adoption.countryId,
    ref: p.adoption.adoptionRef,
    digest: createHash('sha256').update(canonicalSerialize(p)).digest('hex'),
  }));
  const { rows } = await tx.query<{
    read_only: boolean;
    unfiltered: boolean;
    packets: number;
    adoptions: number;
    matched: number;
  }>(compare, [
    expected.worldId,
    canonicalSerialize(manifest),
    expected.seedId,
    expected.seedFingerprint,
    expected.worldAdmissionRef,
  ]);
  const row = rows[0];
  if (rows.length !== 1 || row?.read_only !== true || row.unfiltered !== true)
    throw new Error('CAPTAIN_UNFILTERED_READ_ONLY_SNAPSHOT_REQUIRED');
  if (row.packets !== 70 || row.adoptions !== 70 || row.matched !== 70)
    throw new Error('CAPTAIN_CUSTODY_BYTES_UNCONFIRMED');
  return Object.freeze({
    fingerprint: expected.fingerprint,
    countries: row.matched,
    authority: 'NONE' as const,
  });
}
