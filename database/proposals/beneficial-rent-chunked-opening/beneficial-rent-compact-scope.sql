-- REVIEW ONLY. No install, source publication, login, role enrollment, lease,
-- clock, or command. The protected installer must separately bind this exact
-- archived-source proposal. No raw CHUNKED grants to operational principals.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_SCOPE_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $guard$ BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_SCOPE_NATIVE_INSTALLER_REQUIRED' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN('world_v2_beneficial_rent_source_owner','world_v2_beneficial_rent_source_publisher','world_v2_beneficial_rent_source_reader') AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))<>3
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_EXACT_FIXED_NOLOGIN_ROLES_REQUIRED' USING ERRCODE='42501'; END IF;
END $guard$;

CREATE TABLE world_v2.beneficial_rent_compact_scope (
 world_id text PRIMARY KEY REFERENCES world_v2.opening_seed_payload_manifest(world_id),
 seed_id text NOT NULL,
 seed_fingerprint text NOT NULL,
 parent_seed_fingerprint text NOT NULL,
 canonical_seed_sha256 text NOT NULL CHECK(canonical_seed_sha256~'^[a-f0-9]{64}$'),
 source_native_run_id bigint NOT NULL CHECK(source_native_run_id>0),
 source_authorization_sha256 text NOT NULL CHECK(source_authorization_sha256~'^[a-f0-9]{64}$'),
 source_release_sha256 text NOT NULL CHECK(source_release_sha256~'^[a-f0-9]{64}$'),
 archive_sha256 text NOT NULL CHECK(archive_sha256~'^[a-f0-9]{64}$'),
 bundle_sha256 text NOT NULL CHECK(bundle_sha256~'^[a-f0-9]{64}$'),
 bundle_bytes integer NOT NULL CHECK(bundle_bytes BETWEEN 1 AND 4194304),
 scope_tuple_sha256 text NOT NULL CHECK(scope_tuple_sha256~'^[a-f0-9]{64}$'),
 -- country, verified individual receipt fingerprint, actual supplemental
 -- source ID, exact source payload hash, actual reclassification batch ID,
 -- SHA256 of the canonical original receipt. No copy of the financial data.
 scope_tuples jsonb NOT NULL CHECK(jsonb_typeof(scope_tuples)='array' AND jsonb_array_length(scope_tuples)=70),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256~'^[a-f0-9]{64}$')
);

