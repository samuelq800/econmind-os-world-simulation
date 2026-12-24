-- REVIEW ONLY. Derived from the original registrar, INLINE path retained.
-- Separate protected owner-only compact reader EXECUTE review remains mandatory.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'BENEFICIAL_RENT_CHUNKED_REGISTRAR_REVIEW_ONLY_UNBOUND'; END $review_only$;
create or replace function world_v2.register_postwar_beneficial_rent_source(p_world text,p_bundle text,p_sha text)returns integer language plpgsql security definer set search_path=pg_catalog as $$
declare compact_scope jsonb; compact_row jsonb; is_chunked boolean:=false; a world_v2.runtime_opening_admission%rowtype;b jsonb;s world_v2.opening_seed%rowtype;r jsonb;o jsonb;n integer:=0;reg text;original json;selected_sources jsonb;selected_batches jsonb;source_row jsonb;seed_sha text;old world_v2.postwar_beneficial_rent_source%rowtype;begin
 perform world_v2.beneficial_rent_role('world_v2_beneficial_rent_source_publisher');a:=world_v2.beneficial_rent_admission(p_world);if a.world_id is null then raise exception 'BENEFICIAL_RENT_REAL_ADMISSION_REQUIRED'using errcode='55000';end if;
 if p_bundle is null or octet_length(p_bundle)>4194304 or p_sha is distinct from encode(sha256(convert_to(p_bundle,'UTF8')),'hex')then raise exception 'BENEFICIAL_RENT_EXACT_BUNDLE_REQUIRED'using errcode='23514';end if;b:=p_bundle::jsonb;
 if b->>'schemaVersion'<>'postwar-beneficial-housing-rent-source-v1'or b->>'worldId'<>p_world or b->>'seedId'<>a.seed_id or b->>'seedFingerprint'<>a.seed_fingerprint or jsonb_typeof(b->'receipts')<>'array'or jsonb_array_length(b->'receipts')not between 1 and 70 then raise exception 'BENEFICIAL_RENT_EXACT_ADMITTED_BUNDLE_REQUIRED'using errcode='23514';end if;
 select canonical_payload into strict s.canonical_payload from world_v2.opening_seed where world_id=p_world;
 -- CHUNKED production does not expose the 125 MB seed. The original protected
 -- scope reader validates the sealed official source and real admission; this
 -- caller still supplies and hashes the exact existing canonical receipt bundle.
 is_chunked:=s.canonical_payload is null;
 if is_chunked then
  compact_scope:=world_v2.read_beneficial_rent_compact_scope(p_world,a.seed_id,a.seed_fingerprint,a.admission_ref,p_sha,octet_length(p_bundle));
  if compact_scope->>'parent_seed_fingerprint' is distinct from b->>'parentSeedFingerprint'
   or compact_scope->>'bundle_sha256' is distinct from p_sha
   or jsonb_typeof(compact_scope->'scope_tuples') is distinct from 'array'
   or jsonb_array_length(compact_scope->'scope_tuples')<>70
   or jsonb_array_length(b->'receipts')<>70
   then raise exception 'BENEFICIAL_RENT_COMPACT_EXACT_COMPLETE_BUNDLE_REQUIRED' using errcode='23514';end if;
  seed_sha:=compact_scope->>'canonical_seed_sha256';
 else
 -- Keep the large admitted seed as JSON text. Materialize only the selected
 -- small rent originals and batch identities once, never the entire JSONB
 -- seed once per country. Raw admitted bytes still determine seed_sha.
 seed_sha:=encode(sha256(convert_to(s.canonical_payload,'UTF8')),'hex');
 original:=s.canonical_payload::json;s.canonical_payload:=null;
 select coalesce(json_agg(x),'[]'::json)::jsonb into selected_sources
 from json_array_elements(original->'sources')x
 where x->>'sourceVersion'='POSTWAR_BENEFICIAL_HOUSING_V1'and exists(select 1 from jsonb_array_elements(b->'receipts')q where q->>'supplementalSourceId'=x->>'sourceId');
 select coalesce(jsonb_agg(jsonb_build_object('batchId',x->>'batchId','sourceId',x->>'sourceId')),'[]'::jsonb)into selected_batches
 from json_array_elements(original->'financialBatches')x
 where exists(select 1 from jsonb_array_elements(b->'receipts')q where q->>'reclassificationBatchId'=x->>'batchId'and q->>'supplementalSourceId'=x->>'sourceId');
 original:=null;
 end if;
 for r in select value from jsonb_array_elements(b->'receipts')loop
  if r->>'countryId'!~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'or r->>'worldId'<>p_world or r->>'seedId'<>a.seed_id or r->>'parentSeedFingerprint'<>b->>'parentSeedFingerprint'or r->>'rentPaidAtOpening'<>'0'or r->>'rentAccruedAtOpening'<>'0'or r->>'newLegalClaims'<>'false'then raise exception 'BENEFICIAL_RENT_EXACT_UNPAID_RIGHTS_REQUIRED'using errcode='23514';end if;
  if is_chunked then
   select x into strict compact_row from jsonb_array_elements(compact_scope->'scope_tuples')x where x->>0=r->>'countryId';
   if compact_row->>1 is distinct from r->>'fingerprint'
    or compact_row->>2 is distinct from r->>'supplementalSourceId'
    or compact_row->>4 is distinct from r->>'reclassificationBatchId'
    or compact_row->>5 is distinct from encode(sha256(convert_to(world_v2.beneficial_rent_compact_canonical_json(r),'UTF8')),'hex')
    or r->>'worldId' is distinct from p_world or r->>'seedId' is distinct from a.seed_id
    or r->>'parentSeedFingerprint' is distinct from b->>'parentSeedFingerprint'
    or r->>'rentPaidAtOpening' is distinct from '0' or r->>'rentAccruedAtOpening' is distinct from '0'
    or r->>'newLegalClaims' is distinct from 'false'
    then raise exception 'BENEFICIAL_RENT_COMPACT_ORIGINAL_RECEIPT_MISMATCH' using errcode='23514';end if;
   source_row:=jsonb_build_object('payloadHash',compact_row->>3);
  else
  select x into strict source_row from jsonb_array_elements(selected_sources)x where x->>'sourceId'=r->>'supplementalSourceId'and x->>'sourceVersion'='POSTWAR_BENEFICIAL_HOUSING_V1';
  o:=(source_row->>'canonicalPayload')::jsonb;
  if o->>'parentSeedFingerprint'<>b->>'parentSeedFingerprint'or o->>'countryId'<>r->>'countryId'or o->'leases'is distinct from r->'leases'or o->'groups'is distinct from r->'groups'or o->'subaccounts'is distinct from r->'subaccounts'or not exists(select 1 from jsonb_array_elements(selected_batches)x where x->>'batchId'=r->>'reclassificationBatchId'and x->>'sourceId'=r->>'supplementalSourceId')then raise exception 'BENEFICIAL_RENT_ACTUAL_SEED_RIGHTS_AND_BATCH_REQUIRED'using errcode='23514';end if;
  end if;
  reg:='BENEFICIAL_RENT_'||upper(encode(sha256(convert_to(jsonb_build_array(p_world,r->>'countryId',a.seed_fingerprint,p_sha)::text,'UTF8')),'hex'));
  insert into world_v2.postwar_beneficial_rent_source select p_world,r->>'countryId',reg,a.seed_id,a.seed_fingerprint,b->>'parentSeedFingerprint',a.admission_ref,seed_sha,p_sha,r->>'fingerprint',r::text,r->>'supplementalSourceId',source_row->>'payloadHash'on conflict(world_id,country_id)do nothing;
  select * into strict old from world_v2.postwar_beneficial_rent_source where world_id=p_world and country_id=r->>'countryId';if old.registration_ref<>reg then raise exception 'BENEFICIAL_RENT_SOURCE_CONFLICT'using errcode='23514';end if;
  if is_chunked and (old.seed_id,old.seed_fingerprint,old.parent_seed_fingerprint,old.admission_ref,old.canonical_seed_sha256,old.bundle_sha256,old.receipt_fingerprint,old.receipt_bytes,old.source_id,old.source_payload_hash)
    is distinct from (a.seed_id,a.seed_fingerprint,b->>'parentSeedFingerprint',a.admission_ref,seed_sha,p_sha,r->>'fingerprint',r::text,r->>'supplementalSourceId',source_row->>'payloadHash') then
     raise exception 'BENEFICIAL_RENT_COMPACT_SOURCE_CONFLICT' using errcode='23514';end if;n:=n+1;
 end loop;
 if is_chunked and n<>70 then raise exception 'BENEFICIAL_RENT_COMPACT_EXACT_COUNTRY_COUNT_REQUIRED' using errcode='23514';end if;
 if (select count(*)from world_v2.postwar_beneficial_rent_source x where x.world_id=p_world and x.bundle_sha256=p_sha)<>n then raise exception 'BENEFICIAL_RENT_COMPLETE_BUNDLE_REQUIRED'using errcode='23514';end if;return n;
end;$$;
COMMIT;
