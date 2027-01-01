-- SOURCE REVIEW ONLY. First C enrollment after approved original source
-- installation, existing B/C foundation and actual all-six owner components.
-- No old ticket replacement, host release, lease mutation, or START.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_TICKET_CLOCK_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $base$ BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR to_regprocedure('world_v2.inspect_continuous_enrollment_source_revision(text,bigint,boolean)') IS NULL
 OR NOT pg_has_role('postgres','world_v2_revocation_fence_owner','SET')
 OR to_regprocedure('private.continuous_rr_revocation_catalog_sha256()') IS NULL
 OR to_regprocedure('private.register_continuous_industry_and_families(text,text,text,oid,integer,timestamptz,jsonb,integer,text,text,text,jsonb,text,jsonb)') IS NULL
 OR EXISTS(SELECT FROM private.season1_continuous_ticket)
 OR EXISTS(SELECT FROM private.season1_runtime_clock_binding)
 OR EXISTS(SELECT FROM private.season1_continuous_domain_family)
 OR EXISTS(SELECT FROM private.season1_continuous_host_release)
 OR EXISTS(SELECT FROM private.season1_continuous_control)
 OR EXISTS(SELECT FROM private.season1_runtime_clock_start)
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_FIRST_ENROLLMENT_BASELINE_REQUIRED'; END IF;
END $base$;

-- A single immutable transaction binding of independently approved pins.
-- The INNER canonical intent bytes and SHA bind the exact same SQL pins.
-- The independently approved OUTER protected manifest binds that inner SHA and
-- the bound SQL SHA; its digest is NOT embedded in its own SQL. The protected
-- installer must verify the actual outer approval and exact SQL bytes, then
-- own the transaction. This SQL checks consistency, not signature/authority.
-- The xid prevents completing custody in a different transaction.
CREATE TABLE private.season1_continuous_successor_enrollment (
 world_id text PRIMARY KEY REFERENCES private.season1_continuous_ticket,
 registration_ref text NOT NULL,pins jsonb NOT NULL,
 created_in xid8 NOT NULL DEFAULT pg_current_xact_id()
);
ALTER TABLE private.season1_continuous_successor_enrollment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.season1_continuous_successor_enrollment FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER continuous_successor_enrollment_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON private.season1_continuous_successor_enrollment FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();

-- An early SET CONSTRAINTS cannot turn a successful check into permission
-- to publish a host/start or mutate the source/custody later in this xid.
CREATE TABLE private.season1_continuous_successor_enrollment_seal (
 world_id text PRIMARY KEY REFERENCES private.season1_continuous_successor_enrollment,
 created_in xid8 NOT NULL DEFAULT pg_current_xact_id()
);
ALTER TABLE private.season1_continuous_successor_enrollment_seal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.season1_continuous_successor_enrollment_seal FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER continuous_successor_enrollment_seal_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON private.season1_continuous_successor_enrollment_seal FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();

CREATE FUNCTION private.block_continuous_successor_enrollment_late_write()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE w text;
BEGIN
 IF TG_OP<>'INSERT' OR TG_NARGS<>1 OR TG_ARGV[0] NOT IN ('publication','custody')
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_LATE_WRITE_TRIGGER_REQUIRED'; END IF;
 w:=NEW.world_id;
 IF TG_ARGV[0]='publication' AND TG_RELID IN ('private.season1_continuous_host_release'::regclass,
   'private.season1_continuous_control'::regclass,'private.season1_runtime_clock_start'::regclass)
 THEN
  IF EXISTS(SELECT FROM private.season1_continuous_successor_enrollment e
   WHERE e.world_id=w AND e.created_in=pg_current_xact_id_if_assigned())
  THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_SAME_TRANSACTION_PUBLICATION_DENIED'; END IF;
 ELSIF TG_ARGV[0]='custody' AND TG_RELID IN ('private.season1_continuous_domain_family'::regclass,
   'private.season1_continuous_industry_work_custody'::regclass,'private.season1_continuous_industry_work_scope'::regclass)
 THEN
  IF EXISTS(SELECT FROM private.season1_continuous_successor_enrollment_seal e
   WHERE e.world_id=w AND e.created_in=pg_current_xact_id_if_assigned())
  THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_SAME_TRANSACTION_SEALED_CUSTODY_DENIED'; END IF;
 ELSE RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_LATE_WRITE_TRIGGER_REQUIRED'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.block_continuous_successor_enrollment_late_write() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER continuous_successor_no_same_xid_host_release BEFORE INSERT ON private.season1_continuous_host_release
 FOR EACH ROW EXECUTE FUNCTION private.block_continuous_successor_enrollment_late_write('publication');
