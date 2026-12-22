-- REVIEW ONLY. The exact deployed role/EXECUTE ACL must be determined by
-- catalog review. This function does not enlarge existing opening seed access.
CREATE FUNCTION world_v2.opening_inventory_batch_exists_v2(p_world text,p_batch text)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $read$
DECLARE mode text; manifest world_v2.opening_seed_derivative_manifest%ROWTYPE;
BEGIN
 SELECT s.payload_storage INTO STRICT mode FROM world_v2.opening_seed s WHERE s.world_id=p_world;
 IF mode='INLINE' THEN
   RETURN EXISTS(SELECT FROM world_v2.opening_seed s
     CROSS JOIN LATERAL jsonb_array_elements(s.canonical_payload::jsonb->'inventoryEntries') e
     WHERE s.world_id=p_world AND e->'account'->>'batchId'=p_batch);
 ELSIF mode='CHUNKED' THEN
   SELECT d.* INTO STRICT manifest FROM world_v2.opening_seed_derivative_manifest d
     JOIN world_v2.opening_seed_payload_manifest m USING(world_id,canonical_sha256)
     WHERE d.world_id=p_world AND d.kind='INVENTORY_BATCH_IDS';
   IF manifest.record_count<>(SELECT count(*) FROM world_v2.opening_inventory_batch_index WHERE world_id=p_world)
    THEN RAISE EXCEPTION 'OPENING_INVENTORY_INDEX_UNVERIFIED' USING ERRCODE='55000'; END IF;
   RETURN EXISTS(SELECT FROM world_v2.opening_inventory_batch_index i WHERE i.world_id=p_world AND i.batch_id=p_batch);
 ELSE RAISE EXCEPTION 'OPENING_SEED_PAYLOAD_STORAGE_UNSUPPORTED' USING ERRCODE='55000'; END IF;
END $read$;
REVOKE ALL ON FUNCTION world_v2.opening_inventory_batch_exists_v2(text,text) FROM PUBLIC;
-- Replace only the original validator's final same-World lineage predicate,
-- after checking deployed definition digest:
--   OR world_v2.opening_inventory_batch_exists_v2(row_value.world_id,output_account->>'batchId')
-- Leave inventory-posting-history check and every other business validation intact.
-- Grant EXECUTE only to existing controlled runtime roles already authorized
-- for the old validator and World-scoped seed lookup, then test duplicate,
-- new batch, absent index and tamper. Until then preactivation trigger stays.
