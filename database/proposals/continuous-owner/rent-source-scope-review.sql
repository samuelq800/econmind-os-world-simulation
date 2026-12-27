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

-- Reader-side registration prerequisite only. The protected caller must
-- independently bind the checkpoint, publisher, recovery and due adapter.
-- Walk committed history from the ledger, not from a supplied lease list:
-- otherwise a payment for a missing right can silently escape discovery.
CREATE FUNCTION world_v2.verify_rent_replay_scope(
 p_world text,p_admission text,p_tick bigint,p_version bigint,p_sequence bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp
SET econmind.beneficial_rent_world='' AS $fn$
DECLARE payment record; original jsonb;
BEGIN
 IF current_user<>'world_v2_beneficial_rent_source_owner' OR p_tick IS NULL OR p_tick<0
  OR world_v2.verify_rent_source_scope(p_world,p_admission) IS NOT TRUE THEN RETURN false; END IF;
 -- H0 has no payments. Still require the real owner-side reader contract
 -- and its separated ACL before an empty history can pass.
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(
    'world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint)')
   AND p.prokind='f' AND p.prosecdef AND NOT p.proretset AND p.prorettype='jsonb'::regtype
   AND p.proowner='world_v2_beneficial_rent_source_owner'::regrole
   AND has_function_privilege('world_v2_beneficial_rent_source_reader',p.oid,'EXECUTE')
   AND NOT EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role',
     'world_v2_beneficial_rent_source_publisher']) client WHERE has_function_privilege(client,p.oid,'EXECUTE')))
 THEN RETURN false; END IF;
 -- The admission guard above holds the head FOR SHARE. Its function-local
 -- RLS setting is restored on return, including on an empty payment history.
 PERFORM set_config('econmind.beneficial_rent_world',p_world,true);
 IF NOT EXISTS(SELECT FROM world_v2.world_head WHERE world_id=p_world
   AND world_version=p_version AND event_sequence=p_sequence) THEN RETURN false; END IF;
 -- A filtered or incomplete receipt/command join is not an empty history.
 -- One COMMITTED transition advances the native head by exactly one.
 IF (SELECT count(*) FROM world_v2.command_receipt r JOIN world_v2.command_submission c
      USING(world_id,command_id,command_fingerprint)
      WHERE r.world_id=p_world AND r.outcome='COMMITTED') IS DISTINCT FROM p_version
 THEN RETURN false; END IF;
 FOR payment IN
  SELECT c.country_id,c.canonical_payload::jsonb->>'leaseId' AS lease_id,count(*) AS periods
  FROM world_v2.command_submission c JOIN world_v2.command_receipt r USING(world_id,command_id)
  WHERE c.world_id=p_world AND c.command_type='POSTWAR_BENEFICIAL_HOUSING_RENT_V1' AND r.outcome='COMMITTED'
  GROUP BY 1,2 ORDER BY 1,2
 LOOP
  -- The existing owner checks the real locked lease, contiguous periods,
  -- receipt, event and exact head. Any exception aborts registration.
  original:=world_v2.read_continuous_beneficial_rent_due_original(
   p_world,payment.country_id,payment.lease_id,p_tick,p_version,p_sequence);
  IF original->>'periodIndex' IS DISTINCT FROM payment.periods::text THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.verify_rent_replay_scope(text,text,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION world_v2.verify_rent_replay_scope(text,text,bigint,bigint,bigint) OWNER TO world_v2_beneficial_rent_source_owner;
COMMIT;
