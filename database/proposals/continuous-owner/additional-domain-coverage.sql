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

-- Social: exactly 70 production country originals pinned by CHUNKED opening
-- source; existing per-country publisher and registration must be complete,
-- scoped by the current admission, and not revoked. Missing real registration
-- or real publisher function is HOLD, not qualification by sample/demo.
create function world_v2.assert_continuous_social_match_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket;
begin
 if not private.assert_continuous_additional_publisher(p_world,p_registration,p_adapter,'SOCIAL_MATCH','world_v2_social_source_publisher','world_v2_social_source_owner','world_v2_social_source_reader',
  to_regprocedure('world_v2.publish_social_operating_paged_match_due(text,text,text,text)'),p_lock) then return false;end if;
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or to_regclass('world_v2.opening_social_registration_index') is null
  or to_regclass('world_v2.social_operating_source_registration') is null or to_regclass('world_v2.social_operating_match_publisher') is null
  or to_regprocedure('private.continuous_social_match_due_source(text,jsonb)') is null
  or to_regprocedure('private.continuous_social_match_publication_link(text,jsonb,text)') is null
  or to_regprocedure('world_v2.read_continuous_additional_due_source(text,text,bigint,text)') is null then return false;end if;
 -- Existing revokers lock the registration/grant row FOR UPDATE. At a
 -- protected activation/cutoff retain SHARE locks in their normal ordering;
 -- if the real role lacks the needed lock privilege, return HOLD rather than
 -- manufacture a privilege or certify against a race.
 if p_lock then
  perform 1 from world_v2.social_operating_source_registration where world_id=p_world order by country_id collate "C" for share;
  perform 1 from world_v2.social_operating_match_publisher where world_id=p_world order by country_id collate "C" for share;
 end if;
 if (select count(*) from world_v2.opening_social_registration_index where world_id=p_world)<>70
  or (select count(*) from world_v2.social_operating_source_registration where world_id=p_world)<>70
  or (select count(*) from world_v2.social_operating_match_publisher where world_id=p_world)<>70
  or exists(select 1 from world_v2.opening_social_registration_index i
   left join world_v2.social_operating_source_registration r on r.world_id=i.world_id and r.country_id=i.country_id
   left join world_v2.social_operating_match_publisher g on g.world_id=i.world_id and g.country_id=i.country_id
   where i.world_id=p_world and (r.registration_ref is null or g.grant_ref is null
    or r.seed_fingerprint is distinct from t.seed_fingerprint or r.admission_ref is distinct from t.admission_ref
    or r.source_id is distinct from i.source_id or r.source_payload_hash is distinct from i.source_payload_hash
    or g.registration_ref is distinct from r.registration_ref or g.admission_ref is distinct from t.admission_ref
    or g.rule_version is distinct from 'SOCIAL_JOB_MATCH_RULE_V1'
    or exists(select 1 from world_v2.social_operating_source_revocation x where x.registration_ref=r.registration_ref)
    or exists(select 1 from world_v2.social_operating_match_publisher_revocation x where x.grant_ref=g.grant_ref)))
  then return false;end if;
 return true;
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
