-- REVIEW ONLY. A protected, independently verified source-derived release is
-- required before any INSERT, and source owner EXECUTE must be separately
-- reviewed. This SQL creates NO new login, no raw chunk grant, no admission,
-- no clock, and no command. Do not execute against production as a batch.
BEGIN;
DO $guard$ BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none' THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_NATIVE_INSTALLER_REQUIRED' USING ERRCODE='42501'; END IF;
END $guard$;
CREATE TABLE world_v2.industry_compact_opening_manifest (
 world_id text PRIMARY KEY REFERENCES world_v2.opening_seed_payload_manifest(world_id),
 seed_id text NOT NULL, seed_fingerprint text NOT NULL,
 canonical_sha256 text NOT NULL CHECK(canonical_sha256~'^[a-f0-9]{64}$'),
 source_native_run_id bigint NOT NULL CHECK(source_native_run_id>0),
 source_authorization_manifest_sha256 text NOT NULL CHECK(source_authorization_manifest_sha256~'^[a-f0-9]{64}$'),
 source_release_manifest_sha256 text NOT NULL CHECK(source_release_manifest_sha256~'^[a-f0-9]{64}$'),
 operating_source_id text NOT NULL,operating_source_hash text NOT NULL,
 financial_source_id text NOT NULL,financial_source_hash text NOT NULL,
 physical_owner_original_sha256 text NOT NULL CHECK(physical_owner_original_sha256~'^[a-f0-9]{64}$'),
 source_checksums_sha256 text NOT NULL CHECK(source_checksums_sha256~'^[a-f0-9]{64}$'),
 physical_mapping_sha256 text NOT NULL CHECK(physical_mapping_sha256~'^[a-f0-9]{64}$'),
 region_mapping_sha256 text NOT NULL CHECK(region_mapping_sha256~'^[a-f0-9]{64}$'),
 candidate_sha256 text NOT NULL CHECK(candidate_sha256~'^[a-f0-9]{64}$'),
 expected_rows jsonb NOT NULL CHECK(jsonb_typeof(expected_rows)='array' AND jsonb_array_length(expected_rows)=70),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256~'^[a-f0-9]{64}$')
);
CREATE TABLE world_v2.industry_compact_opening_country (
 world_id text NOT NULL REFERENCES world_v2.industry_compact_opening_manifest(world_id),
 country_id text NOT NULL, capsule_text text NOT NULL CHECK(octet_length(capsule_text) BETWEEN 1 AND 48000),
 capsule_sha256 text NOT NULL CHECK(capsule_sha256=encode(sha256(convert_to(capsule_text,'UTF8')),'hex')),
 PRIMARY KEY(world_id,country_id)
);
CREATE FUNCTION world_v2.guard_industry_compact_opening_manifest() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
 IF NEW.manifest_sha256 IS DISTINCT FROM encode(sha256(convert_to(world_v2.canonical_json(to_jsonb(NEW)-'manifest_sha256'),'UTF8')),'hex')
 OR NOT EXISTS(SELECT 1 FROM world_v2.opening_seed_payload_manifest m WHERE m.world_id=NEW.world_id AND m.seed_fingerprint=NEW.seed_fingerprint AND m.canonical_sha256=NEW.canonical_sha256 AND m.native_run_id=NEW.source_native_run_id AND m.authorization_manifest_sha256=NEW.source_authorization_manifest_sha256 AND m.release_manifest_sha256=NEW.source_release_manifest_sha256)
 OR NOT EXISTS(SELECT 1 FROM world_v2.opening_seed s WHERE s.world_id=NEW.world_id AND s.seed_id=NEW.seed_id AND s.seed_fingerprint=NEW.seed_fingerprint AND s.payload_storage='CHUNKED' AND s.canonical_payload IS NULL)
 OR (SELECT jsonb_agg(x->>0 ORDER BY ord) FROM jsonb_array_elements(NEW.expected_rows) WITH ORDINALITY t(x,ord)) IS DISTINCT FROM (SELECT jsonb_agg('COUNTRY_'||lpad(i::text,2,'0') ORDER BY i) FROM generate_series(1,70)i)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.expected_rows)x WHERE jsonb_typeof(x) IS DISTINCT FROM 'array' OR jsonb_array_length(x)<>2 OR coalesce(x->>0,'')='' OR coalesce(x->>1,'')!~'^[a-f0-9]{64}$')
 THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_MANIFEST_MISMATCH' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER industry_compact_manifest_guard BEFORE INSERT ON world_v2.industry_compact_opening_manifest FOR EACH ROW EXECUTE FUNCTION world_v2.guard_industry_compact_opening_manifest();
