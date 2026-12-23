-- Review-only, after registered-domain-coverage and additional links/readers.
-- No rows/role grants/installation. Protected release must attest exact live
-- source/publisher session and actual immutable SQL for every required family.
begin;
create table private.season1_continuous_additional_custody (
 world_id text not null references private.season1_continuous_ticket,
 registration_ref text not null,
 family_id text not null check(family_id in ('SOCIAL_MATCH','INDUSTRY_WAGE')),
 publisher_oid oid not null,publisher_pid integer not null,publisher_backend_start timestamptz not null,
 server_start timestamptz not null,
 publisher_sql_sha256 text not null check(publisher_sql_sha256~'^[a-f0-9]{64}$'),
 primary key(world_id,family_id)
);
alter table private.season1_continuous_additional_custody enable row level security;
revoke all on private.season1_continuous_additional_custody from public,anon,authenticated,service_role;
create trigger continuous_additional_custody_immutable before update or delete or truncate on private.season1_continuous_additional_custody
 for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Actual publisher login may be a limited separate login SET ROLE to fixed
-- NOLOGIN publisher. Never assume the role name alone proves authorization.
create function private.assert_continuous_additional_publisher(
 p_world text,p_registration text,p_adapter text,p_family text,p_role text,p_owner text,p_reader text,p_proc regprocedure,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket;b private.season1_continuous_additional_custody;
 ro oid;oo oid;rr oid;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or t.due_adapter_sha256 is distinct from p_adapter or private.continuous_live_sessions(t) is not true then return false;end if;
 if p_lock then select * into b from private.season1_continuous_additional_custody where world_id=p_world and family_id=p_family for update;
 else select * into b from private.season1_continuous_additional_custody where world_id=p_world and family_id=p_family;end if;
 if not found or b.registration_ref<>p_registration or b.server_start<>t.server_start
  or b.publisher_pid in(t.worker_pid,t.writer_pid) or b.publisher_oid in(t.worker_oid,t.writer_oid) then return false;end if;
 ro:=to_regrole(p_role);oo:=to_regrole(p_owner);rr:=to_regrole(p_reader);
 if ro is null or oo is null or rr is null or p_proc is null
  or not exists(select 1 from pg_roles r where r.oid=oo and not(r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  or not exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid where a.pid=b.publisher_pid
   and a.backend_start=b.publisher_backend_start and a.datname=current_database() and a.usesysid=b.publisher_oid
   and a.backend_type='client backend' and r.rolcanlogin and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  then return false;end if;
 if (b.publisher_oid<>ro and pg_has_role(b.publisher_oid,ro,'SET') is not true)
  or pg_has_role(b.publisher_oid,oo,'MEMBER') or pg_has_role(t.worker_oid,oo,'MEMBER')
  or pg_has_role(t.worker_oid,ro,'MEMBER') or pg_has_role(t.worker_oid,b.publisher_oid,'MEMBER')
  or pg_has_role(t.worker_oid,rr,'MEMBER') is not true
  or has_schema_privilege(t.worker_oid,'world_v2','CREATE') or has_schema_privilege(b.publisher_oid,'world_v2','CREATE')
  or not exists(select 1 from pg_proc where oid=p_proc::oid and prosecdef and proowner=oo)
  or b.publisher_sql_sha256<>encode(sha256(convert_to(pg_get_functiondef(p_proc::oid),'UTF8')),'hex')
  or not has_function_privilege(ro,p_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,p_proc::oid,'EXECUTE')
  then return false;end if;
 return true;
end $fn$;
revoke all on function private.assert_continuous_additional_publisher(text,text,text,text,text,text,text,regprocedure,boolean) from public,anon,authenticated,service_role;

-- Day-zero Social is explicitly the original bounded rule. No implication
-- that the day-one minimum wage or future day settlement has been authorized.
create function world_v2.assert_continuous_social_match_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket; owner_proc regprocedure;fence_proc regprocedure;
begin
 if not private.assert_continuous_additional_publisher(p_world,p_registration,p_adapter,'SOCIAL_MATCH','world_v2_social_source_publisher','world_v2_social_source_owner','world_v2_social_source_reader',
  to_regprocedure('world_v2.publish_social_operating_paged_match_due(text,text,text,text)'),p_lock) then return false;end if;
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or to_regprocedure('private.continuous_social_match_due_source(text,jsonb)') is null
  or to_regprocedure('private.continuous_social_match_publication_link(text,jsonb,text)') is null
  or to_regprocedure('world_v2.read_continuous_additional_due_source(text,text,bigint,text)') is null then return false;end if;
 owner_proc:=to_regprocedure('world_v2.inspect_continuous_social_day_zero_coverage(text,text,text)');
 fence_proc:=to_regprocedure('world_v2.inspect_continuous_publication_fence(text,text,boolean)');
 if owner_proc is null or fence_proc is null
  or not exists(select 1 from pg_proc p where p.oid=owner_proc::oid and p.prosecdef and p.proowner=to_regrole('world_v2_social_source_owner'))
  or not exists(select 1 from pg_proc p where p.oid=fence_proc::oid and p.prosecdef and p.proowner=to_regrole('world_v2_revocation_fence_owner'))
  or not has_function_privilege('postgres',owner_proc::oid,'EXECUTE') or not has_function_privilege('postgres',fence_proc::oid,'EXECUTE')
  or has_function_privilege(t.worker_oid,owner_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,fence_proc::oid,'EXECUTE')
  or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid in(owner_proc::oid,fence_proc::oid) and x.grantee=0)
  then return false;end if;
 if world_v2.inspect_continuous_publication_fence(p_world,'SOCIAL',p_lock) is not true then return false;end if;
 return world_v2.inspect_continuous_social_day_zero_coverage(p_world,t.seed_fingerprint,t.admission_ref) is true;
exception when undefined_table or undefined_function or insufficient_privilege then return false;
end $fn$;
revoke all on function world_v2.assert_continuous_social_match_registration(text,text,text,boolean) from public,anon,authenticated,service_role;

-- Wage uses the very same complete actual work source universe, plus its
-- separately attested exact existing wage publisher and source/link functions.
create function world_v2.assert_continuous_industry_wage_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare owner_proc regprocedure;
begin
 owner_proc:=to_regprocedure('world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text,text)');
 if not private.assert_continuous_additional_publisher(p_world,p_registration,p_adapter,'INDUSTRY_WAGE','world_v2_industry_source_publisher','world_v2_industry_source_owner','world_v2_industry_source_reader',
  to_regprocedure('world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text)'),p_lock)
  or world_v2.assert_continuous_industry_work_registration(p_world,p_registration,p_adapter,p_lock) is not true
  or to_regprocedure('private.continuous_industry_wage_due_source(text,jsonb)') is null
  or to_regprocedure('private.continuous_industry_wage_publication_link(text,jsonb,text)') is null
  or to_regprocedure('world_v2.read_continuous_additional_due_source(text,text,bigint,text)') is null
  or to_regprocedure('world_v2.read_postwar_industry_wage_publication(text,text,text,text)') is null
  or owner_proc is null
  or not exists(select 1 from pg_proc p where p.oid=owner_proc::oid and p.prosecdef and p.proowner=to_regrole('world_v2_industry_source_owner'))
  or not has_function_privilege('postgres',owner_proc::oid,'EXECUTE')
  or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=owner_proc::oid and x.grantee=0)
  or not exists(select 1 from pg_trigger g where g.tgrelid=to_regclass('world_v2.command_receipt') and g.tgname='capture_continuous_immediate_schedule'
   and g.tgenabled in ('O','A') and g.tgfoid=to_regprocedure('private.capture_continuous_immediate_schedule()'))
  then return false;end if;
 return true;
exception when undefined_table or undefined_function or insufficient_privilege then return false;
end $fn$;
revoke all on function world_v2.assert_continuous_industry_wage_registration(text,text,text,boolean) from public,anon,authenticated,service_role;
commit;
