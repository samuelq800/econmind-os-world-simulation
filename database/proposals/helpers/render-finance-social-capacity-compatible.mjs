// Review-only exact B→C codec bridge. Preserve preexisting immutable B bytes;
// no UPDATE, RESET, replay, new source, DB connection or authorization.
import { createHash } from 'node:crypto';
import { renderPostwarFinanceSocialChunked } from './render-postwar-finance-social-chunked.mjs';
const h = (x) => createHash('sha256').update(x).digest('hex');
export function renderFinanceSocialCapacityCompatible(
  source,
  helper,
  pinBytes,
) {
  if (
    h(pinBytes) !==
    'cf5b9c50d19f4a4e2769909c8f309a15a34acaf4df7cf715f9dc86e7699879ab'
  )
    throw Error('BC_CAPACITY_EXACT_CODEC_PINS_REQUIRED');
  const p = JSON.parse(pinBytes);
  const rendered = renderPostwarFinanceSocialChunked(source, helper);
  const decl =
    'ref text;old world_v2.finance_budget_mixed_social_original%rowtype;c world_v2.finance_budget_capacity_original%rowtype;';
  const original =
    " if c.capacity_ref<>ref or c.source_sha256<>hash or c.source_text<>bytes or c.seed_fingerprint<>d->>'seedFingerprint'or c.admission_ref<>b->>'admissionRef'or c.canonical_seed_sha256<>d->>'canonicalSeedSha256'then raise exception 'FINANCE_IMMUTABLE_CAPACITY_CONFLICT'using errcode='23514';end if;";
  if (
    rendered.split(decl).length !== 2 ||
    rendered.split(original).length !== 2
  )
    throw Error('BC_CAPACITY_EXACT_SPLICE_REQUIRED');
  const entries = p.countries
    .map((x) => `when '${x.countryId}' then '${x.postgresFundingSha256}'`)
    .join(' ');
  const canon = p.countries
    .map((x) => `when '${x.countryId}' then '${x.canonicalFundingSha256}'`)
    .join(' ');
  const replacement = ` -- The original protected B publisher preserves jsonb::text and the exact
 -- PG jsonb-text digest of the same funding records. The bounded C publisher
 -- uses canonical JSON. Accept either full exact representation, never any
 -- other semantic substitution, and never rewrite an existing immutable row.
 legacy_bytes:=null;
 if d->>'seedFingerprint'='${p.seedFingerprint}' and body->>'canonicalSeedSha256'='${p.canonicalSeedSha256}' then
  if body#>>'{openingFunding,recordsSha256}' is distinct from (case d->>'countryId' ${canon} else '' end) then raise exception 'BC_CAPACITY_EXACT_CANONICAL_FUNDING_REQUIRED' using errcode='23514';end if;
  legacy_bytes:=jsonb_set(body,'{openingFunding,recordsSha256}',to_jsonb(case d->>'countryId' ${entries} else '' end),false)::text;
 end if;
 if c.capacity_ref is distinct from ref or c.seed_fingerprint is distinct from d->>'seedFingerprint' or c.admission_ref is distinct from b->>'admissionRef' or c.canonical_seed_sha256 is distinct from d->>'canonicalSeedSha256'
 or not ((c.source_text is not distinct from bytes and c.source_sha256 is not distinct from hash)
 or (legacy_bytes is not null and c.source_text is not distinct from legacy_bytes and c.source_sha256 is not distinct from encode(sha256(convert_to(legacy_bytes,'UTF8')),'hex')))
 then raise exception 'FINANCE_IMMUTABLE_CAPACITY_CONFLICT' using errcode='23514';end if;`;
  return rendered
    .replace(decl, () => decl + 'legacy_bytes text;')
    .replace(original, () => replacement);
}