CREATE FUNCTION world_v2.guard_industry_compact_opening_country() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE p jsonb;
BEGIN
 p:=NEW.capsule_text::jsonb;
 IF p->>'countryId' IS DISTINCT FROM NEW.country_id OR coalesce(p->>'sourceCountryId','')='' OR jsonb_typeof(p->'roster') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p->'depositPairs') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'depositPairs')<>2
 OR (SELECT count(DISTINCT x->>'kind') FROM jsonb_array_elements(p->'depositPairs')x)<>2
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p->'depositPairs')x WHERE x->>'kind' NOT IN ('OPERATOR_BANK_DEPOSIT','HOUSEHOLD_BANK_DEPOSIT'))
 OR jsonb_typeof(p->'facilityMappings') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'facilityMappings')=0
 OR (SELECT count(DISTINCT x->>'facilityId') FROM jsonb_array_elements(p->'facilityMappings')x)<>jsonb_array_length(p->'facilityMappings')
 OR NOT EXISTS(SELECT 1 FROM world_v2.industry_compact_opening_manifest m WHERE m.world_id=NEW.world_id AND EXISTS(SELECT 1 FROM jsonb_array_elements(m.expected_rows)x WHERE x=jsonb_build_array(NEW.country_id,NEW.capsule_sha256)))
 THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_COUNTRY_MISMATCH' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER industry_compact_country_guard BEFORE INSERT ON world_v2.industry_compact_opening_country FOR EACH ROW EXECUTE FUNCTION world_v2.guard_industry_compact_opening_country();
-- Both tables stay installer-owned, FORCE RLS and immutable, with no direct
-- SELECT/INSERT to industry owner or worker. Restricted reader below is the
-- sole proposed country-scoped access; exact membership/owner must be approved.
DO $guard$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['industry_compact_opening_manifest','industry_compact_opening_country'] LOOP
  EXECUTE format('ALTER TABLE world_v2.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE world_v2.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON world_v2.%I FROM PUBLIC,anon,authenticated,service_role,world_v2_industry_source_owner,world_v2_industry_source_publisher,world_v2_industry_source_reader',t);
  EXECUTE format('CREATE POLICY industry_compact_installer_only ON world_v2.%I TO postgres USING(current_user=''postgres'') WITH CHECK(current_user=''postgres'')',t);
  EXECUTE format('CREATE TRIGGER immutable_rows BEFORE UPDATE OR DELETE ON world_v2.%I FOR EACH ROW EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation()',t);
  EXECUTE format('CREATE TRIGGER no_truncate BEFORE TRUNCATE ON world_v2.%I FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation()',t);
 END LOOP;
