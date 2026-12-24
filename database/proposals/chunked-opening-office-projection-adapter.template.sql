-- GENERIC SOURCE-ONLY TEMPLATE. Must be materialized and independently reviewed within the protected source import
-- transaction after chunked schema and compact derivative manifest schema;
-- no runtime or public raw capsule write/read privilege.
DO $check$ DECLARE p record; BEGIN
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure('world_v2.guard_opening_seed_derivative_manifest()');
 IF NOT FOUND OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'__REVIEWED_DERIVATIVE_GUARD_BODY_SHA256__'
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_EXACT_DERIVATIVE_GUARD_REQUIRED'; END IF;
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure('world_v2.publish_postwar_office_projection(text,text,text,text,text,text,text,text)');
 IF NOT FOUND OR pg_get_userbyid(p.proowner)<>'world_v2_postwar_projection_owner' OR NOT p.prosecdef
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
 OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'__REVIEWED_PROJECTION_PUBLISHER_BODY_SHA256__'
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_EXACT_LIVE_PUBLISHER_REQUIRED'; END IF;
END $check$;
DO $check$ DECLARE p record; BEGIN
 SELECT p0.* INTO p FROM pg_proc p0 JOIN pg_trigger t ON t.tgfoid=p0.oid
 WHERE t.tgrelid=to_regclass('world_v2.postwar_office_projection_document')
  AND t.tgname='aa_chunked_projection_preactivation_guard' AND NOT t.tgisinternal
  AND t.tgtype=7 AND t.tgenabled='O'
  AND p0.oid=to_regprocedure('world_v2.reject_unconverted_chunked_publication()');
 IF NOT FOUND OR NOT p.prosecdef OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'__REVIEWED_LEGACY_GUARD_BODY_SHA256__'
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_EXACT_PREACTIVATION_GUARD_REQUIRED'; END IF;
END $check$;
-- Generic compact capsule schema; requires existing projection owner and
-- the protected CHUNKED source-import/derivative schema. No runtime writers.
CREATE FUNCTION world_v2.office_projection_capsule_scope(p_office text,p_dataset text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(case p_office
  WHEN 'SOCIAL' THEN p_dataset IN ('positions','service-pools','offers','minimum-wage')
  WHEN 'FINANCE' THEN p_dataset IN ('currency-fx','opening-financial-legs')
  WHEN 'CENTRAL_BANK' THEN p_dataset IN ('currency-fx','cb-categories','cb-holdings','bank-loans','opening-financial-legs')
  WHEN 'INDUSTRY' THEN p_dataset IN ('opening-inventory-entries','regional-source-capacity')
  WHEN 'TRADE' THEN p_dataset='opening-inventory-entries'
  WHEN 'CAPTAIN' THEN p_dataset IN ('regional-source-capacity','public-service-summary')
  ELSE false END,false)
$$;
CREATE FUNCTION world_v2.office_projection_capsule_payload_matches(p jsonb,p_country text,p_office text,p_dataset text,p_canonical text,p_fingerprint text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE ptr jsonb; n integer; path text;
BEGIN
 IF NOT world_v2.office_projection_capsule_scope(p_office,p_dataset)
 OR coalesce(p_country,'') !~ '^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
 OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>10
 OR NOT (p ?& ARRAY['countryId','officeId','dataset','canonicalSeedSha256','seedFingerprint','sourceRevision','sourceId','sourcePayloadHash','sourcePointer','items'])
 OR p->>'countryId' IS DISTINCT FROM p_country OR p->>'officeId' IS DISTINCT FROM p_office
 OR p->>'dataset' IS DISTINCT FROM p_dataset OR p->>'canonicalSeedSha256' IS DISTINCT FROM p_canonical
 OR p->>'seedFingerprint' IS DISTINCT FROM p_fingerprint
 OR jsonb_typeof(p->'sourceRevision') IS DISTINCT FROM 'string' OR coalesce(p->>'sourceRevision','')=''
 OR jsonb_typeof(p->'sourceId') IS DISTINCT FROM 'string' OR coalesce(p->>'sourceId','')=''
 OR coalesce(p->>'sourcePayloadHash','') !~ '^sha256:[a-f0-9]{64}$'
 OR jsonb_typeof(p->'sourcePointer') IS DISTINCT FROM 'object' OR jsonb_typeof(p->'items') IS DISTINCT FROM 'array'
 THEN RETURN false; END IF;
 ptr:=p->'sourcePointer';
 SELECT count(*) INTO n FROM jsonb_object_keys(ptr);
 IF ptr->>'sourceId' IS DISTINCT FROM p->>'sourceId'
 OR ptr->>'sourcePayloadHash' IS DISTINCT FROM p->>'sourcePayloadHash'
 OR ptr->>'countryId' IS DISTINCT FROM p_country OR ptr->>'decode' IS DISTINCT FROM 'sources[].canonicalPayload'
 THEN RETURN false; END IF;
 IF p_office='SOCIAL' THEN
  path:='carrier.socialEmployment.countries[countryId].'||CASE p_dataset WHEN 'positions' THEN 'state.labour.positions' WHEN 'service-pools' THEN 'state.servicePools' WHEN 'offers' THEN 'offers' ELSE 'minimumWage' END;
  RETURN n=5 AND ptr->>'path' IS NOT DISTINCT FROM path;
 ELSIF p_dataset='opening-financial-legs' THEN
  RETURN n=8 AND ptr->>'path' IS NOT DISTINCT FROM 'seed.financialBatches[].legs[account.countryId;actualOfficeRosterOwner]'
   AND ptr->>'dataset' IS NOT DISTINCT FROM p_dataset AND coalesce(ptr->>'financialSourceId','')<>''
   AND coalesce(ptr->>'financialSourcePayloadHash','') ~ '^sha256:[a-f0-9]{64}$';
 ELSIF p_office IN ('FINANCE','CENTRAL_BANK') THEN
  RETURN n=6 AND ptr->>'dataset' IS NOT DISTINCT FROM p_dataset
   AND ptr->>'path' IS NOT DISTINCT FROM 'carrier.documents[POSTWAR_FINANCIAL_OFFICE_ORIGINALS].bytes::json.contract.countries[countryId]';
 ELSIF p_dataset='opening-inventory-entries' THEN
  RETURN n=5 AND ptr->>'path' IS NOT DISTINCT FROM 'seed.inventoryEntries[account.countryId;sourceId=originalAdoptedFinancialSource]';
 ELSIF p_dataset='regional-source-capacity' THEN
  RETURN n=6 AND ptr->>'path' IS NOT DISTINCT FROM 'carrier.selectedSource.regionsBytes::json.initial'
   AND ptr->>'mapping' IS NOT DISTINCT FROM 'carrier.selectedSource.regionMappingBytes::json.mappings';
 ELSE
  RETURN n=5 AND ptr->>'path' IS NOT DISTINCT FROM 'carrier.facts.services[region.countryId].publicSummary';
 END IF;
END $$;
CREATE TABLE world_v2.opening_office_projection_capsule(
 world_id text NOT NULL,
 kind text NOT NULL DEFAULT 'OFFICE_PROJECTION_CAPSULES' CHECK(kind='OFFICE_PROJECTION_CAPSULES'),
 country_id text NOT NULL CHECK(country_id ~ '^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'),
 office_id text NOT NULL,
 dataset text NOT NULL,
 canonical_sha256 text NOT NULL CHECK(canonical_sha256 ~ '^[a-f0-9]{64}$'),
 capsule_text text NOT NULL CHECK(octet_length(capsule_text) BETWEEN 1 AND 48000),
 capsule_sha256 text NOT NULL CHECK(capsule_sha256=encode(sha256(convert_to(capsule_text,'UTF8')),'hex')),
 PRIMARY KEY(world_id,country_id,office_id,dataset),
 FOREIGN KEY(world_id,kind) REFERENCES world_v2.opening_seed_derivative_manifest(world_id,kind),
 CHECK(world_v2.office_projection_capsule_scope(office_id,dataset))
);
CREATE FUNCTION world_v2.guard_opening_office_projection_capsule()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE p jsonb; fingerprint text;
BEGIN
 SELECT m.seed_fingerprint INTO fingerprint
 FROM world_v2.opening_seed_derivative_manifest d
 JOIN world_v2.opening_seed_payload_manifest m USING(world_id,canonical_sha256)
 WHERE d.world_id=NEW.world_id AND d.kind=NEW.kind AND d.canonical_sha256=NEW.canonical_sha256
  AND d.record_count=1120
  AND EXISTS(SELECT FROM jsonb_array_elements(d.expected_rows)x(v)
    WHERE v=jsonb_build_array(NEW.country_id,NEW.office_id,NEW.dataset,octet_length(NEW.capsule_text),NEW.capsule_sha256));
 IF NOT FOUND THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_NOT_IN_VERIFIED_MANIFEST' USING ERRCODE='23514'; END IF;
 p:=NEW.capsule_text::jsonb;
 IF NOT world_v2.office_projection_capsule_payload_matches(p,NEW.country_id,NEW.office_id,NEW.dataset,NEW.canonical_sha256,fingerprint)
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_CONTENT_SCOPE_MISMATCH' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(p->'items')x(v) WHERE octet_length(jsonb_build_array(v)::text)>48000)
 THEN RAISE EXCEPTION 'POSTWAR_PROJECTION_SINGLE_ROW_TOO_LARGE' USING ERRCODE='54000'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER office_projection_capsule_insert_scope BEFORE INSERT ON world_v2.opening_office_projection_capsule
 FOR EACH ROW EXECUTE FUNCTION world_v2.guard_opening_office_projection_capsule();
CREATE TRIGGER office_projection_capsule_immutable BEFORE UPDATE OR DELETE ON world_v2.opening_office_projection_capsule
 FOR EACH ROW EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();
CREATE TRIGGER office_projection_capsule_no_truncate BEFORE TRUNCATE ON world_v2.opening_office_projection_capsule
 FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();
ALTER TABLE world_v2.opening_office_projection_capsule ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_v2.opening_office_projection_capsule FORCE ROW LEVEL SECURITY;
REVOKE ALL ON world_v2.opening_office_projection_capsule FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION world_v2.office_projection_capsule_scope(text,text),world_v2.office_projection_capsule_payload_matches(jsonb,text,text,text,text,text),world_v2.guard_opening_office_projection_capsule() FROM PUBLIC,anon,authenticated,service_role;
-- Existing inaccessible projection definer only. No reader direct raw-table
-- grant; no INSERT/UPDATE/DELETE grant to the projection owner or publisher.
GRANT EXECUTE ON FUNCTION world_v2.office_projection_capsule_scope(text,text),world_v2.office_projection_capsule_payload_matches(jsonb,text,text,text,text,text) TO world_v2_postwar_projection_owner;
GRANT SELECT ON world_v2.opening_office_projection_capsule TO world_v2_postwar_projection_owner;
GRANT SELECT(world_id,kind,canonical_sha256,record_count,expected_rows) ON world_v2.opening_seed_derivative_manifest TO world_v2_postwar_projection_owner;
GRANT SELECT(world_id,seed_fingerprint,canonical_sha256,replay_sha256,chunk_count,expected_chunks) ON world_v2.opening_seed_payload_manifest TO world_v2_postwar_projection_owner;
-- Chunk metadata only; never content. Completeness is independently checked
-- without reading, detoasting, or aggregating the canonical payload.
GRANT SELECT(world_id,ordinal,chunk_sha256) ON world_v2.opening_seed_payload_chunk TO world_v2_postwar_projection_owner;
DO $policy$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['opening_seed_payload_manifest','opening_seed_payload_chunk','opening_seed_derivative_manifest','opening_office_projection_capsule'] LOOP
  EXECUTE format('CREATE POLICY postwar_capsule_owner_select ON world_v2.%I FOR SELECT TO world_v2_postwar_projection_owner USING(current_user=''world_v2_postwar_projection_owner'' AND world_id=current_setting(''econmind.postwar_projection_world'',true))',t);
  EXECUTE format('CREATE POLICY postwar_capsule_owner_exact_world ON world_v2.%I AS RESTRICTIVE FOR SELECT TO world_v2_postwar_projection_owner USING(current_user=''world_v2_postwar_projection_owner'' AND world_id=current_setting(''econmind.postwar_projection_world'',true))',t);
 END LOOP;
END $policy$;
-- The protected, independently approved native import transaction provisioned
-- by the release owner inserts the exact pinned derivative manifest and every
-- expected capsule. Its explicit scoped INSERT/SELECT policy is integrated
-- with the existing importer; do not grant a new role or publicly authorize it.


CREATE OR REPLACE FUNCTION world_v2.guard_opening_seed_derivative_manifest()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE p jsonb; rows jsonb;
BEGIN
 p:=NEW.derivative_payload::jsonb;
 IF NOT EXISTS(SELECT FROM world_v2.opening_seed_payload_manifest m WHERE m.world_id=NEW.world_id AND m.canonical_sha256=NEW.canonical_sha256)
 OR p->>'worldId' IS DISTINCT FROM NEW.world_id OR p->>'canonicalSha256' IS DISTINCT FROM NEW.canonical_sha256
 THEN RAISE EXCEPTION 'OPENING_DERIVATIVE_SOURCE_MISMATCH'; END IF;
 IF NEW.kind='INVENTORY_BATCH_IDS' THEN
  SELECT jsonb_agg(jsonb_build_array(value) ORDER BY ord) INTO rows FROM jsonb_array_elements_text(p->'batchIds') WITH ORDINALITY x(value,ord);
 ELSIF NEW.kind='SOCIAL_REGISTRATION' THEN
  SELECT jsonb_agg(jsonb_build_array(value,p->>'sourceId',p->>'sourcePayloadHash') ORDER BY ord) INTO rows FROM jsonb_array_elements_text(p->'countryIds') WITH ORDINALITY x(value,ord);
 ELSIF NEW.kind='FINANCE_COUNTRY_IDENTITY' THEN
  SELECT jsonb_agg(jsonb_build_array(value->>'countryId',value->>'governmentEntityId',value->>'currency') ORDER BY ord) INTO rows FROM jsonb_array_elements(p->'countries') WITH ORDINALITY x(value,ord);
 ELSIF NEW.kind='OFFICE_PROJECTION_CAPSULES' THEN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object'
   OR (SELECT count(*) FROM jsonb_object_keys(p))<>6
   OR p->>'schemaVersion' IS DISTINCT FROM 'office-projection-capsules-v1'
   OR p->>'kind' IS DISTINCT FROM NEW.kind
   OR p->>'livePublisherBodySha256' IS DISTINCT FROM '__REVIEWED_PROJECTION_PUBLISHER_BODY_SHA256__'
   OR NEW.record_count<>1120
   OR jsonb_typeof(p->'expectedRows') IS DISTINCT FROM 'array'
   OR jsonb_array_length(p->'expectedRows')<>1120
  THEN RAISE EXCEPTION 'POSTWAR_PROJECTION_MANIFEST_SHAPE' USING ERRCODE='23514'; END IF;
  rows:=p->'expectedRows';
  -- The bounded tuple values are typed and each office/dataset is exactly the
  -- installed publisher's permitted H0 scope, 16 datasets across 70 countries.
  IF EXISTS(SELECT FROM jsonb_array_elements(rows)x(v)
     WHERE jsonb_typeof(v) IS DISTINCT FROM 'array' OR jsonb_array_length(v)<>5
      OR jsonb_typeof(v->0) IS DISTINCT FROM 'string' OR coalesce(v->>0,'') !~ '^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
      OR jsonb_typeof(v->1) IS DISTINCT FROM 'string' OR jsonb_typeof(v->2) IS DISTINCT FROM 'string'
      OR NOT world_v2.office_projection_capsule_scope(v->>1,v->>2)
      OR jsonb_typeof(v->3) IS DISTINCT FROM 'number'
      OR coalesce(v->>3,'') !~ '^[1-9][0-9]{0,4}$'
      OR (v->>3)::int NOT BETWEEN 1 AND 48000
      OR jsonb_typeof(v->4) IS DISTINCT FROM 'string' OR coalesce(v->>4,'') !~ '^[a-f0-9]{64}$')
   OR (SELECT count(distinct(v->>0,v->>1,v->>2)) FROM jsonb_array_elements(rows)x(v))<>1120
   OR rows IS DISTINCT FROM (SELECT jsonb_agg(v ORDER BY (v->>0) COLLATE "C",(v->>1) COLLATE "C",(v->>2) COLLATE "C") FROM jsonb_array_elements(rows)x(v))
  THEN RAISE EXCEPTION 'POSTWAR_PROJECTION_MANIFEST_EXACT_ROSTER_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSE
  RAISE EXCEPTION 'OPENING_DERIVATIVE_KIND_NOT_ACTIVATED';
 END IF;
 IF rows IS DISTINCT FROM NEW.expected_rows OR jsonb_array_length(rows)<>NEW.record_count
 OR (SELECT count(DISTINCT x) FROM jsonb_array_elements(rows)x)<>NEW.record_count
 THEN RAISE EXCEPTION 'OPENING_DERIVATIVE_SHAPE_MISMATCH'; END IF;
 RETURN NEW;
END $guard$;
-- Materialize only the bounded extension of the independently reviewed
-- existing publisher. Keep its exact INLINE body and final native JSONB
-- hashing/pagination in place; the original body is not stored in this proposal.
-- The actual protected postgres installer is BYPASSRLS/CREATEROLE, not
-- superuser. Its sole original owner edge is ADMIN only. Install with one
-- exact separate temporary SET edge; do not change the original grant.
DO $projection_owner_baseline$ DECLARE owner_oid oid:='world_v2_postwar_projection_owner'::regrole; BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid=owner_oid AND member='postgres'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid=owner_oid AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role('postgres',owner_oid,'SET') OR pg_has_role('postgres',owner_oid,'USAGE')
 OR has_schema_privilege(owner_oid,'world_v2','CREATE')
 OR (SELECT relowner FROM pg_class WHERE oid=to_regclass('world_v2.postwar_office_projection_document')) IS DISTINCT FROM owner_oid
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_OWNER_BASELINE_REQUIRED';END IF;
END $projection_owner_baseline$;
GRANT world_v2_postwar_projection_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_postwar_projection_owner;
SET LOCAL ROLE world_v2_postwar_projection_owner;
DO $adapt$ DECLARE p record; definition text; replacement text; old_body text;
 decl text:='existing world_v2.postwar_office_projection_document%rowtype;';
 opening text:=' root:=s.canonical_payload::jsonb;seed_sha:=';
 ending text:=' if items is null or jsonb_typeof(items)<>''array''then';
BEGIN
 SELECT p0.*,pg_get_functiondef(p0.oid) AS definition_text INTO p FROM pg_proc p0
 WHERE p0.oid=to_regprocedure('world_v2.publish_postwar_office_projection(text,text,text,text,text,text,text,text)');
 IF NOT FOUND OR pg_get_userbyid(p.proowner)<>'world_v2_postwar_projection_owner' OR NOT p.prosecdef
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
 OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'__REVIEWED_PROJECTION_PUBLISHER_BODY_SHA256__'
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_EXACT_PUBLISHER_REQUIRED'; END IF;
 old_body:=p.prosrc;definition:=p.definition_text;
 IF length(old_body)-length(replace(old_body,decl,''))<>length(decl)
 OR length(old_body)-length(replace(old_body,opening,''))<>length(opening)
 OR length(old_body)-length(replace(old_body,ending,''))<>length(ending)
 OR length(definition)-length(replace(definition,old_body,''))<>length(old_body)
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_EXACT_PUBLISHER_MARKERS_REQUIRED'; END IF;
 replacement:=replace(old_body,decl,decl||'capsule_text text;capsule_sha text;capsule jsonb;');
 replacement:=replace(replacement,opening,$bounded$ if s.payload_storage='CHUNKED' then
  -- CHUNKED is only a real, sealed derivative of the exact approved source.
  -- Never read or aggregate the raw seed chunks in this database publisher.
  select c.capsule_text,c.capsule_sha256,m.canonical_sha256
    into capsule_text,capsule_sha,seed_sha
  from world_v2.opening_office_projection_capsule c
  join world_v2.opening_seed_derivative_manifest d on d.world_id=c.world_id and d.kind=c.kind
    and d.canonical_sha256=c.canonical_sha256
  join world_v2.opening_seed_payload_manifest m on m.world_id=d.world_id and m.canonical_sha256=d.canonical_sha256
  where c.world_id=p_world and c.country_id=p_country and c.office_id=p_office and c.dataset=p_dataset
    and m.seed_fingerprint=s.seed_fingerprint and m.replay_sha256=encode(sha256(convert_to(s.replay_binding,'UTF8')),'hex')
    and m.chunk_count=(select count(*) from world_v2.opening_seed_payload_chunk x where x.world_id=p_world)
    and not exists(select 1 from jsonb_array_elements(m.expected_chunks) obs(spec)
       where not exists(select 1 from world_v2.opening_seed_payload_chunk x where x.world_id=p_world and x.ordinal=(spec->>0)::int and x.chunk_sha256=spec->>2))
    and d.record_count=1120
    and d.record_count=(select count(*) from world_v2.opening_office_projection_capsule x
       where x.world_id=p_world and x.canonical_sha256=m.canonical_sha256)
    and exists(select 1 from jsonb_array_elements(d.expected_rows)x(v)
       where v=jsonb_build_array(c.country_id,c.office_id,c.dataset,octet_length(c.capsule_text),c.capsule_sha256));
  if not found then raise exception 'POSTWAR_VERIFIED_CAPSULE_MANIFEST_REQUIRED' using errcode='55000';end if;
  if s.canonical_payload is not null or s.seed_fingerprint is distinct from p_expected_seed_fingerprint
    or seed_sha is distinct from p_expected_canonical_sha256
    or a.source_bundle_sha256 is distinct from p_expected_source_sha256
    or a.admission_ref is distinct from p_expected_admission_ref
    or s.seed_fingerprint is distinct from a.seed_fingerprint
    or capsule_sha is distinct from encode(sha256(convert_to(capsule_text,'UTF8')),'hex')
  then raise exception 'POSTWAR_FULL_VALIDATION_PINS_DO_NOT_MATCH_STORED_SOURCE'using errcode='23514';end if;
  capsule:=capsule_text::jsonb;
  if not world_v2.office_projection_capsule_payload_matches(capsule,p_country,p_office,p_dataset,seed_sha,s.seed_fingerprint)
  then raise exception 'POSTWAR_CAPSULE_CONTENT_SCOPE_MISMATCH'using errcode='23514';end if;
  items:=capsule->'items';source_pointer:=capsule->'sourcePointer';
  op_source:=jsonb_build_object('sourceVersion',capsule->>'sourceRevision','sourceId',capsule->>'sourceId','payloadHash',capsule->>'sourcePayloadHash');
 elsif s.payload_storage='INLINE' then
$bounded$||opening);
 replacement:=replace(replacement,ending,$bounded$ else raise exception 'POSTWAR_OPENING_PAYLOAD_REPRESENTATION_REQUIRED'using errcode='23514';end if;
$bounded$||ending);
 EXECUTE replace(definition,old_body,replacement);
END $adapt$;
RESET ROLE;

-- Replace only the reviewed projection preactivation trigger, after the
-- bounded publisher and schema above are present. Finance/Social remain shut.
CREATE FUNCTION world_v2.guard_verified_chunked_projection_document()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE s world_v2.opening_seed%rowtype; a record; c record; p jsonb;
 items jsonb; item jsonb; buffer jsonb:='[]'::jsonb; pages int:=1; doc_hash text; doc_ref text;
BEGIN
 SELECT * INTO STRICT s FROM world_v2.opening_seed WHERE world_id=NEW.world_id;
 IF s.payload_storage='INLINE' THEN RETURN NEW; END IF;
 IF s.payload_storage IS DISTINCT FROM 'CHUNKED'
  OR current_user IS DISTINCT FROM 'world_v2_postwar_projection_owner'::name
  OR current_setting('econmind.postwar_projection_world',true) IS DISTINCT FROM NEW.world_id
 THEN RAISE EXCEPTION 'CHUNKED_OPENING_PUBLICATION_NOT_ACTIVATED' USING ERRCODE='55000'; END IF;
 PERFORM 1 FROM world_v2.world_head h WHERE h.world_id=NEW.world_id AND h.world_version=0 AND h.event_sequence=0 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'POSTWAR_PROJECTION_H0_REQUIRED' USING ERRCODE='55000'; END IF;
 SELECT * INTO a FROM world_v2.postwar_projection_admission_header(NEW.world_id);
 IF NOT FOUND THEN RAISE EXCEPTION 'POSTWAR_REAL_IMMUTABLE_ADMISSION_REQUIRED' USING ERRCODE='55000'; END IF;
 PERFORM 1 FROM world_v2.runtime_admission_publication_permit q WHERE 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref FOR SHARE;
 IF EXISTS(SELECT 1 FROM world_v2.runtime_admission_publication_revocation r JOIN world_v2.runtime_admission_publication_permit q USING(authorization_id) WHERE 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref)
 THEN RAISE EXCEPTION 'POSTWAR_ADMISSION_REVOKED' USING ERRCODE='55000'; END IF;
 SELECT x.capsule_text,x.capsule_sha256,m.canonical_sha256 INTO c
 FROM world_v2.opening_office_projection_capsule x
 JOIN world_v2.opening_seed_derivative_manifest d ON d.world_id=x.world_id AND d.kind=x.kind AND d.canonical_sha256=x.canonical_sha256
 JOIN world_v2.opening_seed_payload_manifest m ON m.world_id=d.world_id AND m.canonical_sha256=d.canonical_sha256
 WHERE x.world_id=NEW.world_id AND x.country_id=NEW.country_id AND x.office_id=NEW.office_id AND x.dataset=NEW.dataset
   AND m.seed_fingerprint=s.seed_fingerprint AND m.replay_sha256=encode(sha256(convert_to(s.replay_binding,'UTF8')),'hex')
   AND m.chunk_count=(SELECT count(*) FROM world_v2.opening_seed_payload_chunk z WHERE z.world_id=NEW.world_id)
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(m.expected_chunks) obs(spec)
       WHERE NOT EXISTS(SELECT 1 FROM world_v2.opening_seed_payload_chunk z WHERE z.world_id=NEW.world_id AND z.ordinal=(spec->>0)::int AND z.chunk_sha256=spec->>2))
   AND d.record_count=1120 AND d.record_count=(SELECT count(*) FROM world_v2.opening_office_projection_capsule z WHERE z.world_id=NEW.world_id AND z.canonical_sha256=m.canonical_sha256)
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(d.expected_rows) obs(v)
       WHERE v=jsonb_build_array(x.country_id,x.office_id,x.dataset,octet_length(x.capsule_text),x.capsule_sha256));
 IF NOT FOUND OR c.capsule_sha256 IS DISTINCT FROM encode(sha256(convert_to(c.capsule_text,'UTF8')),'hex')
 THEN RAISE EXCEPTION 'POSTWAR_VERIFIED_CAPSULE_MANIFEST_REQUIRED' USING ERRCODE='55000'; END IF;
 p:=c.capsule_text::jsonb;
 IF NOT world_v2.office_projection_capsule_payload_matches(p,NEW.country_id,NEW.office_id,NEW.dataset,c.canonical_sha256,s.seed_fingerprint)
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_CONTENT_SCOPE_MISMATCH' USING ERRCODE='23514'; END IF;
 items:=p->'items';
 doc_hash:=encode(sha256(convert_to(items::text,'UTF8')),'hex');
 doc_ref:='POSTWAR_PROJECTION_'||upper(encode(sha256(convert_to(jsonb_build_array(NEW.world_id,NEW.country_id,NEW.office_id,NEW.dataset,s.seed_fingerprint,a.admission_ref,c.canonical_sha256,doc_hash)::text,'UTF8')),'hex'));
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  IF octet_length(jsonb_build_array(item)::text)>48000 THEN RAISE EXCEPTION 'POSTWAR_PROJECTION_SINGLE_ROW_TOO_LARGE' USING ERRCODE='54000'; END IF;
  IF jsonb_array_length(buffer)>=100 OR octet_length((buffer||jsonb_build_array(item))::text)>48000 THEN pages:=pages+1;buffer:='[]'::jsonb; END IF;
  buffer:=buffer||jsonb_build_array(item);
 END LOOP;
 IF NEW.document_ref IS DISTINCT FROM doc_ref
 OR NEW.document_sha256 IS DISTINCT FROM doc_hash
 OR NEW.source_version IS DISTINCT FROM ('sha256:'||encode(sha256(convert_to(doc_ref||doc_hash,'UTF8')),'hex'))
 OR NEW.source_revision IS DISTINCT FROM p->>'sourceRevision'
 OR NEW.source_id IS DISTINCT FROM p->>'sourceId'
 OR NEW.source_payload_hash IS DISTINCT FROM p->>'sourcePayloadHash'
 OR NEW.source_pointer IS DISTINCT FROM p->'sourcePointer'
 OR NEW.total_rows IS DISTINCT FROM jsonb_array_length(items)
 OR NEW.page_count IS DISTINCT FROM pages
 OR NEW.seed_id IS DISTINCT FROM s.seed_id OR NEW.seed_fingerprint IS DISTINCT FROM s.seed_fingerprint
 OR NEW.canonical_seed_sha256 IS DISTINCT FROM c.canonical_sha256
 OR NEW.admission_ref IS DISTINCT FROM a.admission_ref OR NEW.source_bundle_sha256 IS DISTINCT FROM a.source_bundle_sha256
 OR NEW.model_version IS DISTINCT FROM a.model_version OR NEW.replay_binding IS DISTINCT FROM a.replay_binding
 OR NEW.projection_version IS DISTINCT FROM 'postwar-office-projection.v1'
 OR NEW.world_version IS DISTINCT FROM 0::bigint OR NEW.event_sequence IS DISTINCT FROM 0::bigint
 THEN RAISE EXCEPTION 'POSTWAR_CHUNKED_PROJECTION_DOCUMENT_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION world_v2.guard_verified_chunked_projection_document() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.guard_verified_chunked_projection_document() TO world_v2_postwar_projection_owner;
-- Only this exact projection trigger is replaced. Other legacy publication
-- guards (Finance/Social) remain active and fail closed.
SET LOCAL ROLE world_v2_postwar_projection_owner;
DROP TRIGGER aa_chunked_projection_preactivation_guard ON world_v2.postwar_office_projection_document;
CREATE TRIGGER aa_chunked_projection_preactivation_guard
 BEFORE INSERT ON world_v2.postwar_office_projection_document FOR EACH ROW
 EXECUTE FUNCTION world_v2.guard_verified_chunked_projection_document();

RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_postwar_projection_owner;
REVOKE world_v2_postwar_projection_owner FROM postgres GRANTED BY postgres;
DO $projection_owner_restored$ DECLARE owner_oid oid:='world_v2_postwar_projection_owner'::regrole; BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid=owner_oid AND member='postgres'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid=owner_oid AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role('postgres',owner_oid,'SET') OR pg_has_role('postgres',owner_oid,'USAGE')
 OR has_schema_privilege(owner_oid,'world_v2','CREATE')
 THEN RAISE EXCEPTION 'POSTWAR_CAPSULE_OWNER_ACL_NOT_RESTORED';END IF;
END $projection_owner_restored$;
