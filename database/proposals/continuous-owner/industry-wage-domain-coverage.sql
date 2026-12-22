-- Source-only formal Industry wage custody. The actual wage publisher is
-- bound to the same independently attested Industry publisher backend and
-- original source scope; no enrollment/ticket/grant or wage command here.
begin;
create table private.season1_continuous_industry_wage_custody(
 world_id text primary key references private.season1_continuous_industry_work_custody(world_id),
 registration_ref text not null,publisher_sql_sha256 text not null check(publisher_sql_sha256~'^[a-f0-9]{64}$')
);
alter table private.season1_continuous_industry_wage_custody enable row level security;
revoke all on private.season1_continuous_industry_wage_custody from public,anon,authenticated,service_role;
create trigger continuous_industry_wage_custody_immutable before update or delete or truncate on private.season1_continuous_industry_wage_custody for each statement execute function world_v2.reject_authoritative_history_mutation();
create function world_v2.assert_continuous_industry_wage_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket;w private.season1_continuous_industry_work_custody;b private.season1_continuous_industry_wage_custody;
 proc regprocedure;owner_proc regprocedure;
begin
 if world_v2.assert_continuous_industry_work_registration(p_world,p_registration,p_adapter,p_lock) is not true then return false;end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 select * into strict w from private.season1_continuous_industry_work_custody where world_id=p_world;
 if p_lock then select * into b from private.season1_continuous_industry_wage_custody where world_id=p_world for share;
 else select * into b from private.season1_continuous_industry_wage_custody where world_id=p_world;end if;
 if not found or b.registration_ref<>p_registration then return false;end if;
 proc:=to_regprocedure('world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text)');
 owner_proc:=to_regprocedure('world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text)');
 if proc is null or owner_proc is null
 or not exists(select 1 from pg_proc p where p.oid=proc::oid and p.prosecdef and p.proowner='world_v2_industry_source_owner'::regrole)
 or not exists(select 1 from pg_proc p where p.oid=owner_proc::oid and p.prosecdef and p.proowner='world_v2_industry_source_owner'::regrole)
 or b.publisher_sql_sha256<>encode(sha256(convert_to(pg_get_functiondef(proc::oid),'UTF8')),'hex')
 or not has_function_privilege(w.publisher_oid,proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,proc::oid,'EXECUTE')
 or not has_function_privilege('postgres',owner_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,owner_proc::oid,'EXECUTE')
 or to_regprocedure('private.continuous_industry_wage_publication_link(text,jsonb,text)') is null
 or to_regprocedure('private.continuous_industry_wage_due_source(text,jsonb)') is null
 or to_regprocedure('world_v2.read_postwar_industry_wage_publication(text,text,text,text)') is null
 or not exists(select 1 from pg_trigger g where g.tgrelid='world_v2.command_receipt'::regclass
  and g.tgname='capture_continuous_immediate_schedule' and g.tgenabled in ('O','A')
  and g.tgfoid=to_regprocedure('private.capture_continuous_immediate_schedule()'))
 then return false;end if;
 return true;
exception when no_data_found then return false;
end $fn$;
revoke all on function world_v2.assert_continuous_industry_wage_registration(text,text,text,boolean) from public,anon,authenticated,service_role;
commit;
