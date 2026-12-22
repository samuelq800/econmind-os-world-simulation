-- REVIEW ONLY. This is a candidate INVOKER guard, not an installation or
-- approval. Bind exact catalog trigger/function/owner pins and native roles in
-- a separate protected transaction. Original INLINE mode is unchanged.
CREATE FUNCTION world_v2.guard_chunked_legacy_source_publication()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE s world_v2.opening_seed%ROWTYPE; a world_v2.runtime_opening_admission%ROWTYPE;
 q world_v2.runtime_admission_publication_permit%ROWTYPE; i record; p jsonb; effective name;
BEGIN
 SELECT x.* INTO STRICT s FROM world_v2.opening_seed x WHERE x.world_id=NEW.world_id;
 IF s.payload_storage='INLINE' THEN RETURN NEW; END IF;
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed'
 THEN RAISE EXCEPTION 'CHUNKED_LEGACY_READ_COMMITTED_REQUIRED' USING ERRCODE='25001'; END IF;
 IF s.payload_storage IS DISTINCT FROM 'CHUNKED' OR NEW.seed_fingerprint IS DISTINCT FROM s.seed_fingerprint
 THEN RAISE EXCEPTION 'CHUNKED_LEGACY_SOURCE_SCOPE_REQUIRED' USING ERRCODE='55000'; END IF;
 effective:=CASE WHEN current_setting('role')='none' THEN session_user ELSE current_setting('role')::name END;
 IF TG_TABLE_NAME='finance_budget_policy_original' THEN
  IF current_user<>'world_v2_finance_budget_source_owner'
   OR current_setting('econmind.finance_budget_source_world',true) IS DISTINCT FROM NEW.world_id
   OR NOT pg_has_role(effective,'world_v2_finance_budget_source_publisher','MEMBER')
   OR pg_has_role(effective,'world_v2_finance_budget_source_reader','MEMBER')
   OR pg_has_role(effective,'world_v2_finance_budget_source_owner','MEMBER')
  THEN RAISE EXCEPTION 'CHUNKED_FINANCE_NATIVE_PUBLISHER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='social_operating_source_registration' THEN
  IF current_user<>'world_v2_social_source_owner'
   OR current_setting('econmind.social_custody_world',true) IS DISTINCT FROM NEW.world_id
   OR effective<>'world_v2_social_source_publisher'
   OR pg_has_role(effective,'world_v2_social_source_owner','MEMBER')
  THEN RAISE EXCEPTION 'CHUNKED_SOCIAL_NATIVE_PUBLISHER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSE RAISE EXCEPTION 'CHUNKED_LEGACY_SOURCE_TABLE_REQUIRED' USING ERRCODE='55000'; END IF;
 SELECT x.* INTO STRICT a FROM world_v2.runtime_opening_admission x WHERE x.world_id=NEW.world_id
 AND x.seed_id=s.seed_id AND x.seed_fingerprint=s.seed_fingerprint AND x.admission_ref=NEW.admission_ref;
 SELECT x.* INTO q FROM world_v2.runtime_admission_publication_permit x
 WHERE 'ADMISSION_'||upper(x.authorization_sha256)=a.admission_ref AND x.world_id=a.world_id
 AND x.seed_id=a.seed_id AND x.seed_fingerprint=a.seed_fingerprint AND x.model_version=a.model_version
 AND x.replay_binding=a.replay_binding AND a.admitted_at_real>=x.valid_from AND a.admitted_at_real<x.valid_until FOR SHARE;
 IF NOT FOUND OR EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation r WHERE r.authorization_id=q.authorization_id)
 THEN RAISE EXCEPTION 'CHUNKED_LEGACY_REAL_SIGNED_ADMISSION_REQUIRED' USING ERRCODE='55000'; END IF;
 IF TG_TABLE_NAME='finance_budget_policy_original' THEN
  p:=NEW.policy_text::jsonb;
  SELECT * INTO STRICT i FROM world_v2.read_opening_finance_identity_v2(s.world_id,NEW.country_id,s.seed_fingerprint);
  IF p->>'worldId' IS DISTINCT FROM NEW.world_id OR p->>'countryId' IS DISTINCT FROM NEW.country_id
   OR p->>'governmentEntityId' IS DISTINCT FROM i.government_entity_id OR p->>'currency' IS DISTINCT FROM i.currency
   OR p->>'envelopeRef' IS DISTINCT FROM NEW.envelope_ref OR p->>'effectivePeriodRef' IS DISTINCT FROM NEW.period_ref
   OR NEW.policy_sha256 IS DISTINCT FROM encode(sha256(convert_to(NEW.policy_text,'UTF8')),'hex')
  THEN RAISE EXCEPTION 'CHUNKED_FINANCE_EXACT_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSE
  SELECT * INTO STRICT i FROM world_v2.read_opening_social_roster_v2(s.world_id,s.seed_fingerprint) x WHERE x.country_id=NEW.country_id;
  IF NEW.source_id IS DISTINCT FROM i.source_id OR NEW.source_payload_hash IS DISTINCT FROM i.source_payload_hash
   OR NEW.issuer_role IS DISTINCT FROM 'world_v2_social_source_publisher'::name
   OR NEW.registration_ref IS DISTINCT FROM 'SOCIAL_REG_'||upper(encode(sha256(convert_to(jsonb_build_array(NEW.world_id,NEW.country_id,s.seed_fingerprint,i.source_id)::text,'UTF8')),'hex'))
  THEN RAISE EXCEPTION 'CHUNKED_SOCIAL_EXACT_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION world_v2.guard_chunked_legacy_source_publication() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.guard_chunked_legacy_source_publication() TO world_v2_finance_budget_source_owner,world_v2_social_source_owner;
