-- SOURCE-ONLY candidate for the companion protected release chain.
-- Requires the merged OS verified-operator guard and independently reviewed
-- A-line atomic import. Never applies automatically or starts World/Clock.
BEGIN;
SET LOCAL search_path = pg_catalog,pg_temp;
DO $pre$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname=session_user AND rolbypassrls)
    OR NOT pg_has_role(current_user,'world_v2_admission_owner','USAGE')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='world_v2.runtime_opening_admission'::regclass
      AND conname='season1_block_admission_until_review' AND convalidated AND conislocal
      AND pg_get_expr(conbin,conrelid)='(world_id <> ''WORLD_POSTWAR_GCU_OPENING_20261029_V1''::text)')
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='world_v2.runtime_opening_admission'::regclass
      AND tgname='runtime_opening_admission_requires_real_publication' AND tgenabled='O'
      AND tgfoid='world_v2.guard_runtime_opening_admission_publication()'::regprocedure)
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='world_v2.runtime_admission_publication_permit'::regclass
      AND tgname='runtime_admission_permit_exact' AND tgenabled='O'
      AND tgfoid='world_v2.validate_runtime_admission_permit()'::regprocedure)
    OR to_regprocedure('public.get_season1_world_launch_access()') IS NULL
    OR to_regprocedure('private.can_control_season1_world_launch(uuid)') IS NULL
    OR EXISTS (SELECT FROM world_v2.runtime_opening_admission)
    OR EXISTS (SELECT FROM world_v2.runtime_admission_publication_permit)
    OR EXISTS (SELECT FROM world_v2.runtime_admission_publication_revocation)
  THEN RAISE EXCEPTION 'SEASON1_DUAL_ADMISSION_REVIEWED_BASE_REQUIRED'; END IF;
END $pre$;

-- Existing signed path remains signed, non-null, and routed through exactly
-- the old trigger bodies. Dual native evidence is typed, not a fake signature.
ALTER TABLE world_v2.runtime_admission_publication_permit
 ADD COLUMN authorization_kind text NOT NULL DEFAULT 'SIGNED',
 ALTER COLUMN signature_base64url DROP NOT NULL,
 ALTER COLUMN caller_session_role DROP NOT NULL,
 ADD CONSTRAINT season1_permit_authority_kind CHECK (
  (authorization_kind='SIGNED' AND signature_base64url IS NOT NULL AND caller_session_role IS NOT NULL)
  OR (authorization_kind='DUAL_ADMIN_NATIVE' AND signature_base64url IS NULL AND caller_session_role IS NULL));
ALTER TABLE world_v2.runtime_opening_admission
 ADD COLUMN authorization_kind text NOT NULL DEFAULT 'SIGNED'
 CHECK (authorization_kind IN ('SIGNED','DUAL_ADMIN_NATIVE'));
