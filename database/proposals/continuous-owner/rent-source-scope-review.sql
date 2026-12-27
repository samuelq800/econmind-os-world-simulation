-- Owner-internal source component only. No publication, activation or grant.
-- Reuse sealed compact proof and the exact live reader/lock/revocation guard.
BEGIN;
DO $review$ BEGIN RAISE EXCEPTION 'RENT_SCOPE_REVIEW_ONLY_UNBOUND'; END $review$;
CREATE FUNCTION world_v2.verify_rent_source_scope(p_world text,p_admission text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp
SET econmind.beneficial_rent_world='' AS $fn$
DECLARE a world_v2.runtime_opening_admission; s jsonb; t jsonb; r world_v2.postwar_beneficial_rent_source;
 c text; receipt jsonb;
 bundle constant text:='2bb1999d9c2f67277d0252237887a73227fc60909d2883d2eb642e6811c7bf02';
BEGIN
 IF current_user<>'world_v2_beneficial_rent_source_owner' OR nullif(p_admission,'') IS NULL
 THEN RETURN false; END IF;
 PERFORM world_v2.beneficial_rent_role('world_v2_beneficial_rent_source_reader');
 a:=world_v2.beneficial_rent_admission(p_world);
 IF a.world_id IS DISTINCT FROM p_world OR a.admission_ref IS DISTINCT FROM p_admission THEN RETURN false; END IF;
 s:=world_v2.read_beneficial_rent_compact_scope(p_world,a.seed_id,a.seed_fingerprint,p_admission,bundle,645032);
 IF s->>'bundle_sha256' IS DISTINCT FROM bundle OR jsonb_array_length(s->'scope_tuples') IS DISTINCT FROM 70
 THEN RETURN false; END IF;
 FOR i IN 1..70 LOOP
  c:='COUNTRY_'||lpad(i::text,2,'0');
  SELECT x INTO t FROM jsonb_array_elements(s->'scope_tuples') x WHERE x->>0=c;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO r FROM world_v2.lock_postwar_beneficial_rent_header(p_world,c);
  IF NOT FOUND OR r.bundle_sha256 IS DISTINCT FROM bundle
   OR r.registration_ref IS DISTINCT FROM 'BENEFICIAL_RENT_'||upper(encode(sha256(convert_to(jsonb_build_array(p_world,c,a.seed_fingerprint,bundle)::text,'UTF8')),'hex'))
   OR r.canonical_seed_sha256 IS DISTINCT FROM s->>'canonical_seed_sha256'
   OR r.parent_seed_fingerprint IS DISTINCT FROM s->>'parent_seed_fingerprint'
   OR r.receipt_fingerprint IS DISTINCT FROM t->>1 OR r.source_id IS DISTINCT FROM t->>2
   OR r.source_payload_hash IS DISTINCT FROM t->>3 THEN RETURN false; END IF;
  receipt:=r.receipt_bytes::jsonb;
  IF receipt->>'countryId' IS DISTINCT FROM c OR receipt->>'fingerprint' IS DISTINCT FROM r.receipt_fingerprint
   OR receipt->>'reclassificationBatchId' IS DISTINCT FROM t->>4
   OR encode(sha256(convert_to(world_v2.beneficial_rent_compact_canonical_json(receipt),'UTF8')),'hex') IS DISTINCT FROM t->>5
  THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.verify_rent_source_scope(text,text) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION world_v2.verify_rent_source_scope(text,text) OWNER TO world_v2_beneficial_rent_source_owner;
COMMIT;