END $guard$;
CREATE FUNCTION world_v2.read_industry_compact_opening_country(p_world text,p_country text,p_seed_id text,p_seed_fingerprint text,p_admission_ref text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE m world_v2.industry_compact_opening_manifest; c world_v2.industry_compact_opening_country; n integer; actual_rows jsonb; bad_rows integer;
BEGIN
 SELECT * INTO m FROM world_v2.industry_compact_opening_manifest x WHERE x.world_id=p_world AND x.seed_id=p_seed_id AND x.seed_fingerprint=p_seed_fingerprint;
 IF NOT FOUND OR m.manifest_sha256 IS DISTINCT FROM encode(sha256(convert_to(world_v2.canonical_json(to_jsonb(m)-'manifest_sha256'),'UTF8')),'hex')
 OR (SELECT jsonb_agg(x->>0 ORDER BY ord) FROM jsonb_array_elements(m.expected_rows) WITH ORDINALITY t(x,ord)) IS DISTINCT FROM (SELECT jsonb_agg('COUNTRY_'||lpad(i::text,2,'0') ORDER BY i) FROM generate_series(1,70)i)
 OR NOT EXISTS(SELECT 1 FROM world_v2.opening_seed_payload_manifest s WHERE s.world_id=p_world AND s.seed_fingerprint=p_seed_fingerprint AND s.canonical_sha256=m.canonical_sha256 AND s.native_run_id=m.source_native_run_id AND s.authorization_manifest_sha256=m.source_authorization_manifest_sha256 AND s.release_manifest_sha256=m.source_release_manifest_sha256)
 OR NOT EXISTS(SELECT 1 FROM world_v2.opening_seed s WHERE s.world_id=p_world AND s.seed_id=p_seed_id AND s.seed_fingerprint=p_seed_fingerprint AND s.payload_storage='CHUNKED' AND s.canonical_payload IS NULL)
 THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_SOURCE_NOT_BOUND' USING ERRCODE='55000';END IF;
 IF NOT EXISTS(SELECT 1 FROM world_v2.runtime_opening_admission a JOIN world_v2.runtime_admission_publication_permit p ON 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref AND p.world_id=a.world_id AND p.seed_id=a.seed_id AND p.seed_fingerprint=a.seed_fingerprint AND p.model_version=a.model_version AND p.replay_binding=a.replay_binding AND a.admitted_at_real>=p.valid_from AND a.admitted_at_real<p.valid_until WHERE a.world_id=p_world AND a.seed_id=p_seed_id AND a.seed_fingerprint=p_seed_fingerprint AND a.admission_ref=p_admission_ref AND NOT EXISTS(SELECT 1 FROM world_v2.runtime_admission_publication_revocation r WHERE r.authorization_id=p.authorization_id)) THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_ADMISSION_MISSING_OR_REVOKED' USING ERRCODE='55000';END IF;
 SELECT count(*),jsonb_agg(jsonb_build_array(x.country_id,x.capsule_sha256) ORDER BY x.country_id COLLATE "C"),count(*) FILTER(WHERE x.capsule_sha256 IS DISTINCT FROM encode(sha256(convert_to(x.capsule_text,'UTF8')),'hex')) INTO n,actual_rows,bad_rows FROM world_v2.industry_compact_opening_country x WHERE x.world_id=p_world;
 IF n<>70 OR actual_rows IS DISTINCT FROM m.expected_rows OR bad_rows<>0 THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_INCOMPLETE' USING ERRCODE='55000';END IF;
 SELECT * INTO c FROM world_v2.industry_compact_opening_country x WHERE x.world_id=p_world AND x.country_id=p_country;
 IF NOT FOUND OR c.capsule_sha256<>encode(sha256(convert_to(c.capsule_text,'UTF8')),'hex') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(m.expected_rows)x WHERE x=jsonb_build_array(p_country,c.capsule_sha256))
 THEN RAISE EXCEPTION 'INDUSTRY_COMPACT_COUNTRY_NOT_BOUND' USING ERRCODE='55000';END IF;
 RETURN jsonb_build_object('manifest',to_jsonb(m)-'expected_rows','country',c.capsule_text::jsonb);
END $guard$;
REVOKE ALL ON FUNCTION world_v2.guard_industry_compact_opening_manifest(),world_v2.guard_industry_compact_opening_country(),world_v2.read_industry_compact_opening_country(text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role,world_v2_industry_source_owner,world_v2_industry_source_publisher,world_v2_industry_source_reader;
-- No EXECUTE granted here. A separately approved exact source installation may
-- grant this country reader only to the existing NOLOGIN industry source owner.
COMMIT;
