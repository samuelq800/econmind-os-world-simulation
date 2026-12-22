-- Review-only domain coverage gate. Existing protected release (not ordinary
-- browser/worker) pins exact verified full-season operational families and
-- source custody. This file creates no rows, grant, credentials or activation.
begin;
create table private.season1_continuous_domain_family (
 world_id text not null references private.season1_continuous_ticket,
 registration_ref text not null,
 family_id text not null check(family_id in ('DAILY_SETTLEMENT','INDUSTRY_WORK','INDUSTRY_WAGE','SOCIAL_MATCH','BENEFICIAL_RENT','TRADE_DELIVERY')),
 due_adapter_sha256 text not null check(due_adapter_sha256~'^[a-f0-9]{64}$'),
 verifier_sha256 text not null check(verifier_sha256~'^[a-f0-9]{64}$' and verifier_sha256!~'^0+$'),
 primary key(world_id,family_id)
);
create table private.season1_continuous_industry_work_custody (
 world_id text primary key references private.season1_continuous_ticket,
 registration_ref text not null,
 publisher_oid oid not null,publisher_pid integer not null,publisher_backend_start timestamptz not null,
 server_start timestamptz not null,
 source_scope_sha256 text not null check(source_scope_sha256~'^[a-f0-9]{64}$'),
 count_sources integer not null check(count_sources>0 and count_sources<=10000),
 publisher_sql_sha256 text not null check(publisher_sql_sha256~'^[a-f0-9]{64}$')
);
create table private.season1_continuous_industry_work_scope (
 world_id text not null references private.season1_continuous_industry_work_custody,
 country_id text not null,facility_id text not null,source_ref text not null,
 source_sha256 text not null check(source_sha256~'^[a-f0-9]{64}$'),
 primary key(world_id,country_id,facility_id)
);
alter table private.season1_continuous_domain_family enable row level security;
alter table private.season1_continuous_industry_work_custody enable row level security;
alter table private.season1_continuous_industry_work_scope enable row level security;
revoke all on private.season1_continuous_domain_family,private.season1_continuous_industry_work_custody,private.season1_continuous_industry_work_scope from public,anon,authenticated,service_role;
create trigger continuous_domain_family_immutable before update or delete or truncate on private.season1_continuous_domain_family for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger continuous_industry_work_custody_immutable before update or delete or truncate on private.season1_continuous_industry_work_custody for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger continuous_industry_work_scope_immutable before update or delete or truncate on private.season1_continuous_industry_work_scope for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Actual existing Industry family verifier. No synthetic source or
-- test-only recovery adapter qualifies. Uses exact approved source list,
-- current admitted original/checksum, role, actual live source publisher
-- distinct from worker/writer, fixed SQL and scheduler capture trigger.
create function world_v2.assert_continuous_industry_work_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO,YMD' as $fn$
declare t private.season1_continuous_ticket;b private.season1_continuous_industry_work_custody;
 grant_proc regprocedure;owner_proc regprocedure;fence_proc regprocedure;source_count integer;actual_scope text;proof jsonb;pub_role oid;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or t.due_adapter_sha256 is distinct from p_adapter or private.continuous_live_sessions(t) is not true then return false;end if;
 if p_lock then select * into b from private.season1_continuous_industry_work_custody where world_id=p_world for update;
 else select * into b from private.season1_continuous_industry_work_custody where world_id=p_world;end if;
 if not found or b.registration_ref<>p_registration or b.server_start<>t.server_start or b.publisher_pid in(t.worker_pid,t.writer_pid)
  or b.publisher_oid in(t.worker_oid,t.writer_oid) then return false;end if;
 if not exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid where a.pid=b.publisher_pid
  and a.backend_start=b.publisher_backend_start and a.datname=current_database() and a.usesysid=b.publisher_oid
  and a.backend_type='client backend' and r.rolcanlogin
  and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)) then return false;end if;
 pub_role:=to_regrole('world_v2_industry_source_publisher');
 if pub_role is null or to_regrole('world_v2_industry_source_owner') is null or to_regrole('world_v2_industry_source_reader') is null
  or not exists(select 1 from pg_roles r where r.oid=pub_role and not(r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  or pg_has_role(b.publisher_oid,pub_role,'SET') is not true or pg_has_role(t.worker_oid,pub_role,'MEMBER')
  or pg_has_role(b.publisher_oid,'world_v2_industry_source_reader','MEMBER') or pg_has_role(b.publisher_oid,t.worker_oid,'MEMBER')
  or pg_has_role(t.worker_oid,'world_v2_industry_source_reader','MEMBER') is not true
  or pg_has_role(t.worker_oid,'world_v2_industry_source_owner','MEMBER')
  or pg_has_role(t.worker_oid,b.publisher_oid,'MEMBER') or pg_has_role(b.publisher_oid,'world_v2_industry_source_owner','MEMBER')
  or has_schema_privilege(t.worker_oid,'world_v2','CREATE') or has_schema_privilege(b.publisher_oid,'world_v2','CREATE')
  then return false;end if;
 grant_proc:=to_regprocedure('world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text)');
 if grant_proc is null or not exists(select 1 from pg_proc where oid=grant_proc::oid and prosecdef and proowner=to_regrole('world_v2_industry_source_owner'))
  or b.publisher_sql_sha256<>encode(sha256(convert_to(pg_get_functiondef(grant_proc::oid),'UTF8')),'hex')
  or not has_function_privilege(pub_role,grant_proc::oid,'EXECUTE')
  or has_function_privilege(t.worker_oid,grant_proc::oid,'EXECUTE')
  or to_regprocedure('world_v2.read_postwar_industry_work_publication_for_run(text,text,text,text)') is null
  or to_regprocedure('world_v2.read_continuous_industry_due_source(text,text,bigint,text)') is null
  or to_regprocedure('world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)') is null
  or to_regprocedure('private.assert_continuous_schedule_registration_clear(text)') is null
  or not exists(select 1 from pg_trigger where tgrelid='world_v2.command_receipt'::regclass
    and tgname='capture_continuous_industry_schedule' and tgenabled in ('O','A')
    and tgfoid='private.capture_continuous_industry_schedule()'::regprocedure)
  then return false;end if;
 select count(*),encode(sha256(convert_to(string_agg(country_id||':'||facility_id||':'||source_ref||':'||source_sha256,E'\n' order by country_id collate "C",facility_id collate "C"),'UTF8')),'hex')
 into source_count,actual_scope from private.season1_continuous_industry_work_scope where world_id=p_world;
 if source_count<>b.count_sources or actual_scope is distinct from b.source_scope_sha256 then return false;end if;
 owner_proc:=to_regprocedure('world_v2.read_continuous_industry_source_digest(text,text,text,text)');
 if owner_proc is null or not exists(select 1 from pg_proc p where p.oid=owner_proc::oid and p.prosecdef and p.proowner=to_regrole('world_v2_industry_source_owner'))
  or not has_function_privilege('postgres',owner_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,owner_proc::oid,'EXECUTE')
  or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=owner_proc::oid and x.grantee=0)
  or to_regclass('world_v2.postwar_source_revocation_fence') is null then return false;end if;
 fence_proc:=to_regprocedure('world_v2.inspect_continuous_publication_fence(text,text,boolean)');
 if fence_proc is null or not exists(select 1 from pg_proc p where p.oid=fence_proc::oid and p.prosecdef and p.proowner=to_regrole('world_v2_revocation_fence_owner'))
  or not has_function_privilege('postgres',fence_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,fence_proc::oid,'EXECUTE')
  or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=fence_proc::oid and x.grantee=0)
  then return false;end if;
 if world_v2.inspect_continuous_publication_fence(p_world,'INDUSTRY',p_lock) is not true then return false;end if;
 proof:=world_v2.read_continuous_industry_source_digest(p_world,t.seed_id,t.seed_fingerprint,t.admission_ref);
 if proof->>'count' is distinct from b.count_sources::text or proof->>'matched' is distinct from b.count_sources::text
  or proof->>'revoked' is distinct from '0' or proof->>'digest' is distinct from b.source_scope_sha256 then return false;end if;
 return true;
