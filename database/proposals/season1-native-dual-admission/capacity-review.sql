-- Included only with the independently reviewed Finance capacity source install.
BEGIN;
CREATE FUNCTION world_v2.season1_capacity_review(p_ref text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE result jsonb;
BEGIN
 IF p_ref !~ '^ADMISSION_[A-F0-9]{64}$' THEN RAISE EXCEPTION 'SEASON1_CAPACITY_REF_REQUIRED'; END IF;
 PERFORM set_config('econmind.finance_budget_source_world','WORLD_POSTWAR_GCU_OPENING_20261029_V1',true);
 SELECT jsonb_build_object('admissionRef',p_ref,'canonicalSeedSha256','fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
 'countryCount',count(*),'rawSourceHashes',jsonb_object_agg(country_id,source_sha256 ORDER BY country_id),
 'exactRoster',array_agg(country_id ORDER BY country_id)=array(select 'COUNTRY_'||lpad(i::text,2,'0') from generate_series(1,70)i),
 'exactBindings',bool_and(seed_fingerprint='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
 AND admission_ref=p_ref AND canonical_seed_sha256='fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
 AND source_sha256=encode(sha256(convert_to(source_text,'UTF8')),'hex')),
 'revoked',exists(select from world_v2.finance_budget_capacity_revocation r join world_v2.finance_budget_capacity_original c using(capacity_ref)where c.world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1'),
 'admissionActive',exists(select from world_v2.runtime_opening_admission a join world_v2.runtime_admission_publication_permit p
 on a.admission_ref='ADMISSION_'||upper(p.authorization_sha256)
 where a.world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and a.admission_ref=p_ref and p.world_id=a.world_id and p.seed_fingerprint=a.seed_fingerprint
 and p.seed_id=a.seed_id and p.model_version=a.model_version and p.replay_binding=a.replay_binding
 and a.admitted_at_real>=p.valid_from and a.admitted_at_real<p.valid_until and a.authorization_kind=p.authorization_kind
 and not exists(select from world_v2.runtime_admission_publication_revocation r where r.authorization_id=p.authorization_id)))
 INTO result FROM world_v2.finance_budget_capacity_original WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1';
 RETURN result;
END $f$;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_finance_budget_source_owner;
ALTER FUNCTION world_v2.season1_capacity_review(text) OWNER TO world_v2_finance_budget_source_owner;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_finance_budget_source_owner;
REVOKE ALL ON FUNCTION world_v2.season1_capacity_review(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.season1_capacity_review(text) TO postgres;
CREATE FUNCTION public.get_season1_finance_capacity_review(p_ref text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
BEGIN
 IF session_user<>'authenticator' OR current_setting('role')<>'authenticated'
   OR public.get_season1_world_launch_access() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'SEASON1_ACTUAL_ADMIN_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN world_v2.season1_capacity_review(p_ref);
END $f$;
REVOKE ALL ON FUNCTION public.get_season1_finance_capacity_review(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_season1_finance_capacity_review(text) TO authenticated;
COMMIT;
