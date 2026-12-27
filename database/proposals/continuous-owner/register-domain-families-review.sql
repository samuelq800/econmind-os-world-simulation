-- Review only. Install after registered-domain-coverage.sql. No grants.
-- Call inside the protected successor transaction after live custody, before
-- host release. Pins come from independent review, never from auto-discovery.
-- Any failure must abort the outer transaction including the ticket.
begin;
create function private.register_continuous_domain_families(
 p_world text, p_registration text, p_ticket_sha256 text,
 p_stage_sha256 text, p_verifiers jsonb
) returns void language plpgsql security invoker set search_path=pg_catalog,pg_temp as $fn$
declare
 t private.season1_continuous_ticket;
 families constant text[] := array['DAILY_SETTLEMENT','INDUSTRY_WORK','INDUSTRY_WAGE',
                                    'SOCIAL_MATCH','BENEFICIAL_RENT','TRADE_DELIVERY'];
 stage regprocedure := to_regprocedure('world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)');
begin
 select * into t from private.season1_continuous_ticket
 where world_id=p_world and registration_ref=p_registration for update;
 if not found or p_ticket_sha256 is distinct from encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
    or clock_timestamp()<t.valid_from or clock_timestamp()>=t.valid_until
    or exists(select from private.season1_runtime_clock_start where world_id=p_world)
    or exists(select from private.season1_continuous_host_release where world_id=p_world)
 then raise exception 'CONTINUOUS_UNRELEASED_CURRENT_TICKET_REQUIRED'; end if;

 if not exists(select from pg_proc where oid=stage::oid and prokind='f'
    and proowner='postgres'::regrole and prosecdef and prorettype='jsonb'::regtype and not proretset
    and encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')=p_stage_sha256)
    or exists(select from unnest(array['anon','authenticated','service_role']) r
              where has_function_privilege(r,stage::oid,'EXECUTE'))
 then raise exception 'CONTINUOUS_REVIEWED_STAGE_REQUIRED'; end if;

 if jsonb_typeof(p_verifiers) is distinct from 'object'
    or not (p_verifiers ?& families) or (p_verifiers - families)<>'{}'::jsonb
 then raise exception 'CONTINUOUS_EXACT_FAMILY_SET_REQUIRED'; end if;

 insert into private.season1_continuous_domain_family
 (world_id,registration_ref,family_id,due_adapter_sha256,verifier_sha256)
 select p_world,p_registration,f,t.due_adapter_sha256,p_verifiers->>f from unnest(families) f;

 -- The existing owner checks live sessions, pinned definitions and each
 -- family's source, publisher and recovery custody under lock.
 if world_v2.assert_continuous_due_consumer_ownership(p_world,p_registration,t.due_adapter_sha256,true) is not true
    or clock_timestamp()>=t.valid_until
 then raise exception 'CONTINUOUS_LIVE_FAMILY_CUSTODY_REQUIRED'; end if;
end $fn$;
revoke all on function private.register_continuous_domain_families(text,text,text,text,jsonb)
 from public,anon,authenticated,service_role;
commit;