-- Match the archived Core's ordinal key order, independently of PostgreSQL
-- database locale (en_US can order scope_tuples before scope_tuple_sha256).
-- This helper has no relation access and does not change global canonical_json.
CREATE FUNCTION world_v2.beneficial_rent_compact_canonical_json(value jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $canonical$
DECLARE rendered text;
BEGIN
 CASE jsonb_typeof(value)
 WHEN 'object' THEN
  SELECT '{'||coalesce(string_agg(to_jsonb(x.key)::text||':'||world_v2.beneficial_rent_compact_canonical_json(x.value),',' ORDER BY x.key COLLATE "C"),'')||'}'
  INTO rendered FROM jsonb_each(value)x;
 WHEN 'array' THEN
  SELECT '['||coalesce(string_agg(world_v2.beneficial_rent_compact_canonical_json(x.value),',' ORDER BY x.ordinality),'')||']'
  INTO rendered FROM jsonb_array_elements(value) WITH ORDINALITY x(value,ordinality);
 ELSE rendered:=value::text;
 END CASE;
 RETURN rendered;
END $canonical$;
CREATE FUNCTION world_v2.assert_beneficial_rent_compact_scope_original(m world_v2.beneficial_rent_compact_scope)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $guard$
 SELECT m.world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1'
  AND m.seed_id='SEED_POSTWAR_GCU_OPENING_20261029_V1'
  AND m.seed_fingerprint='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
  AND m.parent_seed_fingerprint='sha256:cfc55796562b44bd616f33082cbbafd9dbd43d58733a24ac550339cbc8376274'
  AND m.canonical_seed_sha256='fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
  AND m.source_native_run_id=51081383307
  AND m.source_authorization_sha256='4577973b3cfcaf9b1337a0ff935418d4aaaffbc07707fab71356d40a235c7a0f'
  AND m.source_release_sha256='175fb405e6c05953dae9859b301db8efa047a179c2660cf005ab5f0a984c05bd'
  AND m.archive_sha256='2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72'
  AND m.bundle_sha256='2bb1999d9c2f67277d0252237887a73227fc60909d2883d2eb642e6811c7bf02'
  AND m.bundle_bytes=645032
  AND m.scope_tuple_sha256='03ca2ac49c6021837159fb4fb8a01e26f61e1b24babf623e78cf70a64c26e14a'
  AND m.scope_tuple_sha256=encode(sha256(convert_to(world_v2.beneficial_rent_compact_canonical_json(m.scope_tuples),'UTF8')),'hex')
  AND m.manifest_sha256=encode(sha256(convert_to(world_v2.beneficial_rent_compact_canonical_json(to_jsonb(m)-'manifest_sha256'),'UTF8')),'hex')
  AND (SELECT jsonb_agg(x->>0 ORDER BY ord) FROM jsonb_array_elements(m.scope_tuples) WITH ORDINALITY t(x,ord))
       = (SELECT jsonb_agg('COUNTRY_'||lpad(i::text,2,'0') ORDER BY i) FROM generate_series(1,70)i)
  AND NOT EXISTS(SELECT FROM jsonb_array_elements(m.scope_tuples)x
      WHERE jsonb_typeof(x) IS DISTINCT FROM 'array' OR jsonb_array_length(x)<>6
       OR coalesce(x->>1,'')!~'^sha256:[a-f0-9]{64}$'
       OR coalesce(x->>2,'')!~'^[A-Z][A-Z0-9_-]+$'
       OR coalesce(x->>3,'')!~'^sha256:[a-f0-9]{64}$'
       OR coalesce(x->>4,'')!~'^[A-Z][A-Z0-9_-]+$'
       OR coalesce(x->>5,'')!~'^[a-f0-9]{64}$')
  AND (SELECT count(DISTINCT x->>2)=70 AND count(DISTINCT x->>4)=70 FROM jsonb_array_elements(m.scope_tuples)x)
  AND EXISTS(SELECT FROM world_v2.opening_seed_payload_manifest x
   JOIN world_v2.opening_seed s ON s.world_id=x.world_id AND s.seed_fingerprint=x.seed_fingerprint
   JOIN world_v2.opening_seed_simulation_source a ON a.world_id=x.world_id AND a.seed_fingerprint=x.seed_fingerprint
   WHERE x.world_id=m.world_id AND s.seed_id=m.seed_id AND x.seed_fingerprint=m.seed_fingerprint
    AND x.canonical_sha256=m.canonical_seed_sha256 AND x.native_run_id=m.source_native_run_id
    AND x.authorization_manifest_sha256=m.source_authorization_sha256 AND x.release_manifest_sha256=m.source_release_sha256
    AND a.native_run_id=x.native_run_id AND a.authorization_manifest_sha256=x.authorization_manifest_sha256
    AND a.release_manifest_sha256=x.release_manifest_sha256
    AND encode(sha256(convert_to(a.rows_jsonl,'UTF8')),'hex')='8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee'
    AND x.chunk_count=60 AND x.canonical_bytes=125315740 AND s.payload_storage='CHUNKED' AND s.canonical_payload IS NULL)
$guard$;
CREATE FUNCTION world_v2.guard_beneficial_rent_compact_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
 IF world_v2.assert_beneficial_rent_compact_scope_original(NEW) IS NOT TRUE
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_SCOPE_ORIGINAL_MISMATCH' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT FROM world_v2.runtime_opening_admission a
 JOIN world_v2.runtime_admission_publication_permit p ON 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref
  AND p.world_id=a.world_id AND p.seed_id=a.seed_id AND p.seed_fingerprint=a.seed_fingerprint
  AND p.model_version=a.model_version AND p.replay_binding=a.replay_binding
  AND a.admitted_at_real>=p.valid_from AND a.admitted_at_real<p.valid_until
 WHERE a.world_id=NEW.world_id AND a.seed_id=NEW.seed_id AND a.seed_fingerprint=NEW.seed_fingerprint
  AND a.admission_ref='ADMISSION_AF850F6576EE68BB0621AB0F40F9C515EA5B88F0B4E28E968E7571EAF3667D7F'
  AND a.authorization_kind='DUAL_ADMIN_NATIVE' AND p.authorization_kind=a.authorization_kind
  AND NOT EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation r WHERE r.authorization_id=p.authorization_id))
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_ADMISSION_MISSING_OR_REVOKED' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS(SELECT FROM world_v2.world_head h WHERE h.world_id=NEW.world_id AND h.world_version=0 AND h.event_sequence=0)
  OR EXISTS(SELECT FROM world_v2.world_writer_lease WHERE world_id=NEW.world_id)
  OR EXISTS(SELECT FROM world_v2.command_submission WHERE world_id=NEW.world_id)
  OR EXISTS(SELECT FROM world_v2.authoritative_event WHERE world_id=NEW.world_id)
  OR EXISTS(SELECT FROM world_v2.runtime_read_seat WHERE world_id=NEW.world_id)
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_SOURCE_H0_REQUIRED' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER beneficial_rent_compact_scope_guard BEFORE INSERT ON world_v2.beneficial_rent_compact_scope
 FOR EACH ROW EXECUTE FUNCTION world_v2.guard_beneficial_rent_compact_scope();