end $fn$;
revoke all on function world_v2.assert_continuous_industry_work_registration(text,text,text,boolean) from public,anon,authenticated,service_role;

-- Full Season 1 baseline requires these operational families. No owner row
-- can downgrade to a single industry family or empty opening queue. Existing
-- pilot Rhea seat does not waive World-wide source/clock obligations.
-- Additional families must be added by reviewed release, not arbitrary text.
-- Missing implementation/role/source/revocation proof of ANY family -> HOLD.
create function world_v2.assert_continuous_due_consumer_ownership(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket; f private.season1_continuous_domain_family; family text; verifier text; proc regprocedure; compact_proc regprocedure; recovery_proc regprocedure; recovery_sig text; ok boolean;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or t.due_adapter_sha256 is distinct from p_adapter or private.continuous_live_sessions(t) is not true then return false;end if;
 -- 140 simulated days can exceed the bounded hot scheduler. No launch without
 -- independently installed archive protection and the exact worker RPC grant.
 compact_proc:=to_regprocedure('world_v2.compact_completed_continuous_schedule(text,text,bigint,text)');
 if compact_proc is null
  or to_regclass('private.season1_runtime_completed_archive') is null
  or to_regclass('private.season1_runtime_compact_fact') is null
  or to_regprocedure('private.continuous_archived_schedule_append_allowed(text,jsonb)') is null
  or not exists(select 1 from pg_proc p where p.oid=compact_proc::oid and p.prosecdef and p.proowner='postgres'::regrole)
  or not has_function_privilege(t.worker_oid,compact_proc::oid,'EXECUTE')
  or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=compact_proc::oid and a.grantee=0)
  or has_table_privilege(t.worker_oid,'private.season1_runtime_completed_archive','INSERT')
  or has_table_privilege(t.worker_oid,'private.season1_runtime_compact_fact','INSERT')
 then return false;end if;
 -- Exact durable consumer boundary must be installed with no direct table write privilege.
 if to_regclass('private.season1_consumer_turn_begin') is null or to_regclass('private.season1_consumer_turn_end') is null
  or has_table_privilege(t.worker_oid,'private.season1_consumer_turn_begin','INSERT,UPDATE,DELETE,TRUNCATE')
  or has_table_privilege(t.worker_oid,'private.season1_consumer_turn_end','INSERT,UPDATE,DELETE,TRUNCATE') then return false;end if;
 recovery_proc:=to_regprocedure('world_v2.confirm_continuous_derived_document(text,text,bigint,bigint)');
 if recovery_proc is null or to_regrole('world_v2_postwar_projection_owner') is null or not exists(select 1 from pg_proc p where p.oid=recovery_proc::oid and p.prosecdef and p.proowner='world_v2_postwar_projection_owner'::regrole)
  or not has_function_privilege('postgres',recovery_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,recovery_proc::oid,'EXECUTE')
  or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=recovery_proc::oid and a.grantee=0)
  then return false;end if;
 foreach recovery_sig in array array['world_v2.read_continuous_preparation_identity(text,text,text)','world_v2.read_continuous_registered_control(text,text)','world_v2.read_continuous_consumer_recovery(text,text)','world_v2.begin_continuous_consumer_turn(text,text)','world_v2.finish_continuous_consumer_turn(text,text,bigint,text,jsonb)'] loop
  recovery_proc:=to_regprocedure(recovery_sig);
  if recovery_proc is null or not exists(select 1 from pg_proc p where p.oid=recovery_proc::oid and p.prosecdef and p.proowner='postgres'::regrole)
   or not has_function_privilege(t.worker_oid,recovery_proc::oid,'EXECUTE')
   or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=recovery_proc::oid and a.grantee=0)
   then return false;end if;
 end loop;
 foreach family in array array['DAILY_SETTLEMENT','INDUSTRY_WORK','INDUSTRY_WAGE','SOCIAL_MATCH','BENEFICIAL_RENT','TRADE_DELIVERY'] loop
  if p_lock then select * into f from private.season1_continuous_domain_family where world_id=p_world and family_id=family for update;
  else select * into f from private.season1_continuous_domain_family where world_id=p_world and family_id=family;end if;
  if not found or f.registration_ref<>p_registration or f.due_adapter_sha256<>p_adapter then return false;end if;
  verifier:=case family
   when 'DAILY_SETTLEMENT' then 'assert_continuous_daily_settlement_registration'
   when 'INDUSTRY_WORK' then 'assert_continuous_industry_work_registration'
   when 'INDUSTRY_WAGE' then 'assert_continuous_industry_wage_registration'
   when 'SOCIAL_MATCH' then 'assert_continuous_social_match_registration'
   when 'BENEFICIAL_RENT' then 'assert_continuous_beneficial_rent_registration'
   when 'TRADE_DELIVERY' then 'assert_continuous_trade_delivery_registration'
  end;
  proc:=to_regprocedure('world_v2.'||verifier||'(text,text,text,boolean)');
  if proc is null or not exists(select 1 from pg_proc where oid=proc::oid and prosecdef and proowner='postgres'::regrole)
   or f.verifier_sha256<>encode(sha256(convert_to(pg_get_functiondef(proc::oid),'UTF8')),'hex') then return false;end if;
  execute format('select world_v2.%I($1,$2,$3,$4)',verifier) into ok using p_world,p_registration,p_adapter,p_lock;
  if ok is not true then return false;end if;
 end loop;
 return true;
end $fn$;
revoke all on function world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean) from public,anon,authenticated,service_role;
commit;
