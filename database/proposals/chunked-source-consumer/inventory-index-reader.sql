-- REVIEW ONLY: replace the earlier count-only proposal, NOT an extra runtime
-- grant. The original inventory validator and its callers remain INVOKER.
CREATE FUNCTION world_v2.opening_inventory_batch_exists_v2(p_world text,p_batch text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $reader$
DECLARE s world_v2.opening_seed%ROWTYPE; d world_v2.opening_seed_derivative_manifest%ROWTYPE; actual jsonb; payload_rows jsonb;
BEGIN
 SELECT x.* INTO STRICT s FROM world_v2.opening_seed x WHERE x.world_id=p_world;
 IF s.payload_storage='INLINE' THEN
  RETURN EXISTS(SELECT FROM jsonb_array_elements(s.canonical_payload::jsonb->'inventoryEntries') e WHERE e->'account'->>'batchId'=p_batch);
 ELSIF s.payload_storage='CHUNKED' THEN
  SELECT x.* INTO STRICT d FROM world_v2.opening_seed_derivative_manifest x
  JOIN world_v2.opening_seed_payload_manifest m ON m.world_id=x.world_id AND m.canonical_sha256=x.canonical_sha256
  WHERE x.world_id=p_world AND x.kind='INVENTORY_BATCH_IDS' AND m.seed_fingerprint=s.seed_fingerprint;
  SELECT jsonb_agg(jsonb_build_array(i.batch_id) ORDER BY i.batch_id COLLATE "C") INTO actual
  FROM world_v2.opening_inventory_batch_index i WHERE i.world_id=p_world;
  SELECT jsonb_agg(jsonb_build_array(x.value) ORDER BY x.ord) INTO payload_rows
  FROM jsonb_array_elements_text(d.derivative_payload::jsonb->'batchIds') WITH ORDINALITY x(value,ord);
  IF actual IS DISTINCT FROM d.expected_rows OR payload_rows IS DISTINCT FROM actual
   OR jsonb_array_length(actual) IS DISTINCT FROM d.record_count
   OR d.derivative_sha256 IS DISTINCT FROM encode(sha256(convert_to(d.derivative_payload,'UTF8')),'hex')
   OR d.derivative_payload::jsonb->>'worldId' IS DISTINCT FROM p_world
   OR d.derivative_payload::jsonb->>'canonicalSha256' IS DISTINCT FROM d.canonical_sha256
  THEN RAISE EXCEPTION 'CHUNKED_INVENTORY_EXACT_INDEX_REQUIRED' USING ERRCODE='55000'; END IF;
  RETURN EXISTS(SELECT FROM world_v2.opening_inventory_batch_index i WHERE i.world_id=p_world AND i.batch_id=p_batch);
 ELSE RAISE EXCEPTION 'OPENING_SEED_PAYLOAD_STORAGE_UNSUPPORTED' USING ERRCODE='55000';
 END IF;
END $reader$;
REVOKE ALL ON FUNCTION world_v2.opening_inventory_batch_exists_v2(text,text) FROM PUBLIC,anon,authenticated,service_role;
DO $acl$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.oid=to_regprocedure('world_v2.opening_inventory_batch_exists_v2(text,text)')
 AND a.grantee<>p.proowner AND a.privilege_type='EXECUTE')
 THEN RAISE EXCEPTION 'CHUNKED_INVENTORY_UNEXPECTED_EXECUTE_ACL'; END IF;
END $acl$;