CREATE TABLE world_v2.season1_admission_operator_review (
  world_id text NOT NULL CHECK(world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1'),
  operator_subject uuid NOT NULL,
  evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
  binding_sha256 text NOT NULL CHECK(binding_sha256 ~ '^[a-f0-9]{64}$'),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(world_id,operator_subject)
);
ALTER TABLE world_v2.season1_admission_operator_review ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_v2.season1_admission_operator_review FORCE ROW LEVEL SECURITY;
REVOKE ALL ON world_v2.season1_admission_operator_review FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER season1_admission_review_immutable BEFORE UPDATE OR DELETE ON world_v2.season1_admission_operator_review
FOR EACH ROW EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();
CREATE TRIGGER season1_admission_review_notruncate BEFORE TRUNCATE ON world_v2.season1_admission_operator_review
FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();

CREATE FUNCTION world_v2.season1_admission_evidence(p_records boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE s record; h world_v2.world_head%ROWTYPE;
  a world_v2.opening_seed_simulation_source%ROWTYPE; records jsonb; target text; base jsonb; n integer; m record; seed_bytes bigint; chunk_manifest_sha text;
BEGIN
  SELECT * INTO STRICT h FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1';
  -- Payload mode column is optional until the reviewed CHUNKED migration.
  -- Never parse inline or assemble seed chunks inside this routine.
  IF EXISTS(SELECT FROM pg_attribute WHERE attrelid='world_v2.opening_seed'::regclass AND attname='payload_storage' AND NOT attisdropped) THEN
   SELECT world_id,seed_id,seed_fingerprint,opening_world_version,replay_binding,payload_storage,
    (canonical_payload IS NULL) AS inline_absent,octet_length(canonical_payload) canonical_size
   INTO STRICT s FROM world_v2.opening_seed WHERE world_id=h.world_id;
  ELSE
   SELECT world_id,seed_id,seed_fingerprint,opening_world_version,replay_binding,'INLINE'::text AS payload_storage,
    (canonical_payload IS NULL) AS inline_absent,octet_length(canonical_payload) canonical_size
   INTO STRICT s FROM world_v2.opening_seed WHERE world_id=h.world_id;
  END IF;
  SELECT * INTO STRICT a FROM world_v2.opening_seed_simulation_source WHERE world_id=h.world_id;
  SELECT encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),
       (SELECT oid::text FROM pg_database WHERE datname=current_database()))::text,'UTF8')),'hex')
    INTO target FROM pg_control_system() WHERE NOT pg_is_in_recovery() AND inet_server_addr() IS NOT NULL;
  IF s.payload_storage='INLINE' THEN
   IF s.inline_absent OR s.canonical_size IS DISTINCT FROM 125315740
   THEN RAISE EXCEPTION 'SEASON1_INLINE_PAYLOAD_PROOF_REQUIRED'; END IF;
   seed_bytes:=s.canonical_size;
  ELSIF s.payload_storage='CHUNKED' THEN
   IF NOT s.inline_absent OR to_regclass('world_v2.opening_seed_payload_manifest') IS NULL
     OR to_regclass('world_v2.opening_seed_payload_chunk') IS NULL
   THEN RAISE EXCEPTION 'SEASON1_CHUNKED_PAYLOAD_PROOF_REQUIRED'; END IF;
   SELECT * INTO STRICT m FROM world_v2.opening_seed_payload_manifest WHERE world_id=h.world_id AND seed_fingerprint=s.seed_fingerprint;
   IF m.canonical_sha256 IS DISTINCT FROM 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
     OR m.replay_sha256 IS DISTINCT FROM 'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc'
     OR m.canonical_bytes IS DISTINCT FROM 125315740 OR m.chunk_count IS DISTINCT FROM 60
     OR m.authorization_manifest_sha256 IS DISTINCT FROM a.authorization_manifest_sha256
     OR m.release_manifest_sha256 IS DISTINCT FROM a.release_manifest_sha256
     OR m.native_run_id IS DISTINCT FROM a.native_run_id
     OR jsonb_array_length(m.expected_chunks) IS DISTINCT FROM m.chunk_count
     OR (SELECT count(*) FROM pg_class WHERE oid IN ('world_v2.opening_seed_payload_manifest'::regclass,'world_v2.opening_seed_payload_chunk'::regclass)
         AND relowner='postgres'::regrole AND relrowsecurity AND relforcerowsecurity)<>2
     OR EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) e
        WHERE c.oid IN ('world_v2.opening_seed_payload_manifest'::regclass,'world_v2.opening_seed_payload_chunk'::regclass)
          AND e.grantee IN (0,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole))
     OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='world_v2.opening_seed_payload_chunk'::regclass
       AND contype='c' AND convalidated
       AND pg_get_expr(conbin,conrelid)='(encode(sha256(content), ''hex''::text) = chunk_sha256)')
     OR EXISTS(SELECT FROM jsonb_array_elements(m.expected_chunks) WITH ORDINALITY AS x(spec,ord)
       FULL JOIN (SELECT ordinal,octet_length(content) AS n,chunk_sha256 FROM world_v2.opening_seed_payload_chunk WHERE world_id=h.world_id) c
         ON c.ordinal=x.ord-1
       WHERE x.ord IS NULL OR c.ordinal IS NULL OR jsonb_typeof(x.spec) IS DISTINCT FROM 'array'
          OR jsonb_array_length(x.spec) IS DISTINCT FROM 3 OR x.spec->>0 IS DISTINCT FROM c.ordinal::text
          OR x.spec->>1 IS DISTINCT FROM c.n::text OR x.spec->>2 IS DISTINCT FROM c.chunk_sha256)
     OR (SELECT COALESCE(sum(octet_length(content)),0) FROM world_v2.opening_seed_payload_chunk WHERE world_id=h.world_id) IS DISTINCT FROM m.canonical_bytes
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='world_v2.opening_seed_payload_manifest'::regclass
       AND tgname IN ('opening_seed_payload_manifest_immutable','opening_seed_payload_manifest_no_truncate') AND tgenabled='O'
       AND tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)<>2
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='world_v2.opening_seed_payload_chunk'::regclass
       AND tgname IN ('opening_seed_payload_chunks_immutable','opening_seed_payload_chunks_no_truncate') AND tgenabled='O'
       AND tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)<>2
     OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='world_v2.opening_seed_payload_manifest'::regclass
       AND tgname='opening_seed_payload_manifest_insert_scope' AND tgenabled='O'
       AND tgfoid='world_v2.guard_opening_seed_payload_manifest()'::regprocedure)
     OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='world_v2.opening_seed_payload_chunk'::regclass
       AND tgname='opening_seed_payload_chunk_insert_scope' AND tgenabled='O'
       AND tgfoid='world_v2.guard_opening_seed_payload_chunk()'::regprocedure)
   THEN RAISE EXCEPTION 'SEASON1_CHUNKED_PAYLOAD_MANIFEST_MISMATCH'; END IF;
   seed_bytes:=m.canonical_bytes;
   chunk_manifest_sha:=encode(sha256(convert_to(m.expected_chunks::text,'UTF8')),'hex');
  ELSE RAISE EXCEPTION 'SEASON1_PAYLOAD_STORAGE_UNKNOWN'; END IF;
  IF target IS DISTINCT FROM a.target_sha256 OR h.world_version<>0 OR h.event_sequence<>0
    OR s.seed_id<>'SEED_POSTWAR_GCU_OPENING_20261029_V1'
    OR s.seed_fingerprint<>'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
    OR a.seed_fingerprint<>s.seed_fingerprint OR s.opening_world_version<>0
    OR encode(sha256(convert_to(s.replay_binding,'UTF8')),'hex')<>'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc'
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='world_v2.opening_seed'::regclass
       AND tgname='opening_seed_is_immutable' AND tgenabled='O'
       AND tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='world_v2.opening_seed_simulation_source'::regclass
       AND tgname IN ('opening_simulation_immutable','opening_simulation_no_truncate') AND tgenabled='O'
       AND tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)<>2
    OR a.approval_actor_id<>258837680 OR a.native_run_id<=0
    OR a.authorization_reference IS DISTINCT FROM 'DUALADMIN_'||upper(a.authorization_manifest_sha256)
    OR encode(sha256(convert_to(a.rows_jsonl,'UTF8')),'hex')<>'8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee'
    OR EXISTS(SELECT FROM world_v2.authoritative_event)
    OR EXISTS(SELECT FROM world_v2.inventory_posting)
    OR EXISTS(SELECT FROM world_v2.financial_posting_batch)
    OR EXISTS(SELECT FROM world_v2.command_submission)
    OR EXISTS(SELECT FROM world_v2.world_writer_lease)
    OR EXISTS(SELECT FROM world_v2.world_command_execution_registration)
    OR EXISTS(SELECT FROM world_v2.runtime_read_seat)
    OR EXISTS(SELECT FROM world_v2.current_commit_authorization)
  THEN RAISE EXCEPTION 'SEASON1_DUAL_ADMISSION_EXACT_H0_REQUIRED'; END IF;
  IF p_records THEN
    SELECT count(*)::int,jsonb_agg(jsonb_build_array(k.key,encode(sha256(convert_to(l.line,'UTF8')),'hex')) ORDER BY l.ordinal)
      INTO n, records FROM string_to_table(left(a.rows_jsonl,-1),E'\n') WITH ORDINALITY AS l(line,ordinal)
      JOIN (SELECT 'COUNTRY_'||lpad(i::text,2,'0')||':'||category AS key, (i-1)*7+j AS ordinal
        FROM generate_series(1,70)i CROSS JOIN unnest(ARRAY['countryAllocationAndSeats','facilityOperations',
        'mineralExtraction','waterRights','gridAndPower','employmentAndWages','publicServiceAssets']) WITH ORDINALITY AS c(category,j)) k USING(ordinal);
    IF n<>490 OR array_length(string_to_array(left(a.rows_jsonl,-1),E'\n'),1)<>490
    THEN RAISE EXCEPTION 'SEASON1_DUAL_ADMISSION_EXACT_490_REQUIRED'; END IF;
  END IF;
  base:=jsonb_build_object('schemaVersion','season1-dual-admin-opening-review-v1',
   'worldId',h.world_id,'seedId',s.seed_id,'seedFingerprint',s.seed_fingerprint,
   'seedVerification',CASE WHEN s.payload_storage='CHUNKED' THEN 'A_IMMUTABLE_CHUNKS_COMMIT_PIN' ELSE 'A_IMMUTABLE_COMMIT_PIN' END,'payloadStorage',s.payload_storage,'chunkManifestSha256',chunk_manifest_sha,'seedOctets',seed_bytes,'replaySha256','bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc',
   'seedSha256','fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
   'simulationSha256','8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
   'targetSha256',target,'batchId',a.authorization_reference,'releaseManifestSha256',a.release_manifest_sha256,
   'authorizationManifestSha256',a.authorization_manifest_sha256,'nativeRunId',a.native_run_id::text,
   'reviewedOsCommit',a.reviewed_os_commit,'modelVersion',s.replay_binding::json->>'modelVersion',
   'replayBinding',s.replay_binding,'worldVersion','0','eventSequence','0');
  IF p_records THEN RETURN base||jsonb_build_object('records',records); END IF;
  RETURN base;
