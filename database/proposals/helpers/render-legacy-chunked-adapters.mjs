/** Generic pure adapter generator. Supply the exact reviewed original public
 * function BODY and expected SHA256 from a protected review manifest.
 * Returns body text only: no actual owner, ACL, protected run id, DB connection
 * or deployment. The caller must verify original definition/owner/ACL and use
 * existing native authorization to review the replacement. */
import { createHash } from 'node:crypto';
const hash = (x) => createHash('sha256').update(x).digest('hex');
const need = (ok, m) => {
  if (!ok) throw Error('CHUNKED_ADAPTER_' + m);
};
function exactIndex(body, s, from = 0) {
  const at = body.indexOf(s, from);
  need(at >= 0 && body.indexOf(s, at + s.length) < 0, 'SOURCE_ANCHOR');
  return at;
}
function replaceExact(body, old, advanced) {
  const i = exactIndex(body, old);
  return body.slice(0, i) + advanced + body.slice(i + old.length);
}
function branch(body, start, end, advanced) {
  const a = exactIndex(body, start),
    b = exactIndex(body, end, a + start.length);
  need(b > a, 'SOURCE_ORDER');
  return (
    body.slice(0, a) +
    advanced +
    body.slice(a, b) +
    ' END IF;\n' +
    body.slice(b)
  );
}
export function renderLegacyChunkedAdapter({
  kind,
  body,
  reviewedOriginalBodySha256,
}) {
  need(
    typeof body === 'string' &&
      /^[a-f0-9]{64}$/u.test(reviewedOriginalBodySha256) &&
      hash(body) === reviewedOriginalBodySha256,
    'SOURCE_DIGEST',
  );
  if (kind === 'inventory')
    return replaceExact(
      body,
      "or exists (select 1 from world_v2.opening_seed s, lateral jsonb_array_elements(s.canonical_payload::jsonb->'inventoryEntries') e\n      where s.world_id = row_value.world_id and e->'account'->>'batchId' = output_account->>'batchId')",
      "or world_v2.opening_inventory_batch_exists_v2(row_value.world_id,output_account->>'batchId')",
    );
  if (kind === 'finance-policy')
    return branch(
      body,
      " select (x->>'canonicalPayload')::jsonb into strict financial",
      " if p->>'governmentEntityId'",
      ` IF s.payload_storage='CHUNKED' THEN
 -- Existing rule checks must reject SQL NULL as well as wrong values. This
 -- branch changes no rule, policy, funding, term or existing INLINE behavior.
 IF p is null OR jsonb_typeof(p) IS DISTINCT FROM 'object'
 OR p->>'schemaVersion' IS DISTINCT FROM 'finance-native-budget-policy-v1'
 OR p->>'ruleRef' IS DISTINCT FROM 'FINANCE_ORDINARY_SELF_ADMINISTRATION_FULL_V1'
 OR p->>'requestingOfficeId' IS DISTINCT FROM 'FINANCE'
 OR p->>'programmeOwnerOfficeId' IS DISTINCT FROM 'FINANCE'
 OR p->>'classification' IS DISTINCT FROM 'ORDINARY_DEPARTMENTAL'
 OR p->>'funding' IS DISTINCT FROM 'FULL_UNCONDITIONAL'
 OR p->'requiredApprovalOffices' IS DISTINCT FROM '["FINANCE"]'::jsonb
 OR p_normative_sha256 IS DISTINCT FROM '6152e2c87a5545e1c354c8a6dbe8b948bbfcb3d396ef54624d9326d0bc1b8385'
 OR p->>'sourceDocumentSHA256' IS DISTINCT FROM 'sha256:'||p_normative_sha256
 OR p->'normativeUnits' IS DISTINCT FROM '["FINANCE-U0247","FINANCE-U0252","FINANCE-U0265","FINANCE-U0295"]'::jsonb
 OR coalesce(p->>'governmentEntityId','')='' OR coalesce(p->>'currency','')=''
 OR coalesce(p->>'countryId','')='' OR coalesce(p->>'envelopeRef','')='' OR coalesce(p->>'effectivePeriodRef','')=''
 OR coalesce(p->>'validFromSimTime','')!~'^(0|[1-9][0-9]*)$'
 OR coalesce(p->>'validUntilSimTime','')!~'^(0|[1-9][0-9]*)$'
 OR p_ref IS NULL OR p_issuer IS NULL
 THEN RAISE EXCEPTION 'BUDGET_CHUNKED_EXACT_POLICY_FIELDS_REQUIRED' USING ERRCODE='23514';END IF;
 SELECT jsonb_build_object('government',i.government_entity_id),jsonb_build_object('localCurrency',i.currency)
 INTO STRICT roster,country
 FROM world_v2.read_opening_finance_identity_v2(s.world_id,p->>'countryId',s.seed_fingerprint) i;
 ELSE\n`,
    );
  if (kind === 'social-single')
    return branch(
      body,
      ' select count(*),jsonb_agg(x)->0 into c,o',
      ' insert into world_v2.social_operating_source_registration',
      ` IF s.payload_storage='CHUNKED' THEN
 SELECT jsonb_build_object('sourceId',i.source_id,'payloadHash',i.source_payload_hash) INTO STRICT o
 FROM world_v2.read_opening_social_roster_v2(p_world,s.seed_fingerprint) i WHERE i.country_id=p_country;
 ELSE\n`,
    );
  if (kind === 'social-world')
    return branch(
      body,
      ' select count(*),jsonb_agg(x)->0 into c,o',
      ' if jsonb_typeof(countries)',
      ` IF s.payload_storage='CHUNKED' THEN
 SELECT jsonb_build_object('sourceId',min(i.source_id),'payloadHash',min(i.source_payload_hash)),
 jsonb_agg(jsonb_build_object('countryId',i.country_id) ORDER BY i.country_id)
 INTO o,countries
 FROM world_v2.read_opening_social_roster_v2(p_world,s.seed_fingerprint) i
 HAVING count(*)>0 AND count(DISTINCT i.source_id)=1 AND count(DISTINCT i.source_payload_hash)=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'SOCIAL_CANONICAL_COUNTRIES_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSE\n`,
    );
  throw Error('CHUNKED_ADAPTER_KIND_UNSUPPORTED');
}