CREATE TRIGGER continuous_successor_no_same_xid_control BEFORE INSERT ON private.season1_continuous_control
 FOR EACH ROW EXECUTE FUNCTION private.block_continuous_successor_enrollment_late_write('publication');
CREATE TRIGGER continuous_successor_no_same_xid_start BEFORE INSERT ON private.season1_runtime_clock_start
 FOR EACH ROW EXECUTE FUNCTION private.block_continuous_successor_enrollment_late_write('publication');
CREATE TRIGGER continuous_successor_no_sealed_family BEFORE INSERT ON private.season1_continuous_domain_family
 FOR EACH ROW EXECUTE FUNCTION private.block_continuous_successor_enrollment_late_write('custody');
CREATE TRIGGER continuous_successor_no_sealed_worker BEFORE INSERT ON private.season1_continuous_industry_work_custody
 FOR EACH ROW EXECUTE FUNCTION private.block_continuous_successor_enrollment_late_write('custody');
CREATE TRIGGER continuous_successor_no_sealed_scope BEFORE INSERT ON private.season1_continuous_industry_work_scope
 FOR EACH ROW EXECUTE FUNCTION private.block_continuous_successor_enrollment_late_write('custody');

-- The original source-fence role has no raw private ACL. A restricted
-- postgres-owned trigger is attached under its already-reviewed temporary SET
-- authority as part of first installation. Its temporary EXECUTE is removed
-- immediately; the existing publication/revocation owner and RR ACL stay intact.
CREATE FUNCTION world_v2.block_continuous_successor_enrollment_source_change()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE w text;
BEGIN
 IF TG_RELID<>'world_v2.postwar_source_revocation_fence'::regclass OR TG_NARGS<>0
 OR TG_OP NOT IN ('INSERT','UPDATE','DELETE','TRUNCATE') THEN
  RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_SOURCE_TRIGGER_REQUIRED'; END IF;
 IF TG_OP='TRUNCATE' THEN
  IF EXISTS(SELECT FROM private.season1_continuous_successor_enrollment e
     WHERE e.created_in=pg_current_xact_id_if_assigned()) THEN
   RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_SAME_TRANSACTION_SOURCE_CHANGE_DENIED'; END IF;
  RETURN NULL;
 END IF;
 w:=CASE WHEN TG_OP='DELETE' THEN OLD.world_id ELSE NEW.world_id END;
 IF EXISTS(SELECT FROM private.season1_continuous_successor_enrollment e
  WHERE (e.world_id=w OR (TG_OP='UPDATE' AND e.world_id=OLD.world_id))
   AND e.created_in=pg_current_xact_id_if_assigned()) THEN
  RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_SAME_TRANSACTION_SOURCE_CHANGE_DENIED'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.block_continuous_successor_enrollment_source_change() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.block_continuous_successor_enrollment_source_change() TO world_v2_revocation_fence_owner;
SET LOCAL ROLE world_v2_revocation_fence_owner;
CREATE TRIGGER continuous_successor_no_same_xid_source_change
 BEFORE INSERT OR UPDATE OR DELETE ON world_v2.postwar_source_revocation_fence
 FOR EACH ROW EXECUTE FUNCTION world_v2.block_continuous_successor_enrollment_source_change();
CREATE TRIGGER continuous_successor_no_same_xid_source_truncate
 BEFORE TRUNCATE ON world_v2.postwar_source_revocation_fence
 FOR EACH STATEMENT EXECUTE FUNCTION world_v2.block_continuous_successor_enrollment_source_change();
RESET ROLE;
REVOKE ALL ON FUNCTION world_v2.block_continuous_successor_enrollment_source_change() FROM world_v2_revocation_fence_owner;