END $f$;
REVOKE ALL ON FUNCTION world_v2.season1_admission_evidence(boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Only an actual OS authenticated request may record a review. A postgres
-- management session with fabricated JWT GUCs is explicitly not a substitute.
CREATE FUNCTION public.get_season1_opening_review()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE e jsonb;
BEGIN
 IF session_user<>'authenticator' OR current_setting('role')<>'authenticated'
   OR public.get_season1_world_launch_access() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'SEASON1_ACTUAL_ADMIN_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 e:=world_v2.season1_admission_evidence();
 RETURN jsonb_build_object('evidence',e,'evidenceSha256',encode(sha256(convert_to(e::text,'UTF8')),'hex'));
END $f$;
CREATE FUNCTION public.confirm_season1_opening_review(p_evidence_sha256 text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE e jsonb; d text; binding text; old text;
BEGIN
 IF session_user<>'authenticator' OR current_setting('role')<>'authenticated'
   OR public.get_season1_world_launch_access() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'SEASON1_ACTUAL_ADMIN_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' FOR SHARE;
 IF EXISTS(SELECT FROM world_v2.runtime_opening_admission)
 THEN RAISE EXCEPTION 'SEASON1_ALREADY_ADMITTED'; END IF;
 e:=world_v2.season1_admission_evidence(); d:=encode(sha256(convert_to(e::text,'UTF8')),'hex');
 IF p_evidence_sha256 IS DISTINCT FROM d THEN RAISE EXCEPTION 'SEASON1_REVIEW_DIGEST_CHANGED'; END IF;
 binding:=encode(sha256(convert_to((e-'records')::text,'UTF8')),'hex');
 INSERT INTO world_v2.season1_admission_operator_review(world_id,operator_subject,evidence_sha256,binding_sha256)
 VALUES(e->>'worldId',auth.uid(),d,binding) ON CONFLICT DO NOTHING;
 SELECT evidence_sha256 INTO STRICT old FROM world_v2.season1_admission_operator_review WHERE world_id=e->>'worldId' AND operator_subject=auth.uid() AND binding_sha256=binding;
 IF old IS DISTINCT FROM d THEN RAISE EXCEPTION 'SEASON1_REVIEW_IMMUTABLE_CONFLICT'; END IF;
 RETURN d;
END $f$;
REVOKE ALL ON FUNCTION public.get_season1_opening_review(),public.confirm_season1_opening_review(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_season1_opening_review(),public.confirm_season1_opening_review(text) TO authenticated;

CREATE FUNCTION world_v2.season1_dual_admission_authorization()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE e jsonb; d text; binding text; approvals jsonb; variants integer;
BEGIN
 e:=world_v2.season1_admission_evidence(false); binding:=encode(sha256(convert_to(e::text,'UTF8')),'hex');
 SELECT jsonb_agg(jsonb_build_object('operatorSha256',encode(sha256(convert_to(operator_subject::text,'UTF8')),'hex'),
         'reviewedAt',to_char(reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
         ORDER BY operator_subject),min(evidence_sha256),count(DISTINCT evidence_sha256)::int
 INTO approvals,d,variants FROM world_v2.season1_admission_operator_review
 WHERE world_id=e->>'worldId' AND binding_sha256=binding AND private.can_control_season1_world_launch(operator_subject) IS TRUE;
 IF jsonb_array_length(approvals) IS DISTINCT FROM 2 OR variants<>1 THEN
   RAISE EXCEPTION 'SEASON1_TWO_ACTUAL_ADMIN_REVIEWS_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('schemaVersion','season1-native-dual-admin-admission-v1',
   'purpose','AUTHORIZE_OFFICIAL_OPENING_ADMISSION_PUBLICATION','worldId',e->>'worldId','seedId',e->>'seedId',
   'seedFingerprint',e->>'seedFingerprint','modelVersion',e->>'modelVersion','replayBinding',e->>'replayBinding',
   'sourceBundleSha256',e->>'seedSha256','simulationSha256',e->>'simulationSha256','batchId',e->>'batchId',
   'targetSha256',e->>'targetSha256','evidenceSha256',d,'nativeImportRunId',e->>'nativeRunId','approvals',approvals)::text;
END $f$;
REVOKE ALL ON FUNCTION world_v2.season1_dual_admission_authorization() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION world_v2.validate_season1_native_admission_permit()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE b text; j jsonb; d text;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('role')<>'none'
 OR NOT pg_has_role(current_user,'world_v2_admission_owner','USAGE')
 THEN RAISE EXCEPTION 'SEASON1_PROTECTED_RELEASE_REQUIRED' USING ERRCODE='42501'; END IF;
 b:=world_v2.season1_dual_admission_authorization(); j:=b::jsonb; d:=encode(sha256(convert_to(b,'UTF8')),'hex');
 IF NEW.authorization_kind<>'DUAL_ADMIN_NATIVE' OR NEW.canonical_authorization IS DISTINCT FROM b
   OR NEW.authorization_sha256 IS DISTINCT FROM d OR NEW.authorization_id IS DISTINCT FROM 'DUALADM_'||upper(d)
   OR NEW.signature_base64url IS NOT NULL OR NEW.caller_session_role IS NOT NULL
   OR NEW.world_id IS DISTINCT FROM j->>'worldId' OR NEW.seed_id IS DISTINCT FROM j->>'seedId'
   OR NEW.seed_fingerprint IS DISTINCT FROM j->>'seedFingerprint' OR NEW.model_version IS DISTINCT FROM j->>'modelVersion'
   OR NEW.replay_binding IS DISTINCT FROM j->>'replayBinding' OR NEW.source_bundle_sha256 IS DISTINCT FROM j->>'sourceBundleSha256'
   OR NEW.valid_from>clock_timestamp() OR NEW.valid_until<=clock_timestamp()
   OR NEW.valid_until-NEW.valid_from>interval '5 minutes'
 THEN RAISE EXCEPTION 'SEASON1_NATIVE_PERMIT_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $f$;
CREATE FUNCTION world_v2.guard_season1_native_admission()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE p world_v2.runtime_admission_publication_permit%ROWTYPE;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('role')<>'none'
 OR NOT pg_has_role(current_user,'world_v2_admission_owner','USAGE')
 THEN RAISE EXCEPTION 'SEASON1_PROTECTED_RELEASE_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT p FROM world_v2.runtime_admission_publication_permit q
 WHERE q.authorization_kind='DUAL_ADMIN_NATIVE' AND 'ADMISSION_'||upper(q.authorization_sha256)=NEW.admission_ref FOR SHARE;
 IF EXISTS(SELECT 1 FROM world_v2.runtime_admission_publication_revocation WHERE authorization_id=p.authorization_id)
 OR p.canonical_authorization IS DISTINCT FROM world_v2.season1_dual_admission_authorization()
 OR NEW.world_id IS DISTINCT FROM p.world_id OR NEW.seed_id IS DISTINCT FROM p.seed_id
 OR NEW.seed_fingerprint IS DISTINCT FROM p.seed_fingerprint OR NEW.model_version IS DISTINCT FROM p.model_version
 OR NEW.replay_binding IS DISTINCT FROM p.replay_binding
 OR NEW.admitted_at_real<p.valid_from OR NEW.admitted_at_real>=p.valid_until
 THEN RAISE EXCEPTION 'SEASON1_NATIVE_ADMISSION_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION world_v2.validate_season1_native_admission_permit(),world_v2.guard_season1_native_admission()
  FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER runtime_admission_permit_exact ON world_v2.runtime_admission_publication_permit;
CREATE TRIGGER runtime_admission_permit_exact BEFORE INSERT ON world_v2.runtime_admission_publication_permit
FOR EACH ROW WHEN (NEW.authorization_kind='SIGNED') EXECUTE FUNCTION world_v2.validate_runtime_admission_permit();
CREATE TRIGGER season1_native_permit_exact BEFORE INSERT ON world_v2.runtime_admission_publication_permit
FOR EACH ROW WHEN (NEW.authorization_kind='DUAL_ADMIN_NATIVE') EXECUTE FUNCTION world_v2.validate_season1_native_admission_permit();
DROP TRIGGER runtime_opening_admission_requires_real_publication ON world_v2.runtime_opening_admission;
CREATE TRIGGER runtime_opening_admission_requires_real_publication BEFORE INSERT ON world_v2.runtime_opening_admission
FOR EACH ROW WHEN (NEW.authorization_kind='SIGNED') EXECUTE FUNCTION world_v2.guard_runtime_opening_admission_publication();
CREATE TRIGGER season1_native_admission_requires_real_review BEFORE INSERT ON world_v2.runtime_opening_admission
FOR EACH ROW WHEN (NEW.authorization_kind='DUAL_ADMIN_NATIVE') EXECUTE FUNCTION world_v2.guard_season1_native_admission();

-- The protected release explicitly calls this once. Any failure rolls back
-- the genuine permit, HOLD removal, and admission together; no Clock/intake.
CREATE FUNCTION world_v2.publish_season1_native_dual_admission()
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE b text; d text; j jsonb; t timestamptz; v text;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('role')<>'none'
 OR NOT pg_has_role(current_user,'world_v2_admission_owner','USAGE')
 THEN RAISE EXCEPTION 'SEASON1_PROTECTED_RELEASE_REQUIRED' USING ERRCODE='42501'; END IF;
 -- No lock upgrading from a review operation: publisher locks tables upfront.
 LOCK TABLE world_v2.world_head IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE world_v2.runtime_opening_admission IN ACCESS EXCLUSIVE MODE;
 LOCK TABLE world_v2.opening_seed,world_v2.opening_seed_simulation_source,
 world_v2.season1_admission_operator_review,world_v2.runtime_read_seat,world_v2.current_commit_authorization,
 world_v2.authoritative_event,world_v2.command_submission,world_v2.inventory_posting,world_v2.financial_posting_batch,
 world_v2.world_command_execution_registration,world_v2.world_writer_lease IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE public.profiles,private.superme_platform_admins IN SHARE MODE;
 IF EXISTS(SELECT FROM world_v2.runtime_opening_admission)
 OR EXISTS(SELECT FROM world_v2.runtime_admission_publication_permit)
 THEN RAISE EXCEPTION 'SEASON1_ADMISSION_UNKNOWN_OR_ALREADY_PUBLISHED_RECONCILE'; END IF;
 IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='world_v2.runtime_opening_admission'::regclass
   AND conname='season1_block_admission_until_review' AND convalidated AND conislocal
   AND pg_get_expr(conbin,conrelid)='(world_id <> ''WORLD_POSTWAR_GCU_OPENING_20261029_V1''::text)')
 THEN RAISE EXCEPTION 'SEASON1_HOLD_REQUIRED'; END IF;
 b:=world_v2.season1_dual_admission_authorization(); j:=b::jsonb;
 d:=encode(sha256(convert_to(b,'UTF8')),'hex'); t:=clock_timestamp(); v:='ADMISSION_'||upper(d);
 INSERT INTO world_v2.runtime_admission_publication_permit(authorization_id,authorization_sha256,canonical_authorization,
 signature_base64url,world_id,seed_id,seed_fingerprint,model_version,replay_binding,source_bundle_sha256,
 caller_session_role,valid_from,valid_until,authorization_kind)
 VALUES('DUALADM_'||upper(d),d,b,NULL,j->>'worldId',j->>'seedId',j->>'seedFingerprint',j->>'modelVersion',
 j->>'replayBinding',j->>'sourceBundleSha256',NULL,t,t+interval '5 minutes','DUAL_ADMIN_NATIVE');
 ALTER TABLE world_v2.runtime_opening_admission DROP CONSTRAINT season1_block_admission_until_review;
 INSERT INTO world_v2.runtime_opening_admission(world_id,admission_ref,seed_id,seed_fingerprint,model_version,replay_binding,admitted_at_real,authorization_kind)
 VALUES(j->>'worldId',v,j->>'seedId',j->>'seedFingerprint',j->>'modelVersion',j->>'replayBinding',clock_timestamp(),'DUAL_ADMIN_NATIVE');
 RETURN v;
END $f$;
REVOKE ALL ON FUNCTION world_v2.publish_season1_native_dual_admission() FROM PUBLIC,anon,authenticated,service_role;

-- Finance must serialize against genuine permit revocation using the existing
-- permit owner. SELECT-only postgres / finance caller must not fake FOR SHARE
-- permission. This exact definer helper cannot mutate a permit.
CREATE FUNCTION world_v2.season1_lock_native_capacity_admission(p_ref text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $f$
DECLARE p world_v2.runtime_admission_publication_permit%ROWTYPE; a world_v2.runtime_opening_admission%ROWTYPE; j jsonb;
BEGIN
 -- An append-only revocation locks the permit row but does not replace it.
 -- An older repeatable-read snapshot can miss a committed revoke even after
 -- the row lock is acquired. Require fresh command snapshots for publication.
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
   RAISE EXCEPTION 'SEASON1_NATIVE_CAPACITY_FRESH_SNAPSHOT_REQUIRED' USING ERRCODE='25001'; END IF;
 IF p_ref !~ '^ADMISSION_[A-F0-9]{64}$' THEN RAISE EXCEPTION 'SEASON1_REAL_ADMISSION_REQUIRED'; END IF;
 SELECT * INTO STRICT a FROM world_v2.runtime_opening_admission WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1'
  AND admission_ref=p_ref AND authorization_kind='DUAL_ADMIN_NATIVE';
 SELECT * INTO STRICT p FROM world_v2.runtime_admission_publication_permit x
  WHERE 'ADMISSION_'||upper(x.authorization_sha256)=p_ref AND x.world_id=a.world_id AND x.seed_id=a.seed_id
   AND x.seed_fingerprint=a.seed_fingerprint AND x.model_version=a.model_version AND x.replay_binding=a.replay_binding
   AND x.authorization_kind='DUAL_ADMIN_NATIVE' AND a.admitted_at_real>=x.valid_from AND a.admitted_at_real<x.valid_until FOR SHARE;
 IF EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation WHERE authorization_id=p.authorization_id)
 THEN RAISE EXCEPTION 'SEASON1_REAL_ADMISSION_REVOKED'; END IF;
 j:=p.canonical_authorization::jsonb;
 IF p.source_bundle_sha256<>'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
    OR j->>'simulationSha256'<>'8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee'
    OR j->>'schemaVersion'<>'season1-native-dual-admin-admission-v1'
    OR p.authorization_sha256<>encode(sha256(convert_to(p.canonical_authorization,'UTF8')),'hex')
 THEN RAISE EXCEPTION 'SEASON1_NATIVE_ADMISSION_BINDING_CHANGED'; END IF;
 RETURN jsonb_build_object('worldId',a.world_id,'seedId',a.seed_id,'seedFingerprint',a.seed_fingerprint,
  'modelVersion',a.model_version,'admissionRef',a.admission_ref,'canonicalSeedSha256',p.source_bundle_sha256);
END $f$;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_admission_owner;
ALTER FUNCTION world_v2.season1_lock_native_capacity_admission(text) OWNER TO world_v2_admission_owner;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_admission_owner;
REVOKE ALL ON FUNCTION world_v2.season1_lock_native_capacity_admission(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.season1_lock_native_capacity_admission(text) TO world_v2_finance_budget_source_owner;
COMMIT;

