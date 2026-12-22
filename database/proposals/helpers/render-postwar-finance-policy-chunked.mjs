// Source-only exact renderer. No DB connection, policy adoption, or grants.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export function renderPostwarFinancePolicyChunked(source) {
  if (
    createHash('sha256').update(source).digest('hex') !==
    'a75cd5dcf89a59fd163b731c5297c0a67feb1bdc4d40fb02f1bedf3af53ae803'
  )
    throw Error('FINANCE_POLICY_EXACT_SOURCE_REQUIRED');
  const start = " select (x->>'canonicalPayload')::jsonb into strict financial";
  const end =
    " policy_hash:=encode(sha256(convert_to(p_policy_text,'UTF8')),'hex');";
  const a = source.indexOf(start),
    b = source.indexOf(end, a);
  if (
    a < 0 ||
    b <= a ||
    source.indexOf(start, a + 1) >= 0 ||
    source.indexOf(end, b + 1) >= 0
  )
    throw Error('FINANCE_POLICY_EXACT_SPLICE_REQUIRED');
  const legacy = source.slice(a, b);
  const branch =
    ` if s.payload_storage='CHUNKED' then
  -- Existing #273 publisher seals exact A capacity from pinned originals.
  -- No new policy is inferred, no new principal or raw access is issued.
  if s.canonical_payload is not null or p is null or jsonb_typeof(p) is distinct from 'object'
   or p->>'schemaVersion' is distinct from 'finance-native-budget-policy-v1' or p->>'ruleRef' is distinct from 'FINANCE_ORDINARY_SELF_ADMINISTRATION_FULL_V1'
   or p->>'requestingOfficeId' is distinct from 'FINANCE' or p->>'programmeOwnerOfficeId' is distinct from 'FINANCE'
   or p->>'classification' is distinct from 'ORDINARY_DEPARTMENTAL' or p->>'funding' is distinct from 'FULL_UNCONDITIONAL'
   or p->'requiredApprovalOffices' is distinct from '["FINANCE"]'::jsonb or p->>'sourceDocumentSHA256' is distinct from 'sha256:'||p_normative_sha256
   or p->'normativeUnits' is distinct from '["FINANCE-U0247","FINANCE-U0252","FINANCE-U0265","FINANCE-U0295"]'::jsonb
   or p_normative_sha256 is distinct from '6152e2c87a5545e1c354c8a6dbe8b948bbfcb3d396ef54624d9326d0bc1b8385'
   or coalesce(p->>'countryId','') !~ '^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
   or coalesce(p->>'governmentEntityId','')='' or coalesce(p->>'currency','')=''
   or coalesce(p->>'validFromSimTime','') !~ '^(0|[1-9][0-9]*)$' or coalesce(p->>'validUntilSimTime','') !~ '^(0|[1-9][0-9]*)$'
   or coalesce(p->>'envelopeRef','')='' or coalesce(p->>'effectivePeriodRef','')=''
   or p_ref is null or p_issuer is null then raise exception 'FINANCE_POLICY_CHUNKED_EXACT_POLICY_FIELDS_REQUIRED' using errcode='23514';end if;
  if (p->>'validUntilSimTime')::numeric <= (p->>'validFromSimTime')::numeric then raise exception 'BUDGET_ACTUAL_GOVERNMENT_PERIOD_CURRENCY_REQUIRED' using errcode='23514';end if;
  perform 1 from world_v2.runtime_admission_publication_permit q where 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref and q.world_id=a.world_id and q.seed_fingerprint=a.seed_fingerprint and q.seed_id=a.seed_id and q.model_version=a.model_version and q.replay_binding=a.replay_binding and a.admitted_at_real>=q.valid_from and a.admitted_at_real<q.valid_until for share;
  if not found or exists(select from world_v2.runtime_admission_publication_revocation r join world_v2.runtime_admission_publication_permit q using(authorization_id) where 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref) then raise exception 'BUDGET_ACTUAL_OPENING_ADMISSION_REQUIRED' using errcode='42501';end if;
  if not exists(select 1 from pg_class where oid='world_v2.finance_budget_capacity_original'::regclass and relowner='world_v2_finance_budget_source_owner'::regrole)
   or exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) e where c.oid='world_v2.finance_budget_capacity_original'::regclass and e.grantee<>c.relowner)
   or (select count(*) from pg_trigger where tgrelid='world_v2.finance_budget_capacity_original'::regclass and tgname in('budget_capacity_original_immutable','budget_capacity_original_truncate_immutable') and tgenabled='O' and tgfoid='world_v2.finance_budget_original_immutable()'::regprocedure)<>2
   then raise exception 'FINANCE_POLICY_CHUNKED_IMMUTABLE_CAPACITY_REQUIRED' using errcode='23514';end if;
  select * into strict capacity from world_v2.finance_budget_capacity_original x where x.world_id=s.world_id and x.country_id=p->>'countryId' and x.seed_fingerprint=s.seed_fingerprint and x.admission_ref=a.admission_ref for share;
  if capacity.canonical_seed_sha256 is distinct from world_v2.finance_social_exact_chunked_opening_sha(s.world_id,s.seed_fingerprint)
   or capacity.source_sha256 is distinct from encode(sha256(convert_to(capacity.source_text,'UTF8')),'hex')
   or exists(select from world_v2.finance_budget_capacity_revocation x where x.capacity_ref=capacity.capacity_ref) then raise exception 'FINANCE_POLICY_CHUNKED_EXACT_CAPACITY_REQUIRED' using errcode='23514';end if;
  original:=capacity.source_text::jsonb;
  if original->>'schemaVersion' is distinct from 'finance-budget-capacity-source-v1' or original->>'worldId' is distinct from s.world_id
   or original->>'seedId' is distinct from s.seed_id or original->>'seedFingerprint' is distinct from s.seed_fingerprint
   or original->>'countryId' is distinct from p->>'countryId' or original->>'admissionRef' is distinct from a.admission_ref
   or original->>'canonicalSeedSha256' is distinct from 'sha256:'||capacity.canonical_seed_sha256
   or original->>'financialSourceId' is distinct from 'SOURCE_POSTWAR_FINANCIAL_V1'
   or original->>'financialOriginalsSha256' is distinct from 'sha256:39c2c3593bb07e84b1c67b8170d765a19c399c774ba004dd64d7339ae46db220'
   or original->>'governmentEntityId' is distinct from p->>'governmentEntityId'
   or original->'treasury'->'assetAccount'->>'ownerId' is distinct from p->>'governmentEntityId'
   or original->'treasury'->'assetAccount'->>'countryId' is distinct from p->>'countryId'
   or original->'treasury'->'assetAccount'->>'currency' is distinct from p->>'currency'
   or original->'treasury'->'liabilityAccount'->>'currency' is distinct from p->>'currency'
   then raise exception 'BUDGET_ACTUAL_GOVERNMENT_PERIOD_CURRENCY_REQUIRED' using errcode='23514';end if;
 else
` +
    legacy +
    ' end if;\n';
  const decl = 'country jsonb;policy_hash text;';
  if (source.split(decl).length !== 2)
    throw Error('FINANCE_POLICY_EXACT_DECL_REQUIRED');
  return (source.slice(0, a) + branch + source.slice(b)).replace(
    decl,
    () => 'country jsonb;capacity record;policy_hash text;',
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(
    renderPostwarFinancePolicyChunked(
      readFileSync(
        new URL('../finance-budget-custody.sql', import.meta.url),
        'utf8',
      ),
    ),
  );
