-- Source-only replacement: original #267 e327993e. No production execution.
-- Existing inline branch and original six hash/financial/recipe checks preserved.
-- Requires independently verified protected compact manifest and restricted reader.
create or replace function world_v2.register_postwar_industry_originals(p_world text,p_country text,p_checksums text,p_originals jsonb)
returns table(registration_ref text,facility_id text,document_sha256 text)language plpgsql security definer set search_path=pg_catalog as $$
declare compact jsonb;cm jsonb;cp jsonb; a world_v2.runtime_opening_admission%rowtype;s world_v2.opening_seed%rowtype;root json;opening_batches json;o json;op json;source_row json;source_payload json;source_document json;source_pins jsonb;region_mapping_bytes text;receipt_id text;operating_count integer:=0;financial_count integer:=0;receipt_count integer:=0;financial_payload jsonb;receipt jsonb;manifest jsonb;raw jsonb;f jsonb;recipe jsonb;recipe_count integer;plans jsonb;technology jsonb;license jsonb;regions jsonb;financial jsonb;roster jsonb;recon jsonb;pair text[];book jsonb;asset jsonb;liability jsonb;opening_batch jsonb;asset_leg jsonb;liability_leg jsonb;asset_id text;liability_id text;claim_id text;source_country text;key text;path text;expected text;body jsonb;body_text text;ref text;existing world_v2.postwar_industry_original%rowtype;country_rows integer;effective name;
begin
 effective:=case when current_setting('role')='none'then session_user else current_setting('role')::name end;
 if not pg_has_role(effective,'world_v2_industry_source_publisher','MEMBER')or pg_has_role(effective,'world_v2_industry_source_owner','MEMBER')then raise exception 'INDUSTRY_FIXED_PUBLISHER_REQUIRED'using errcode='42501';end if;
 perform set_config('econmind.industry_source_world',p_world,true);
 perform 1 from world_v2.world_head where world_id=p_world for share;if not found then raise exception 'INDUSTRY_WORLD_MISSING'using errcode='55000';end if;
 a:=world_v2.industry_source_admission(p_world);
 select * into strict s from world_v2.opening_seed where world_id=p_world;
 if s.payload_storage='CHUNKED' then
  if s.seed_fingerprint is distinct from a.seed_fingerprint or s.canonical_payload is not null then raise exception 'INDUSTRY_CANONICAL_SEED_MISMATCH'using errcode='23514';end if;
  compact:=world_v2.read_industry_compact_opening_country(p_world,p_country,s.seed_id,s.seed_fingerprint,a.admission_ref);
  cm:=compact->'manifest';cp:=compact->'country';
  if cp->>'countryId' is distinct from p_country or cm->>'world_id' is distinct from p_world or cm->>'seed_id' is distinct from s.seed_id or cm->>'seed_fingerprint' is distinct from s.seed_fingerprint
   or cm->>'physical_owner_original_sha256' is distinct from '57bfdec38a9a400991cb26362a99d33d7a81c8e6258c03460185e51501fb5ac5'
   or cm->>'source_checksums_sha256' is distinct from '88dd44478f97d2e8893a4f11b3aaf96e256bdb13248aca0d08f097fabe10d315'
   or cm->>'physical_mapping_sha256' is distinct from 'd2811910a9021e68fabe894504701d6dc8d88e362fc2354b0c826e3446456253'
   or cm->>'source_checksums_sha256' is distinct from encode(sha256(convert_to(p_checksums,'UTF8')),'hex')then raise exception 'INDUSTRY_COMPACT_ORIGINAL_DRIFT'using errcode='23514';end if;
  o:=json_build_object('sourceId',cm->>'operating_source_id','payloadHash',cm->>'operating_source_hash');
  receipt:=jsonb_build_object('worldId',p_world,'seedId',s.seed_id,'ownerOriginalSha256',cm->>'physical_owner_original_sha256','sourceChecksumsSha256',cm->>'source_checksums_sha256','mappingSha256',cm->>'physical_mapping_sha256');
  manifest:=p_checksums::jsonb;
  select jsonb_build_object('mappings',jsonb_agg(distinct jsonb_build_object('sourceRegionId',x->>'sourceRegionId','coreCountryId',p_country,'normalizedRegionId',x->>'normalizedRegionId'))) into regions from jsonb_array_elements(cp->'facilityMappings')x;
  select jsonb_build_object('sourceId',cm->>'financial_source_id','payloadHash',cm->>'financial_source_hash','canonicalPayload',jsonb_build_object('assembly',jsonb_build_object('countries',jsonb_build_array(jsonb_build_object('countryId',p_country,'roster',cp->'roster'))),'reconciliations',jsonb_build_array(jsonb_build_object('countryId',p_country,'denominations',jsonb_agg(jsonb_build_object('field',case x->>'kind' when 'OPERATOR_BANK_DEPOSIT' then 'businessBankDeposits' else 'householdBankDeposits' end,'localBookValue',case when x->>'zeroOriginal'='true' then jsonb_build_object('amount','0','currency',x->>'currency') else x->'book' end)))))) into financial from jsonb_array_elements(cp->'depositPairs')x;
  select coalesce(jsonb_agg(jsonb_build_object('batchId',b.batch_id,'sourceId',cm->>'financial_source_id','legs',b.legs)),'[]')::json into opening_batches
  from (select x->>'batchId' batch_id,jsonb_agg(l.leg) legs from jsonb_array_elements(cp->'depositPairs')x cross join lateral (values(x->'assetLeg'),(x->'liabilityLeg'))l(leg) where x->>'zeroOriginal' is distinct from 'true' group by x->>'batchId')b;
 else
 if s.seed_fingerprint<>a.seed_fingerprint or s.seed_fingerprint<>'sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||s.canonical_payload,'UTF8')),'hex')then raise exception 'INDUSTRY_CANONICAL_SEED_MISMATCH'using errcode='23514';end if;
 -- Offline publisher only: retain the admitted seed and large operating
 -- payload as JSON text. Never build a jsonb tree/aggregate of the full seed,
 -- all source envelopes, or all carrier documents. Only selected small
 -- financial/receipt/region/batch originals below become jsonb.
 root:=s.canonical_payload::json;
 for source_row in select value from json_array_elements(root->'sources')loop
  source_payload:=(source_row->>'canonicalPayload')::json;
  if source_payload->>'schemaVersion'='postwar-operating-genesis-seed-source-v1'then
   operating_count:=operating_count+1;op:=source_payload;
   o:=json_build_object('sourceId',source_row->>'sourceId','payloadHash',source_row->>'payloadHash');
  elsif source_payload->>'schemaVersion'='adopted-financial-opening-source-v2'then
   financial_count:=financial_count+1;financial:=source_row::jsonb;
  end if;
 end loop;
 source_row:=null;source_payload:=null;
 opening_batches:=root->'financialBatches';root:=null;s.canonical_payload:=null;
 if operating_count<>1 then raise exception 'INDUSTRY_EXACT_OPERATING_SOURCE_REQUIRED'using errcode='23514';end if;
 if financial_count<>1 then raise exception 'INDUSTRY_EXACT_FINANCIAL_SOURCE_REQUIRED'using errcode='23514';end if;
 receipt_id:=op->'carrier'->>'physicalServiceReceiptDocumentId';
 source_pins:=(op->'carrier'->'sourcePins')::jsonb;
 region_mapping_bytes:=op->'carrier'->'selectedSource'->>'regionMappingBytes';
 for source_document in select value from json_array_elements(op->'carrier'->'documents')loop
  if source_document->>'documentId'=receipt_id then
   if source_document->>'sha256'is distinct from encode(sha256(convert_to(source_document->>'bytes','UTF8')),'hex')then raise exception 'INDUSTRY_PHYSICAL_OWNER_ORIGINAL_MISSING'using errcode='23514';end if;
   receipt_count:=receipt_count+1;receipt:=(source_document->>'bytes')::jsonb;
  end if;
 end loop;
 source_document:=null;op:=null;
 if receipt_count<>1 then raise exception 'INDUSTRY_PHYSICAL_OWNER_ORIGINAL_MISSING'using errcode='23514';end if;
 if receipt is null or receipt->>'worldId' is distinct from p_world or receipt->>'seedId' is distinct from s.seed_id or receipt->>'ownerOriginalSha256' is distinct from '57bfdec38a9a400991cb26362a99d33d7a81c8e6258c03460185e51501fb5ac5'then raise exception 'INDUSTRY_PHYSICAL_OWNER_ORIGINAL_MISSING'using errcode='23514';end if;
 if receipt->>'sourceChecksumsSha256' is distinct from '88dd44478f97d2e8893a4f11b3aaf96e256bdb13248aca0d08f097fabe10d315' or receipt->>'mappingSha256' is distinct from 'd2811910a9021e68fabe894504701d6dc8d88e362fc2354b0c826e3446456253' or receipt->>'mappingSha256' is distinct from source_pins->>'mapping' or encode(sha256(convert_to(region_mapping_bytes,'UTF8')),'hex') is distinct from source_pins->>'regionMapping' or receipt->>'sourceChecksumsSha256' is distinct from encode(sha256(convert_to(p_checksums,'UTF8')),'hex')then raise exception 'INDUSTRY_CHECKSUMS_ORIGINAL_DRIFT'using errcode='23514';end if;manifest:=p_checksums::jsonb;
 regions:=region_mapping_bytes::jsonb;
 end if;
 if jsonb_typeof(p_originals) is distinct from 'object'or(select count(*)from jsonb_object_keys(p_originals))<>6 then raise exception 'INDUSTRY_FIXED_ORIGINAL_SET_REQUIRED'using errcode='23514';end if;
 foreach key in array array['facilities','recipes','production-plans','technology-proposals','license-proposals','commodity-catalog']loop
  path:='data/'||key||'.json';select count(*),min(x->>'sha256')into country_rows,expected from jsonb_array_elements(manifest)x where x->>'path'=path;
  if country_rows<>1 or jsonb_typeof(p_originals->key) is distinct from 'string'or expected is distinct from encode(sha256(convert_to(p_originals->>key,'UTF8')),'hex')then raise exception 'INDUSTRY_PINNED_ORIGINAL_DRIFT:%',key using errcode='23514';end if;
 end loop;

 select count(distinct x->>'countryId'),min(x->>'countryId')into country_rows,source_country from jsonb_array_elements((p_originals->>'facilities')::jsonb)x join jsonb_array_elements(regions->'mappings')m on m->>'sourceRegionId'=x->>'regionId'where m->>'coreCountryId'=p_country;
 if country_rows<>1 then raise exception 'INDUSTRY_EXACT_COUNTRY_MAPPING_REQUIRED'using errcode='23514';end if;
 if s.payload_storage='CHUNKED' and source_country is distinct from cp->>'sourceCountryId' then raise exception 'INDUSTRY_COMPACT_COUNTRY_MAPPING_DRIFT'using errcode='23514';end if;
 financial_payload:=(financial->>'canonicalPayload')::jsonb;
 select c->'roster'into roster from jsonb_array_elements(financial_payload->'assembly'->'countries')c where c->>'countryId'=p_country;
 select c into recon from jsonb_array_elements(financial_payload->'reconciliations')c where c->>'countryId'=p_country;
 if roster is null or recon is null then raise exception 'INDUSTRY_EXACT_FINANCIAL_SOURCE_REQUIRED'using errcode='23514';end if;
 -- Classification is derived only from actual original opening pair and its
 -- source contract; caller supplies no payment-account / classification flag.
 foreach pair slice 1 in array array[['OPERATOR_BANK_DEPOSIT','BUSINESS_DEPOSIT','businessBankDeposits','operator'],['HOUSEHOLD_BANK_DEPOSIT','HOUSEHOLD_DEPOSIT','householdBankDeposits','households']]loop
  select d->'localBookValue'into book from jsonb_array_elements(recon->'denominations')d where d->>'field'=pair[3];
  if book is null then raise exception 'INDUSTRY_DEPOSIT_SOURCE_VALUE_MISSING'using errcode='23514';end if;
  if(book->>'amount')::numeric=0 then continue;end if;
  asset_id:='ACCOUNT_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(p_world,p_country,pair[2]||'_ASSET',book->>'currency')),'UTF8')),'hex'));
  liability_id:='ACCOUNT_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(p_world,p_country,pair[2]||'_LIABILITY',book->>'currency')),'UTF8')),'hex'));
  claim_id:='CLAIM_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(p_world,p_country,pair[2],book->>'currency')),'UTF8')),'hex'));
  select b::jsonb into opening_batch from json_array_elements(opening_batches)b where b->>'sourceId'=financial->>'sourceId'and exists(select 1 from json_array_elements(b->'legs')l where l->'account'->>'accountId'=asset_id);
  select l into asset_leg from jsonb_array_elements(opening_batch->'legs')l where l->'account'->>'accountId'=asset_id;
  select l into liability_leg from jsonb_array_elements(opening_batch->'legs')l where l->'account'->>'accountId'=liability_id;
  asset:=asset_leg->'account';liability:=liability_leg->'account';
  if asset is null or liability is null or asset->>'accountClass'<>'ASSET'or liability->>'accountClass'<>'LIABILITY'or asset->>'ownerId'<>roster->>pair[4]or liability->>'ownerId'<>roster->>'bank'or asset->>'countryId'<>p_country or liability->>'countryId'<>p_country or asset->>'claimId'<>claim_id or liability->>'claimId'<>claim_id or asset->>'counterpartyEntityId'<>roster->>'bank'or liability->>'counterpartyEntityId'<>roster->>pair[4]or asset->>'currency'<>book->>'currency'or liability->>'currency'<>book->>'currency'or asset_leg->>'direction'<>'DEBIT'or liability_leg->>'direction'<>'CREDIT'or asset_leg->>'counterpartLegId'<>liability_leg->>'legId'or liability_leg->>'counterpartLegId'<>asset_leg->>'legId'or(asset_leg->'amount'->>'amount')::numeric<>(book->>'amount')::numeric or(liability_leg->'amount'->>'amount')::numeric<>(book->>'amount')::numeric then raise exception 'INDUSTRY_EXACT_ORIGINAL_DEPOSIT_PAIR_REQUIRED'using errcode='23514';end if;
  insert into world_v2.postwar_industry_deposit_original values(p_world,p_country,pair[1],s.seed_fingerprint,a.admission_ref,financial->>'sourceId',financial->>'payloadHash',asset,liability,(book->>'amount')::numeric)on conflict(world_id,country_id,kind)do nothing;
  if not exists(select 1 from world_v2.postwar_industry_deposit_original d where d.world_id=p_world and d.country_id=p_country and d.kind=pair[1]and d.seed_fingerprint=s.seed_fingerprint and d.admission_ref=a.admission_ref and d.asset_account=asset and d.liability_account=liability and d.opening_amount=(book->>'amount')::numeric and d.financial_source_id=financial->>'sourceId'and d.financial_source_hash=financial->>'payloadHash')then raise exception 'INDUSTRY_DEPOSIT_REGISTRATION_CONFLICT'using errcode='23514';end if;
 end loop;
 if s.payload_storage='CHUNKED' and (select count(*) from jsonb_array_elements((p_originals->>'facilities')::jsonb)x where x->>'countryId'=source_country and x->>'recipeId' is not null)<>jsonb_array_length(cp->'facilityMappings')then raise exception 'INDUSTRY_COMPACT_FACILITY_COUNT_DRIFT'using errcode='23514';end if;
 for f in select x from jsonb_array_elements((p_originals->>'facilities')::jsonb)x where x->>'countryId'=source_country and x->>'recipeId'is not null loop
  select count(*),jsonb_agg(x)->0 into recipe_count,recipe from jsonb_array_elements((p_originals->>'recipes')::jsonb)x where x->>'id'=f->>'recipeId';
  if recipe_count<>1 or recipe->>'commodityId'<>f->>'commodityId'then raise exception 'INDUSTRY_EXACT_RECIPE_ORIGINAL_REQUIRED'using errcode='23514';end if;
  select coalesce(jsonb_agg(x),'[]')into plans from jsonb_array_elements((p_originals->>'production-plans')::jsonb)x where x->>'countryId'=source_country and x->>'commodityId'=f->>'commodityId';
  select coalesce(jsonb_agg(x),'[]')into technology from jsonb_array_elements((p_originals->>'technology-proposals')::jsonb)x where x->>'countryId'=source_country and x->>'scope'=f->>'commodityId';
  select coalesce(jsonb_agg(x),'[]')into license from jsonb_array_elements((p_originals->>'license-proposals')::jsonb)x where x->>'countryId'=source_country and x->>'id'=f->>'licenseIdProposal';
  select m into raw from jsonb_array_elements(regions->'mappings')m where m->>'coreCountryId'=p_country and m->>'sourceRegionId'=f->>'regionId';
  if raw is null then raise exception 'INDUSTRY_FACILITY_REGION_ORIGINAL_MISSING'using errcode='23514';end if;
  if s.payload_storage='CHUNKED' and not exists(select 1 from jsonb_array_elements(cp->'facilityMappings')x where x->>'facilityId'=f->>'id' and x->>'sourceRegionId'=f->>'regionId' and x->>'normalizedRegionId'=raw->>'normalizedRegionId' and x->>'recipeId'=f->>'recipeId' and x->>'commodityId'=f->>'commodityId')then raise exception 'INDUSTRY_COMPACT_FACILITY_MAPPING_DRIFT'using errcode='23514';end if;
  body:=jsonb_build_object('schemaVersion','postwar-industry-originals.v1','worldId',p_world,'countryId',p_country,'locationId',raw->>'normalizedRegionId','operatorId',roster->>'operator','bankId',roster->>'bank','sourceFacility',f,'recipe',recipe,'productionPlans',plans,'technologyProposals',technology,'licenseProposals',license,'commodityCatalog',(p_originals->>'commodity-catalog')::jsonb,'ownerRule','D04_5_1_EXISTING_OP_SITE_SCOPE_NOT_TRANSFERABLE_TECH_LICENSE','ownerOriginalSha256',receipt->>'ownerOriginalSha256','sourcePointers',jsonb_build_object('facilities','data/facilities.json[id]','recipes','data/recipes.json[id]','productionPlans','data/production-plans.json[countryId,commodityId]'),'dataNature','PINNED_SOURCE_ORIGINALS_NOT_OPERATION_APPROVAL');body_text:=body::text;
  ref:='INDUSTRY_REG_'||upper(encode(sha256(convert_to(jsonb_build_array(p_world,p_country,f->>'id',s.seed_fingerprint,a.admission_ref,encode(sha256(convert_to(body_text,'UTF8')),'hex'))::text,'UTF8')),'hex'));
  insert into world_v2.postwar_industry_original(world_id,country_id,facility_id,registration_ref,seed_fingerprint,admission_ref,operating_source_id,operating_source_hash,checksums_sha256,owner_original_sha256,document_text,document_sha256)values(p_world,p_country,f->>'id',ref,s.seed_fingerprint,a.admission_ref,o->>'sourceId',o->>'payloadHash',receipt->>'sourceChecksumsSha256',receipt->>'ownerOriginalSha256',body_text,encode(sha256(convert_to(body_text,'UTF8')),'hex'))on conflict on constraint postwar_industry_original_pkey do nothing;
  select * into strict existing from world_v2.postwar_industry_original d where d.world_id=p_world and d.country_id=p_country and d.facility_id=f->>'id';if existing.registration_ref<>ref then raise exception 'INDUSTRY_ORIGINAL_REGISTRATION_CONFLICT'using errcode='23514';end if;
  return query select ref,f->>'id',existing.document_sha256;
 end loop;
end;$$;