ALTER TABLE world_v2.beneficial_rent_compact_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_v2.beneficial_rent_compact_scope FORCE ROW LEVEL SECURITY;
CREATE POLICY beneficial_rent_compact_installer_only ON world_v2.beneficial_rent_compact_scope TO postgres
 USING(current_user='postgres') WITH CHECK(current_user='postgres');
REVOKE ALL ON world_v2.beneficial_rent_compact_scope FROM PUBLIC,anon,authenticated,service_role,world_v2_beneficial_rent_source_owner,world_v2_beneficial_rent_source_publisher,world_v2_beneficial_rent_source_reader;
CREATE TRIGGER beneficial_rent_scope_immutable BEFORE UPDATE OR DELETE ON world_v2.beneficial_rent_compact_scope
 FOR EACH ROW EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();
CREATE TRIGGER beneficial_rent_scope_no_truncate BEFORE TRUNCATE ON world_v2.beneficial_rent_compact_scope
 FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();

CREATE FUNCTION world_v2.read_beneficial_rent_compact_scope(p_world text,p_seed_id text,p_seed_fingerprint text,p_admission_ref text,p_bundle_sha256 text,p_bundle_bytes integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE m world_v2.beneficial_rent_compact_scope;
BEGIN
 SELECT * INTO m FROM world_v2.beneficial_rent_compact_scope x
 WHERE x.world_id=p_world AND x.seed_id=p_seed_id AND x.seed_fingerprint=p_seed_fingerprint;
 IF NOT FOUND OR world_v2.assert_beneficial_rent_compact_scope_original(m) IS NOT TRUE
  OR m.bundle_sha256 IS DISTINCT FROM p_bundle_sha256 OR m.bundle_bytes IS DISTINCT FROM p_bundle_bytes
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_SCOPE_NOT_BOUND' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS(SELECT FROM world_v2.runtime_opening_admission a
 JOIN world_v2.runtime_admission_publication_permit p ON 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref
  AND p.world_id=a.world_id AND p.seed_id=a.seed_id AND p.seed_fingerprint=a.seed_fingerprint
  AND p.model_version=a.model_version AND p.replay_binding=a.replay_binding
  AND a.admitted_at_real>=p.valid_from AND a.admitted_at_real<p.valid_until
 WHERE a.world_id=p_world AND a.seed_id=p_seed_id AND a.seed_fingerprint=p_seed_fingerprint AND a.admission_ref=p_admission_ref
  AND a.admission_ref='ADMISSION_AF850F6576EE68BB0621AB0F40F9C515EA5B88F0B4E28E968E7571EAF3667D7F'
  AND a.authorization_kind='DUAL_ADMIN_NATIVE' AND p.authorization_kind=a.authorization_kind
  AND NOT EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation r WHERE r.authorization_id=p.authorization_id))
 THEN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_ADMISSION_MISSING_OR_REVOKED' USING ERRCODE='55000'; END IF;
 RETURN jsonb_build_object('canonical_seed_sha256',m.canonical_seed_sha256,'parent_seed_fingerprint',m.parent_seed_fingerprint,
   'bundle_sha256',m.bundle_sha256,'scope_tuples',m.scope_tuples);
END $guard$;
REVOKE ALL ON FUNCTION world_v2.beneficial_rent_compact_canonical_json(jsonb),
 world_v2.assert_beneficial_rent_compact_scope_original(world_v2.beneficial_rent_compact_scope),
 world_v2.guard_beneficial_rent_compact_scope(),
 world_v2.read_beneficial_rent_compact_scope(text,text,text,text,text,integer)
 FROM PUBLIC,anon,authenticated,service_role,world_v2_beneficial_rent_source_owner,world_v2_beneficial_rent_source_publisher,world_v2_beneficial_rent_source_reader;
-- No GRANT to the proposed rent owner or any operational principal here.
-- A separately approved exact owner-only EXECUTE enrollment of the scoped
-- reader and pure canonical helper follows.
COMMIT;
