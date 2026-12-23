-- Review-only control reader for the same genuine worker/session and
-- PREOPEN predecessor held across atomic START. No login, grant or ticket.
begin;
create function world_v2.read_continuous_registered_control(p_world text,p_registration text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' as $fn$
declare a jsonb;t private.season1_continuous_ticket;now_real timestamptz;remaining int;state text;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'READ_CLOCK',false);
 if a is null or a->>'mode' not in ('PREOPEN','RUNNING') or a->>'registrationRef' is distinct from p_registration
 or a->>'worldId' is distinct from p_world or a->>'intake' is distinct from 'CLOSED' or a->>'validUntil' is null
 then raise exception 'CONTINUOUS_REGISTERED_CONTROL_AUTHORITY' using errcode='42501';end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if a->>'holderId' is distinct from t.worker_id or a->>'fencingToken' is distinct from '1'
 or session_user<>t.worker_role or pg_backend_pid()<>t.worker_pid or system_user is distinct from 'scram-sha-256:'||session_user
 then raise exception 'CONTINUOUS_REGISTERED_CONTROL_SESSION' using errcode='42501';end if;
 now_real:=date_trunc('milliseconds',clock_timestamp());
 remaining:=least(5000,floor(extract(epoch from ((a->>'validUntil')::timestamptz-now_real))*1000)::bigint)::int;
 if remaining<1 then raise exception 'CONTINUOUS_REGISTERED_CONTROL_EXPIRED';end if;
 state:=case when private.continuous_consumer_clear(p_world) is true then 'CLEAR' else 'REQUIRED' end;
 return jsonb_build_object('worldId',p_world,'registrationRef',p_registration,'preopenRef',t.preopen_ref,
 'workerId',t.worker_id,'fencingToken','1','executionMode','CONTINUOUS','mode',a->>'mode',
 'revision',a->>'controlRevision','intake','CLOSED','recovery',state,
 'observedAtReal',to_char(now_real,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'checkInMs',remaining,'startReceiptId',a->>'startReceiptId');
end $fn$;
revoke all on function world_v2.read_continuous_registered_control(text,text) from public,anon,authenticated,service_role;
-- The protected ticket release grants only to the exact existing worker role.
commit;
