-- Protected successor transaction fragment, never an automatic migration.
-- Load and call in the SAME protected transaction as live ticket and custody,
-- before six-family registration and release. No commit, role change or grant.
-- Inputs must be independent review pins. Roll back the entire transaction
-- on any error. This fragment does not define or approve a post-day-zero rule.
-- The current capture rejects later plans. The full-season owner must remain
-- absent or refuse until that behavior is covered by approved rules.
CREATE FUNCTION pg_temp.attach_social_day_zero_capture(
 p_world text,p_registration text,p_ticket_sha256 text,p_capture_sha256 text,p_verifier_sha256 text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $attach$
DECLARE
 capture_oid regprocedure:=to_regprocedure('private.capture_continuous_social_match_day_zero()');
 verifier_oid regprocedure:=to_regprocedure('world_v2.assert_continuous_social_match_registration(text,text,text,boolean)');
 ticket record;
BEGIN
 IF verifier_oid IS NULL THEN RAISE EXCEPTION 'FULL_SEASON_SOCIAL_OWNER_REQUIRED'; END IF;
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
    OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolbypassrls)
 THEN RAISE EXCEPTION 'PROTECTED_INSTALLER_REQUIRED' USING ERRCODE='42501'; END IF;

 IF EXISTS(
  SELECT FROM (VALUES(capture_oid,'trigger'::regtype,p_capture_sha256),
                     (verifier_oid,'boolean'::regtype,p_verifier_sha256)) v(proc_id,ret_type,pin)
  LEFT JOIN pg_proc p ON p.oid=v.proc_id::oid
  WHERE p.oid IS NULL OR p.prokind<>'f' OR p.proretset OR NOT p.prosecdef
     OR p.proowner<>'postgres'::regrole OR p.prorettype<>v.ret_type
     OR v.pin IS DISTINCT FROM encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')
     OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r
               WHERE has_function_privilege(r,p.oid,'EXECUTE'))
 ) THEN RAISE EXCEPTION 'SOCIAL_ATTACHMENT_REVIEWED_DEFINITIONS_REQUIRED'; END IF;

 SELECT * INTO STRICT ticket FROM private.season1_continuous_ticket
 WHERE world_id=p_world AND registration_ref=p_registration FOR UPDATE;
 IF p_ticket_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(ticket)::text,'UTF8')),'hex')
    OR clock_timestamp()<ticket.valid_from OR clock_timestamp()>=ticket.valid_until
    OR private.continuous_live_sessions(ticket::private.season1_continuous_ticket) IS NOT TRUE
    OR EXISTS(SELECT FROM private.season1_runtime_clock_start WHERE world_id=p_world)
    OR EXISTS(SELECT FROM private.season1_continuous_host_release WHERE world_id=p_world)
    OR EXISTS(SELECT FROM private.season1_continuous_control WHERE world_id=p_world)
 THEN RAISE EXCEPTION 'SOCIAL_ATTACHMENT_UNRELEASED_LIVE_TICKET_REQUIRED'; END IF;

 LOCK TABLE world_v2.command_receipt IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT FROM pg_trigger WHERE tgrelid='world_v2.command_receipt'::regclass
           AND (tgname='capture_continuous_social_match_day_zero' OR tgfoid=capture_oid::oid))
 THEN RAISE EXCEPTION 'SOCIAL_CAPTURE_ALREADY_PRESENT'; END IF;

 CREATE TRIGGER capture_continuous_social_match_day_zero
 AFTER INSERT ON world_v2.command_receipt FOR EACH ROW
 EXECUTE FUNCTION private.capture_continuous_social_match_day_zero();

 IF world_v2.assert_continuous_social_match_registration(p_world,p_registration,ticket.due_adapter_sha256,true) IS NOT TRUE
    OR clock_timestamp()>=ticket.valid_until OR private.continuous_live_sessions(ticket::private.season1_continuous_ticket) IS NOT TRUE
 THEN RAISE EXCEPTION 'FULL_SEASON_SOCIAL_CUSTODY_REQUIRED'; END IF;
END $attach$;
