-- Exact official seed derivative; generator pins every country capsule from
-- the verified 125 MB original. No persistent second source-of-truth table.
-- Preserve the legacy full-seed native publisher, and only use this explicitly
-- typed path for the reviewed Season 1 DUAL_ADMIN_NATIVE admission.
BEGIN;
CREATE FUNCTION world_v2.publish_season1_finance_capacity_capsule(p_country text,p_admission_ref text,p_capsule text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE effective name; expected text; c jsonb; m jsonb; a jsonb; x jsonb; funding jsonb; total numeric; quantity bigint;
  body jsonb; bytes text; row_hash text; ref text; old world_v2.finance_budget_capacity_original%ROWTYPE;
BEGIN
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 IF NOT pg_has_role(effective,'world_v2_finance_budget_source_publisher','MEMBER')
 OR pg_has_role(effective,'world_v2_finance_budget_source_reader','MEMBER')
 OR pg_has_role(effective,'world_v2_finance_budget_source_owner','MEMBER')
 OR EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=effective AND (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication))
 THEN RAISE EXCEPTION 'BUDGET_CONTROLLED_CAPACITY_PUBLISHER_REQUIRED' USING ERRCODE='42501'; END IF;
 expected:= CASE p_country
 WHEN 'COUNTRY_01' THEN '90f7d77a354371e7d8bc69679be2d78e3d425901ef280f8a63b60099aa9e9000'
 WHEN 'COUNTRY_02' THEN '15f9101475fc9bbd4c03a6f1f45cd44203352b7e551d44ff1ee367b0dc988c05'
 WHEN 'COUNTRY_03' THEN '492a3e327643efe80102e1cc48182d9e8237cad7a183dd716bcdaf8ffa17b5e4'
 WHEN 'COUNTRY_04' THEN 'adf84ac90ba2e59d565a2cbe53724c71380ea477d5054d3fdfe96e78fa069d9c'
 WHEN 'COUNTRY_05' THEN '37e82f3bd64dfcdbf73d6c7ac42f558c025629edd67a33852c4950a773cff457'
 WHEN 'COUNTRY_06' THEN 'c33630fecddf11dad8fb1c507405aacbc10a0604dec2ca7c8b023a05b0be1359'
 WHEN 'COUNTRY_07' THEN '406c4dd3665924803aa213549608948c82f60d5b56c00222f414aae7e3f76ced'
 WHEN 'COUNTRY_08' THEN '3f4326a48b12559bb38268fd06f87fc30515a44e72e1551e20fce84177b06f3b'
 WHEN 'COUNTRY_09' THEN 'e5014a20d881c9a11c7c7b3a01690cc6dd5cb0bf73aa27eab6ff455fdec2d36f'
 WHEN 'COUNTRY_10' THEN 'a24916b264e7d82fcb0b93c3c7395043e16a4a8021b935ded1b3badc72e7c583'
 WHEN 'COUNTRY_11' THEN '2d10876980e2f9eb549e103df36bf9d617a13890c8b01bcf71e7bb3ef310ebc2'
 WHEN 'COUNTRY_12' THEN '03c7537f915db1f23a1245f72878c3dd7eef6db45dd23be35d8797f4fade08ae'
 WHEN 'COUNTRY_13' THEN '99181b8248c032845251dd9f13b201369033d288cee3f020d13eb0046e40c58a'
 WHEN 'COUNTRY_14' THEN 'bf29b7aa0e98507201ef55e6f427fc2c31f35ced990001d8f91bb529b25fd223'
 WHEN 'COUNTRY_15' THEN '25b5e978bed67cf941c39f1f754465a9098fe8e507beebbea49f4386162eefb4'
 WHEN 'COUNTRY_16' THEN '0b0d90401c98a5f73b0e18ab1696e41f68e4779a6377e4e673ae8d1c48070cf6'
 WHEN 'COUNTRY_17' THEN '63ca72b1a60d4aa5a790d96c2ac18225212c188389aaff0d5d492a7a7f0b221b'
 WHEN 'COUNTRY_18' THEN '3138ff537b9fd7decf2dfc623721a5195502796209da413e94d95100fc293d43'
 WHEN 'COUNTRY_19' THEN 'e96c63b1d9789ed185b5d6ecb6a97a814e33b7f32e27991582c28511eedab7d4'
 WHEN 'COUNTRY_20' THEN 'f1a4686dd213c7efcb9d4afba48c1cc7c547b8cd3a62a6b6af650eac0b397c99'
 WHEN 'COUNTRY_21' THEN 'c08e8bf00d18ff0e6de41da8d8565a7fbb62b92e0ba0274bcde958a4a1a04a9c'
 WHEN 'COUNTRY_22' THEN '00b05b24f36cf22129736a192cd6b71a6548039a8f1b73be81a514ab8c18628f'
 WHEN 'COUNTRY_23' THEN '2963d4125fd7abf2c80f9ce58effdcee7fc0c245731071a9cf9de72bd8302c1d'
 WHEN 'COUNTRY_24' THEN 'bd1a093ab62e3c4ad7b0effd5200b22b2f80a6b46a20bae4db66851ef7a27b06'
 WHEN 'COUNTRY_25' THEN '63235162bb44e9f4af919f2bc050fc4915f48f98f8cdba55ea42183c78555c59'
 WHEN 'COUNTRY_26' THEN '3b5288b8a86678148d499367c57f3e27cc17b5b5b4413a84d093541afe59e941'
 WHEN 'COUNTRY_27' THEN '3dfd6215ebf9c5a87965bb31360dd130a8a4f011e10fdc5e086661fc2aafe260'
 WHEN 'COUNTRY_28' THEN '87995f48d75123781f21ebea9fdd496a9470cef9dfd002d5e01b370e22bc353c'
 WHEN 'COUNTRY_29' THEN '3595f500ae632dd1dcc5e9a9722760a391a152a158fe466378ae5085296d0be2'
 WHEN 'COUNTRY_30' THEN 'f2a5e2b10d11041a9d53fe7da9a3ba4f2fc0f0c355f6599f89425adffc7a27b2'
 WHEN 'COUNTRY_31' THEN 'badaf144e3fd5861be4bc2afdb57a84448b9ad951da2dffc86ece4419e07e31a'
 WHEN 'COUNTRY_32' THEN 'cd4fbe3620ace15045a24c4468e5691197d23f82161f1f7ab4be9f3bef8ec5fe'
 WHEN 'COUNTRY_33' THEN '583f226a53d30d35623223cdc52b1452d6a1389c0bced819d7fcf1152148cb13'
 WHEN 'COUNTRY_34' THEN '64038fb1d83b2c4642960a4d42919b05a6d756105a7b3b6e1c9351e9d8dd4753'
 WHEN 'COUNTRY_35' THEN '5eb2db90331a7c88fd60a05fa4d790fb3c8a0a5a2a14692d40156444295c2dbd'
 WHEN 'COUNTRY_36' THEN 'ff0c9c3f59ce3bd18e860b332887d9ebcddffa55f5f6c8aa7e8c26abc06de505'
 WHEN 'COUNTRY_37' THEN 'c8ca68561f0228bbe1b1e0f58edd15d04e10efc0f85ad44f1d801a7e5f186544'
 WHEN 'COUNTRY_38' THEN 'f92b97e42cb5662dabf40ee8e28d6c1cd3aee0090fefd45f9c62ba8a4acdf6e1'
 WHEN 'COUNTRY_39' THEN 'bbe567e8034670fc3f322d6b2a75924fa1a4698c506d94a6d080c4246775e95f'
 WHEN 'COUNTRY_40' THEN '5ec8f2088f84d5b4959ac28342df644accf030dc7667ac596c4277c6241782dc'
 WHEN 'COUNTRY_41' THEN 'a8add84e2d6147018a28a25ff741808cd3d168a7032c0d5cddea27e4432bd9d1'
 WHEN 'COUNTRY_42' THEN '7322f3cc4c06ac812396c43606d24d15fd1d8457e0f65e07bbdfae652cffb4f2'
 WHEN 'COUNTRY_43' THEN '77265bc0fea70b963a79e49905f74c6c73bb6fd9c27a5f9b5b9aa1d7dc14e86d'
 WHEN 'COUNTRY_44' THEN '606d9cb5f0597b629d31481022adc5d001ff481415121c13954ecf56fb68f70b'
 WHEN 'COUNTRY_45' THEN '3375629bdc28e93208ba5c6e8764787eee02664f7cfaef5bef47d69563477063'
 WHEN 'COUNTRY_46' THEN '6c14307bdcc5638c9d153a2b1069250388c893a13fb4e4103a3b00d5b03489f7'
 WHEN 'COUNTRY_47' THEN '9986fb25d9b24cccd308b2c6b4a43c1a8822dc6ddac264a2e1526c8d34515b94'
 WHEN 'COUNTRY_48' THEN '929832df7fed4fb236cad6091c98327dadb0dc7af5194fdedf0c719096573c9e'
 WHEN 'COUNTRY_49' THEN 'edbf831d230b6629b0792ce118bcb5c734b961e53d1d220a173a307f8adeb5c0'
 WHEN 'COUNTRY_50' THEN '9da1e44fa75e7a2939408805574948277d49de480f196bbb5a285b608772bac7'
 WHEN 'COUNTRY_51' THEN 'bd45906ac421ed077f4cca5fb82f1167d9b4ee1c0df09f4966b167643b8817a3'
 WHEN 'COUNTRY_52' THEN '469d2ca7aed6ed55bd487f4dc04143d4d689637bfad7bcb8cf4ad90dea550107'
 WHEN 'COUNTRY_53' THEN '558a703f3d46d3a82ab56c5b346fe4b721d2dc58c08ec074718a89bae2f43fe3'
 WHEN 'COUNTRY_54' THEN '65c74d427fc822a0ed44e8f4eb5959db748a0dec2318a91b9bdb5962af12a3f2'
 WHEN 'COUNTRY_55' THEN 'ac967512fa78b83ec3ab2bac58f6c53d4baf092475f41167266838a7a6063b37'
 WHEN 'COUNTRY_56' THEN 'a4aed7601da9411f75518516619c7967405c7c7558aecd275afd05f0a3266787'
 WHEN 'COUNTRY_57' THEN '8f8aa72291c5305215670d38836c62809905dc2489ce3aae32a2e65ccf943ec6'
 WHEN 'COUNTRY_58' THEN 'b28ee597489561aaf4c53cd6bbc217fc227b01afddb52ef20dd5284fcb58e967'
 WHEN 'COUNTRY_59' THEN '42d2dc3b2566809ec01e01d05bb5479dd822ad255c0c62bbae3c125110e04427'
 WHEN 'COUNTRY_60' THEN 'efe3d5399e2bd9f19e784a2062b2eb23d92bcde844b02ca0d07e7a43dd611d01'
 WHEN 'COUNTRY_61' THEN '3240655be98890e515caeb2ae75f1a271d7a7bb8b61c11b384c709257a4a3219'
 WHEN 'COUNTRY_62' THEN '4676db1c12eaa59c602077c82fe921eb0a0b505244c519ed6ac01dbf3a14d395'
 WHEN 'COUNTRY_63' THEN '2c0e2c82bc6113f5a273b24f54da8dc6b6374f1c3dd52d02010661edc1175894'
 WHEN 'COUNTRY_64' THEN 'd661921ef62c31c8e6d933aeebea839735af4b2c10183d5663007c9834c77549'
 WHEN 'COUNTRY_65' THEN 'dc0f296506f439d9c4fc7a755d55d509318a281babab9e4495bbdbc81d805156'
 WHEN 'COUNTRY_66' THEN 'd031631bc2f7041c8bbdadb6d99cc89b28e8d22687e3b01dc4080eb73506fea2'
 WHEN 'COUNTRY_67' THEN '7cba83ad5fe163205d226d3205ad0fdae2b6f9b57b53c59752b62a0f9a1d5b9b'
 WHEN 'COUNTRY_68' THEN 'ebe19c1e0446f89dd5df63e722cc460926400f1db7b133194a8783310f2f5b6a'
 WHEN 'COUNTRY_69' THEN 'f41fdbd8f933e2778ca5c117ba0160e877c8cf5ca27b01a4e7959043f3eba9e2'
 WHEN 'COUNTRY_70' THEN 'e2004d3ad77919ccb820791a9f60a9a43345becfbc6197159ef10d07955168f1'
 ELSE NULL END;
 IF expected IS NULL OR p_capsule IS NULL OR octet_length(p_capsule)>2097152
 OR encode(sha256(convert_to(p_capsule,'UTF8')),'hex') IS DISTINCT FROM expected
 THEN RAISE EXCEPTION 'SEASON1_CAPACITY_CAPSULE_BYTES_MISMATCH' USING ERRCODE='23514'; END IF;
 c:=p_capsule::jsonb; a:=c->'asset'; m:=c->'mirror';
 -- Set the existing owner-only RLS scope. First lock H then the permit
 -- through the ACTUAL owner helper, avoiding SELECT-only FOR SHARE.
 PERFORM set_config('econmind.finance_budget_source_world','WORLD_POSTWAR_GCU_OPENING_20261029_V1',true);
 PERFORM 1 FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SEASON1_NATIVE_CAPACITY_REQUIRES_H0'; END IF;
 x:=world_v2.season1_lock_native_capacity_admission(p_admission_ref);
 IF c->>'schemaVersion' IS DISTINCT FROM 'season1-finance-capacity-capsule-v1'
 OR c->>'worldId' IS DISTINCT FROM x->>'worldId'
 OR c->>'seedId' IS DISTINCT FROM x->>'seedId'
 OR c->>'canonicalSeedSha256' IS DISTINCT FROM x->>'canonicalSeedSha256'
 OR c->>'countryId' IS DISTINCT FROM p_country
 OR x->>'seedFingerprint' IS DISTINCT FROM 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
 OR a->>'direction' IS DISTINCT FROM 'DEBIT' OR m->>'direction' IS DISTINCT FROM 'CREDIT'
 OR a->>'legId' IS DISTINCT FROM m->>'counterpartLegId' OR m->>'legId' IS DISTINCT FROM a->>'counterpartLegId'
 OR a->'account'->>'worldId' IS DISTINCT FROM x->>'worldId' OR m->'account'->>'worldId' IS DISTINCT FROM x->>'worldId'
 OR a->'account'->>'countryId' IS DISTINCT FROM p_country OR m->'account'->>'countryId' IS DISTINCT FROM p_country
 OR a->'account'->>'ownerId' IS DISTINCT FROM c->>'governmentEntityId' OR a->'account'->>'counterpartyEntityId' IS DISTINCT FROM c->>'centralBankEntityId'
 OR m->'account'->>'ownerId' IS DISTINCT FROM c->>'centralBankEntityId' OR m->'account'->>'counterpartyEntityId' IS DISTINCT FROM c->>'governmentEntityId'
 OR a->'account'->>'accountClass' IS DISTINCT FROM 'ASSET' OR m->'account'->>'accountClass' IS DISTINCT FROM 'LIABILITY'
 OR a->'account'->>'currency' IS DISTINCT FROM c->>'currency' OR m->'account'->>'currency' IS DISTINCT FROM c->>'currency'
 OR a->'account'->>'claimId' IS NULL OR a->'account'->>'claimId' IS DISTINCT FROM m->'account'->>'claimId'
 OR a->'amount'->>'amount' IS DISTINCT FROM m->'amount'->>'amount'
 THEN RAISE EXCEPTION 'SEASON1_CAPACITY_CAPSULE_BINDING_MISMATCH' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(c->'funding')f
   WHERE f->>'accountId' IS DISTINCT FROM a->'account'->>'accountId'
      OR f->>'countryId' IS DISTINCT FROM p_country OR f->>'payerEntityId' IS DISTINCT FROM c->>'governmentEntityId'
      OR f->>'currency' IS DISTINCT FROM c->>'currency' OR (f->>'ceilingAmount')::numeric<0)
 THEN RAISE EXCEPTION 'BUDGET_CAPACITY_FUNDING_SCOPE_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT coalesce(jsonb_agg(f ORDER BY f->>'fundingId'),'[]'::jsonb),coalesce(sum((f->>'ceilingAmount')::numeric),0),count(*)
 INTO funding,total,quantity FROM jsonb_array_elements(c->'funding')f;
 IF total>(a->'amount'->>'amount')::numeric THEN RAISE EXCEPTION 'BUDGET_CAPACITY_SOURCE_OVERBOOKED' USING ERRCODE='23514'; END IF;
 -- Same JSONB output and hash construction as the full-seed native publisher.
 body:=jsonb_build_object('schemaVersion','finance-budget-capacity-source-v1',
 'worldId',x->>'worldId','countryId',p_country,'seedId',x->>'seedId','seedFingerprint',x->>'seedFingerprint',
 'admissionRef',x->>'admissionRef','modelVersion',x->>'modelVersion','openingWorldVersion','0',
 'governmentEntityId',c->>'governmentEntityId','centralBankEntityId',c->>'centralBankEntityId',
 'financialSourceId',c->>'financialSourceId','canonicalSeedSha256','sha256:'||(x->>'canonicalSeedSha256'),
 'financialOriginalsSha256','sha256:'||(c->>'financialOriginalsSha256'),
 'treasury',jsonb_build_object('assetAccount',a->'account','liabilityAccount',m->'account',
 'assetLegId',a->>'legId','liabilityLegId',m->>'legId','assetAmount',a->'amount'->>'amount','liabilityAmount',m->'amount'->>'amount'),
 'openingFunding',jsonb_build_object('totalAmount',trim_scale(total)::text,'recordCount',quantity::text,
 'recordsSha256','sha256:'||encode(sha256(convert_to(funding::text,'UTF8')),'hex')));
 bytes:=body::text;row_hash:=encode(sha256(convert_to(bytes,'UTF8')),'hex');
 ref:='BUDGET_CAPACITY_SOURCE_'||upper(encode(sha256(convert_to((x->>'seedFingerprint')||E'\n'||p_country,'UTF8')),'hex'));
 SELECT * INTO old FROM world_v2.finance_budget_capacity_original r WHERE r.world_id=x->>'worldId' AND r.country_id=p_country;
 IF FOUND THEN
   IF old.capacity_ref IS DISTINCT FROM ref OR old.source_sha256 IS DISTINCT FROM row_hash
   OR old.seed_fingerprint IS DISTINCT FROM x->>'seedFingerprint' OR old.admission_ref IS DISTINCT FROM p_admission_ref
   OR old.canonical_seed_sha256 IS DISTINCT FROM x->>'canonicalSeedSha256'
   THEN RAISE EXCEPTION 'BUDGET_CAPACITY_IMMUTABLE_CONFLICT' USING ERRCODE='23514'; END IF;
   RETURN old.source_sha256;
 END IF;
 INSERT INTO world_v2.finance_budget_capacity_original VALUES(x->>'worldId',p_country,ref,x->>'seedFingerprint',p_admission_ref,x->>'canonicalSeedSha256',bytes,row_hash);
 RETURN row_hash;
END $f$;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_finance_budget_source_owner;
ALTER FUNCTION world_v2.publish_season1_finance_capacity_capsule(text,text,text) OWNER TO world_v2_finance_budget_source_owner;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_finance_budget_source_owner;
REVOKE ALL ON FUNCTION world_v2.publish_season1_finance_capacity_capsule(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.publish_season1_finance_capacity_capsule(text,text,text) TO world_v2_finance_budget_source_publisher;
COMMIT;