CREATE FUNCTION private.continuous_successor_exact_proc(p_signature text,p_owner text,p_result regtype,p_sha text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fn$
 SELECT coalesce(p_sha~'^[a-f0-9]{64}$' AND p_sha!~'^0+$',false)
 AND EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(p_signature) AND p.proowner=to_regrole(p_owner)
 AND p.prokind='f' AND p.prosecdef AND p.prorettype=p_result AND NOT p.proretset
 AND encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')=p_sha
 AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE a.grantee<>p.proowner AND (a.grantee<>'postgres'::regrole::oid OR a.is_grantable OR a.privilege_type<>'EXECUTE'))
 AND has_function_privilege('postgres',p.oid,'EXECUTE'))
$fn$;
REVOKE ALL ON FUNCTION private.continuous_successor_exact_proc(text,text,regtype,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.assert_continuous_successor_trigger_set()
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 -- Active, unconditional, exact trigger predicates are checked both at
 -- preparation and deferred validation. No release owner may disable them.
 IF EXISTS(SELECT FROM (VALUES
  ('private.season1_continuous_host_release','continuous_successor_no_same_xid_host_release','private.block_continuous_successor_enrollment_late_write()',7,1,'7075626c69636174696f6e00',false),
  ('private.season1_continuous_control','continuous_successor_no_same_xid_control','private.block_continuous_successor_enrollment_late_write()',7,1,'7075626c69636174696f6e00',false),
  ('private.season1_runtime_clock_start','continuous_successor_no_same_xid_start','private.block_continuous_successor_enrollment_late_write()',7,1,'7075626c69636174696f6e00',false),
  ('private.season1_continuous_domain_family','continuous_successor_no_sealed_family','private.block_continuous_successor_enrollment_late_write()',7,1,'637573746f647900',false),
  ('private.season1_continuous_industry_work_custody','continuous_successor_no_sealed_worker','private.block_continuous_successor_enrollment_late_write()',7,1,'637573746f647900',false),
  ('private.season1_continuous_industry_work_scope','continuous_successor_no_sealed_scope','private.block_continuous_successor_enrollment_late_write()',7,1,'637573746f647900',false),
  ('world_v2.postwar_source_revocation_fence','continuous_successor_no_same_xid_source_change','world_v2.block_continuous_successor_enrollment_source_change()',31,0,'',false),
  ('world_v2.postwar_source_revocation_fence','continuous_successor_no_same_xid_source_truncate','world_v2.block_continuous_successor_enrollment_source_change()',34,0,'',false),
  ('private.season1_continuous_ticket','continuous_successor_enrollment_complete','private.assert_continuous_successor_enrollment_complete()',5,0,'',true)
 ) v(rel,name,proc,kind,nargs,args,deferred) WHERE NOT EXISTS(SELECT FROM pg_trigger g
  WHERE g.tgrelid=to_regclass(v.rel) AND g.tgname=v.name AND g.tgfoid=to_regprocedure(v.proc)
   AND g.tgtype=v.kind AND g.tgnargs=v.nargs AND encode(g.tgargs,'hex')=v.args
   AND NOT g.tgisinternal AND g.tgenabled='O' AND g.tgqual IS NULL
   AND g.tgdeferrable=v.deferred AND g.tginitdeferred=v.deferred AND (g.tgconstraint<>0)=v.deferred))
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_ATOMIC_TRIGGER_SET_REQUIRED'; END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.assert_continuous_successor_trigger_set() FROM PUBLIC,anon,authenticated,service_role;

-- Reject the legacy/ambiguous outer digest field. The approved OS renderer
-- supplies the exact canonical INNER bytes (no credentials) and their SHA.
-- JSONB equality binds its pins to every SQL input pin excluding this pair.
CREATE FUNCTION private.assert_continuous_successor_native_intent_binding(p jsonb,p_world text,p_registration text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE raw text;intent jsonb;
 intent_keys constant text[]:=ARRAY['osCommit','worldCommit','protection','expiresAt','worldId','registrationRef','b','pins','familyEvidence','wagePins','scopeApprovalSha256','sourceInventorySha256','protectedJobReviewSha256','executionBudgetMs','sourceReviews'];
BEGIN
 IF p_world IS DISTINCT FROM 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
 OR coalesce(p_registration,'')!~'^[A-Z][A-Z0-9_-]{0,255}$'
 OR jsonb_typeof(p) IS DISTINCT FROM 'object' OR p ? 'nativeManifest'
 OR jsonb_typeof(p->'nativeIntentSha256') IS DISTINCT FROM 'string'
 OR coalesce(p->>'nativeIntentSha256','')!~'^[a-f0-9]{64}$' OR p->>'nativeIntentSha256'~'^0+$'
 OR jsonb_typeof(p->'nativeIntentCanonical') IS DISTINCT FROM 'string'
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_INNER_INTENT_REQUIRED'; END IF;
 raw:=p->>'nativeIntentCanonical';
 IF octet_length(raw) NOT BETWEEN 1 AND 64000
 OR encode(sha256(convert_to(raw,'UTF8')),'hex') IS DISTINCT FROM p->>'nativeIntentSha256'
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_INNER_INTENT_DIGEST_REQUIRED'; END IF;
 BEGIN intent:=raw::jsonb;
 EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_INNER_INTENT_JSON_REQUIRED';
 END;
 IF jsonb_typeof(intent) IS DISTINCT FROM 'object' OR NOT(intent ?& intent_keys)
 OR (intent-intent_keys)<>'{}'::jsonb
 OR intent->>'worldId' IS DISTINCT FROM p_world OR intent->>'registrationRef' IS DISTINCT FROM p_registration
 OR jsonb_typeof(intent->'pins') IS DISTINCT FROM 'object'
 OR intent->'pins' IS DISTINCT FROM (p-ARRAY['nativeIntentSha256','nativeIntentCanonical'])
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_INNER_INTENT_PIN_BINDING_REQUIRED'; END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.assert_continuous_successor_native_intent_binding(jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.assert_continuous_successor_enrollment_pins(t private.season1_continuous_ticket,b private.season1_runtime_clock_binding,p jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO, YMD' AS $fn$
DECLARE pred jsonb;family text;source_revision bigint;
 families constant text[]:=ARRAY['DAILY_SETTLEMENT','INDUSTRY_WORK','INDUSTRY_WAGE','SOCIAL_MATCH','BENEFICIAL_RENT','TRADE_DELIVERY'];
 hash_keys constant text[]:=ARRAY['nativeIntentSha256','target','ticket','clock','catalog','catalogHelper','sourceFenceHelper','predecessor','liveSessions','stage','familyGate','industryScope','industryWrapper','lateWriteGuard','sourceChangeGuard'];
 all_keys constant text[]:=hash_keys||ARRAY['nativeIntentCanonical','sourceRevision','familyVerifiers','industryCount'];
BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR current_setting('transaction_isolation')<>'read committed' OR current_setting('transaction_read_only')<>'off'
 OR t.world_id IS DISTINCT FROM 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
 OR jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p ?& all_keys) OR (p-all_keys)<>'{}'::jsonb
 OR EXISTS(SELECT FROM unnest(hash_keys) k WHERE jsonb_typeof(p->k) IS DISTINCT FROM 'string' OR coalesce(p->>k,'')!~'^[a-f0-9]{64}$' OR p->>k~'^0+$')
 OR jsonb_typeof(p->'sourceRevision') IS DISTINCT FROM 'string' OR coalesce(p->>'sourceRevision','')!~'^(0|[1-9][0-9]{0,18})$'
 OR jsonb_typeof(p->'industryCount') IS DISTINCT FROM 'string' OR coalesce(p->>'industryCount','')!~'^[1-9][0-9]{0,4}$' OR (p->>'industryCount')::int>10000
 OR jsonb_typeof(p->'familyVerifiers') IS DISTINCT FROM 'object' OR NOT((p->'familyVerifiers') ?& families) OR ((p->'familyVerifiers')-families)<>'{}'::jsonb
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_PROTECTED_INPUT_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM private.assert_continuous_successor_native_intent_binding(p,t.world_id,t.registration_ref);
 IF NOT EXISTS(SELECT FROM pg_control_system() WHERE NOT pg_is_in_recovery() AND inet_server_addr() IS NOT NULL
  AND encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),
   (SELECT oid::text FROM pg_database WHERE datname=current_database()))::text,'UTF8')),'hex')=p->>'target')
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_PRIMARY_TARGET_REQUIRED'; END IF;
 IF p->>'ticket' IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
 OR p->>'clock' IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(b)::text,'UTF8')),'hex')
 OR (b.world_id,b.registration_ref,b.registration_sha256,b.admission_ref,b.seed_fingerprint,b.worker_id,b.fence,b.candidate_sha256,b.opening_batch_id,b.capacity_sha256)
 IS DISTINCT FROM (t.world_id,t.registration_ref,p->>'ticket',t.admission_ref,t.seed_fingerprint,t.worker_id,t.preopen_epoch,t.host_candidate_sha256,t.opening_batch_id,t.preopen_capacity_sha256)
 OR t.valid_from>clock_timestamp() OR t.valid_until<=clock_timestamp() OR t.worker_oid=t.writer_oid OR t.worker_pid=t.writer_pid
 OR coalesce(b.independent_readback_sha256,'')!~'^[a-f0-9]{64}$' OR b.independent_readback_sha256~'^0+$'
 OR b.preopen_scheduler::jsonb->>'seasonStatus' IS DISTINCT FROM 'PREOPEN'
 OR b.preopen_scheduler::jsonb->'clock'->>'simTime' IS DISTINCT FROM '0'
 OR b.preopen_scheduler::jsonb->'clock'->>'clockVersion' IS DISTINCT FROM 'SIMULATION_CLOCK_V1'
 OR jsonb_typeof(b.preopen_scheduler::jsonb->'scheduledEvents') IS DISTINCT FROM 'array'
 OR b.preopen_scheduler::jsonb->'pauseIntervals' IS DISTINCT FROM '[]'::jsonb
 OR EXISTS(SELECT FROM jsonb_array_elements(b.preopen_scheduler::jsonb->'scheduledEvents') x WHERE x->>'status' IS DISTINCT FROM 'PENDING')
 OR b.running_scheduler::jsonb IS DISTINCT FROM b.preopen_scheduler::jsonb||'{"seasonStatus":"RUNNING"}'::jsonb
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_TICKET_CLOCK_BINDING_REQUIRED'; END IF;
 IF NOT private.continuous_successor_exact_proc('world_v2.inspect_continuous_preopen_epoch_predecessor(text,text,bigint,boolean)','world_v2_preopen_epoch_owner','jsonb'::regtype,p->>'predecessor')
 OR NOT private.continuous_successor_exact_proc('private.continuous_live_sessions(private.season1_continuous_ticket)','postgres','boolean'::regtype,p->>'liveSessions')
 OR NOT private.continuous_successor_exact_proc('private.continuous_rr_revocation_catalog_sha256()','postgres','text'::regtype,p->>'catalogHelper')
 OR NOT private.continuous_successor_exact_proc('world_v2.inspect_continuous_enrollment_source_revision(text,bigint,boolean)','world_v2_revocation_fence_owner','bigint'::regtype,p->>'sourceFenceHelper')
 OR NOT private.continuous_successor_exact_proc('world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean)','postgres','boolean'::regtype,p->>'familyGate')
 OR NOT private.continuous_successor_exact_proc('world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)','postgres','jsonb'::regtype,p->>'stage')
 OR NOT private.continuous_successor_exact_proc('private.block_continuous_successor_enrollment_late_write()','postgres','trigger'::regtype,p->>'lateWriteGuard')
 OR NOT private.continuous_successor_exact_proc('world_v2.block_continuous_successor_enrollment_source_change()','postgres','trigger'::regtype,p->>'sourceChangeGuard')
 OR NOT EXISTS(SELECT FROM pg_proc p0 WHERE p0.oid=to_regprocedure('private.register_continuous_industry_and_families(text,text,text,oid,integer,timestamptz,jsonb,integer,text,text,text,jsonb,text,jsonb)')
  AND p0.proowner='postgres'::regrole AND p0.prokind='f' AND NOT p0.prosecdef
  AND p0.prorettype='void'::regtype AND NOT p0.proretset
  AND encode(sha256(convert_to(pg_get_functiondef(p0.oid),'UTF8')),'hex')=p->>'industryWrapper'
  AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p0.proacl,acldefault('f',p0.proowner))) a WHERE a.grantee<>p0.proowner))
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_REVIEWED_FUNCTION_REQUIRED'; END IF;
 PERFORM private.assert_continuous_successor_trigger_set();
 FOREACH family IN ARRAY families LOOP
  IF NOT private.continuous_successor_exact_proc('world_v2.assert_continuous_'||lower(family COLLATE "C")||'_registration(text,text,text,boolean)','postgres','boolean'::regtype,p->'familyVerifiers'->>family)
  THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_REAL_SIX_FAMILIES_REQUIRED'; END IF;
 END LOOP;
 PERFORM pg_stat_clear_snapshot();
 pred:=world_v2.inspect_continuous_preopen_epoch_predecessor(t.world_id,t.preopen_ref,t.preopen_epoch,true);
 IF pred->>'authorityEpoch' IS DISTINCT FROM t.preopen_epoch::text OR pred->>'bindingSha256' IS DISTINCT FROM t.preopen_binding_sha256
 OR pred->'ticket'->>'batch_id' IS DISTINCT FROM t.opening_batch_id OR pred->'ticket'->>'admission_ref' IS DISTINCT FROM t.admission_ref
 OR pred->'ticket'->>'capacity_binding_sha256' IS DISTINCT FROM t.preopen_capacity_sha256 OR pred->'ticket'->>'holder_id' IS DISTINCT FROM t.worker_id
 OR pred->'ticket'->>'target_sha256' IS DISTINCT FROM p->>'target'
 OR (pred->'ticket'->>'login_oid')::oid IS DISTINCT FROM t.writer_oid OR (pred->'ticket'->>'session_pid')::int IS DISTINCT FROM t.writer_pid
 OR (pred->'ticket'->>'backend_start')::timestamptz IS DISTINCT FROM t.writer_backend_start
 OR (pred->'ticket'->>'server_start')::timestamptz IS DISTINCT FROM t.server_start
 OR (pred->'ticket'->>'authority_until')::timestamptz IS NULL OR (pred->'ticket'->>'authority_until')::timestamptz<t.valid_until
 OR private.continuous_live_sessions(t) IS NOT TRUE
 OR NOT EXISTS(SELECT FROM world_v2.runtime_opening_admission a WHERE a.world_id=t.world_id AND a.seed_id=t.seed_id
 AND a.seed_fingerprint=t.seed_fingerprint AND a.model_version=t.model_version AND a.admission_ref=t.admission_ref)
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_LIVE_PREDECESSOR_REQUIRED'; END IF;
 -- #414 catalog-only proof; its RR live gate is not appropriate before release.
 IF EXISTS(SELECT FROM unnest(ARRAY['runtime_admission_publication_revocation','finance_budget_policy_revocation','finance_budget_capacity_revocation',
  'postwar_industry_original_revocation','postwar_industry_first_day_source_revocation','social_operating_source_revocation','social_operating_match_publisher_revocation',
  'postwar_beneficial_rent_revocation','postwar_beneficial_rent_publication_revocation','postwar_narrow_trade_rights_revocation']) n WHERE to_regclass('world_v2.'||n) IS NULL)
 OR private.continuous_rr_revocation_catalog_sha256() IS DISTINCT FROM p->>'catalog'
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_SOURCE_FENCE_REQUIRED'; END IF;
 source_revision:=world_v2.inspect_continuous_enrollment_source_revision(t.world_id,(p->>'sourceRevision')::bigint,true);
 IF source_revision IS DISTINCT FROM (p->>'sourceRevision')::bigint OR private.continuous_rr_revocation_catalog_sha256() IS DISTINCT FROM p->>'catalog'
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_SOURCE_DRIFT'; END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.assert_continuous_successor_enrollment_pins(private.season1_continuous_ticket,private.season1_runtime_clock_binding,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.prepare_continuous_successor_ticket_clock(p_ticket jsonb,p_clock jsonb,p_pins jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO, YMD' AS $fn$
DECLARE t private.season1_continuous_ticket;b private.season1_runtime_clock_binding;
BEGIN
 t:=jsonb_populate_record(NULL::private.season1_continuous_ticket,p_ticket);
 b:=jsonb_populate_record(NULL::private.season1_runtime_clock_binding,p_clock);
 IF to_jsonb(t) IS DISTINCT FROM p_ticket OR to_jsonb(b) IS DISTINCT FROM p_clock THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_TYPED_ROWS_REQUIRED'; END IF;
 PERFORM private.assert_continuous_successor_enrollment_pins(t,b,p_pins);
 IF EXISTS(SELECT FROM private.season1_continuous_ticket) OR EXISTS(SELECT FROM private.season1_runtime_clock_binding)
 OR EXISTS(SELECT FROM private.season1_continuous_domain_family) OR EXISTS(SELECT FROM private.season1_continuous_host_release)
 OR EXISTS(SELECT FROM private.season1_continuous_control) OR EXISTS(SELECT FROM private.season1_runtime_clock_start)
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_UNRELEASED_FIRST_TICKET_REQUIRED'; END IF;
 INSERT INTO private.season1_continuous_ticket SELECT (t).*;
 INSERT INTO private.season1_runtime_clock_binding SELECT (b).*;
 INSERT INTO private.season1_continuous_successor_enrollment(world_id,registration_ref,pins) VALUES(t.world_id,t.registration_ref,p_pins);
END $fn$;
REVOKE ALL ON FUNCTION private.prepare_continuous_successor_ticket_clock(jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.assert_continuous_successor_enrollment_complete()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO, YMD' AS $fn$
DECLARE t private.season1_continuous_ticket;b private.season1_runtime_clock_binding;e private.season1_continuous_successor_enrollment;
BEGIN
 IF TG_OP<>'INSERT' OR TG_RELID<>'private.season1_continuous_ticket'::regclass THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_EXACT_TRIGGER_REQUIRED'; END IF;
 SELECT * INTO STRICT t FROM private.season1_continuous_ticket WHERE world_id=NEW.world_id;
 SELECT * INTO STRICT b FROM private.season1_runtime_clock_binding WHERE world_id=t.world_id;
 SELECT * INTO STRICT e FROM private.season1_continuous_successor_enrollment WHERE world_id=t.world_id;
 IF e.created_in IS DISTINCT FROM pg_current_xact_id() OR e.registration_ref IS DISTINCT FROM t.registration_ref
 OR to_jsonb(t) IS DISTINCT FROM to_jsonb(NEW) OR EXISTS(SELECT FROM private.season1_continuous_host_release WHERE world_id=t.world_id)
 OR EXISTS(SELECT FROM private.season1_continuous_control WHERE world_id=t.world_id) OR EXISTS(SELECT FROM private.season1_runtime_clock_start WHERE world_id=t.world_id)
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_ATOMIC_ENROLLMENT_REQUIRED'; END IF;
 PERFORM private.assert_continuous_successor_enrollment_pins(t,b,e.pins);
 IF (SELECT count(*) FROM private.season1_continuous_domain_family f WHERE f.world_id=t.world_id AND f.registration_ref=t.registration_ref
 AND f.due_adapter_sha256=t.due_adapter_sha256 AND f.verifier_sha256=e.pins->'familyVerifiers'->>f.family_id)<>6
 OR NOT EXISTS(SELECT FROM private.season1_continuous_industry_work_custody c WHERE c.world_id=t.world_id AND c.registration_ref=t.registration_ref
 AND c.source_scope_sha256=e.pins->>'industryScope' AND c.count_sources=(e.pins->>'industryCount')::int)
 OR world_v2.assert_continuous_due_consumer_ownership(t.world_id,t.registration_ref,t.due_adapter_sha256,true) IS NOT TRUE
 OR clock_timestamp()>=t.valid_until
 THEN RAISE EXCEPTION 'CONTINUOUS_SUCCESSOR_ALL_SIX_ATOMIC_CUSTODY_REQUIRED'; END IF;
 INSERT INTO private.season1_continuous_successor_enrollment_seal(world_id) VALUES(t.world_id);
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.assert_continuous_successor_enrollment_complete() FROM PUBLIC,anon,authenticated,service_role;
CREATE CONSTRAINT TRIGGER continuous_successor_enrollment_complete AFTER INSERT ON private.season1_continuous_ticket
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.assert_continuous_successor_enrollment_complete();
COMMIT;
