-- Review-only companion prerequisite. Outside the migration allowlist.
begin;
set local search_path = pg_catalog, pg_temp;
set local createrole_self_grant = '';

do $prerequisite$
declare
  target text;
  starting_ledger text;
begin
  select encode(sha256(convert_to(jsonb_build_array(system_identifier::text, current_database(),
    (select oid::text from pg_database where datname = current_database()))::text,'UTF8')),'hex')
    into target from pg_control_system()
    where not pg_is_in_recovery() and inet_server_addr() is not null;
  if session_user <> 'postgres' or current_user <> session_user
     or current_setting('role') <> 'none' or current_database() <> 'postgres'
     or clock_timestamp() >= '@EXPIRES_AT@'::timestamptz
     or target is distinct from '@TARGET@'
     or not exists (select from pg_roles where oid = @REGISTRAR_OID@::oid
       and rolname = session_user and rolcanlogin and rolcreaterole and not (rolsuper or rolbypassrls))
     or (select count(*) from (values
         ('world_v2_season1_h0_observer', @OBSERVER_OID@::oid),
         ('world_v2_season1_h0_writer', @WRITER_OID@::oid),
         ('world_v2_season1_h0_reader', @READER_OID@::oid)) as expected(name,id)
       join pg_roles r on r.rolname=expected.name and r.oid=expected.id
       where r.rolcanlogin and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole
           or r.rolcreatedb or r.rolreplication or r.rolinherit)
         and not exists (select from pg_auth_members m where r.oid in (m.member,m.roleid))
         and not has_database_privilege(r.oid,current_database(),'CREATE')
         and not has_schema_privilege(r.oid,'world_v2','CREATE')) <> 3
     or exists (select from (values
         ('schema_release','migration_id'),('schema_release','artifact_sha256'),
         ('schema_release','source_repo_commit'),('schema_release','release_order'),
         ('world_head','world_id'),('opening_seed','world_id'),('command_submission','world_id'),
         ('authoritative_event','world_id'),('world_writer_lease','world_id')) as required(relation,column_name)
       where not has_column_privilege('world_v2.'||required.relation,required.column_name,'SELECT WITH GRANT OPTION'))
     or to_regclass('world_v2.season1_h0_ticket') is not null
     or to_regrole('world_v2_season1_h0_owner') is not null
  then raise exception 'SEASON1_H0_OBSERVER_INSTALL_DENIED'; end if;
  select encode(sha256(convert_to(replace(jsonb_agg(jsonb_build_array(
    migration_id,artifact_sha256,source_repo_commit,release_order) order by release_order)::text,' ',''),'UTF8')),'hex')
    into starting_ledger from world_v2.schema_release;
  if starting_ledger is distinct from '530cc4522fe42567d2308f7b514c62c40baf2c076b5171b68d0073cc0af9ed43'
     or exists (select from world_v2.world_head)
     or to_regclass('world_v2.runtime_opening_admission') is not null
     or to_regclass('world_v2.opening_seed_simulation_source') is not null
     or to_regclass('world_v2.world_command_execution_registration') is not null
     or to_regclass('world_v2.isolated_clock_head') is not null
  then raise exception 'SEASON1_H0_OBSERVER_INSTALL_DENIED'; end if;
end
$prerequisite$;

create role world_v2_h0_observer_bootstrap nologin createrole noinherit
  nosuperuser nobypassrls nocreatedb noreplication;
grant world_v2_h0_observer_bootstrap to session_user with set true, inherit false, admin false;
set local role world_v2_h0_observer_bootstrap;
create role world_v2_h0_observer_owner nologin nocreaterole noinherit
  nosuperuser nobypassrls nocreatedb noreplication;
grant world_v2_h0_observer_owner to session_user with set true, inherit false, admin false;
reset role;

grant usage, create on schema world_v2 to world_v2_h0_observer_owner;
grant usage on schema world_v2 to world_v2_season1_h0_observer;
grant select (migration_id, artifact_sha256, source_repo_commit, release_order)
  on world_v2.schema_release to world_v2_h0_observer_owner;
grant select (world_id) on world_v2.world_head, world_v2.opening_seed,
  world_v2.command_submission, world_v2.authoritative_event, world_v2.world_writer_lease
  to world_v2_h0_observer_owner;
create policy season1_h0_observer_fixed_seed on world_v2.opening_seed
  for select to world_v2_h0_observer_owner
  using (world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1');

-- The registrar can attest the physical target and owns the eventual ticket.
-- Its original system-function privilege is never propagated.
create function world_v2.h0_observer_target_and_ticket() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $target$
declare
  fingerprint text;
  ticket_state text := 'ABSENT';
begin
  if current_user <> 'postgres' or session_user <> 'world_v2_season1_h0_observer'
    or (select oid from pg_roles where rolname = current_user) is distinct from @REGISTRAR_OID@::oid
    or (select oid from pg_roles where rolname = session_user) is distinct from @OBSERVER_OID@::oid
    or current_setting('transaction_read_only') <> 'on'
    or current_setting('transaction_isolation') <> 'repeatable read'
    or current_setting('role') <> 'none' or current_database() <> 'postgres'
  then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;
  select encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),
      (select oid::text from pg_database where datname=current_database()))::text,'UTF8')),'hex')
    into fingerprint from pg_control_system()
    where not pg_is_in_recovery() and inet_server_addr() is not null;
  if fingerprint is distinct from '@TARGET@'
  then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;

  if to_regclass('world_v2.season1_h0_ticket') is not null then
    if not exists (select from pg_class where oid=to_regclass('world_v2.season1_h0_ticket')
        and relkind='r' and relowner=@REGISTRAR_OID@::oid and not (relrowsecurity or relforcerowsecurity))
    then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;
    if exists(select from world_v2.season1_h0_ticket)
    then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;
    ticket_state := 'EMPTY';
  end if;
  return jsonb_build_object('targetSha256',fingerprint,'ticketState',ticket_state);
end
$target$;
revoke all on function world_v2.h0_observer_target_and_ticket() from public;
grant execute on function world_v2.h0_observer_target_and_ticket() to world_v2_h0_observer_owner;

create function world_v2.observe_season1_h0_enrollment() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $observer$
declare
  observer oid := @OBSERVER_OID@::oid;
  observer_owner oid := 'world_v2_h0_observer_owner'::regrole;
  h0_owner oid := to_regrole('world_v2_season1_h0_owner');
  target_and_ticket jsonb;
  ledger text;
  catalog text;
  marker_count integer;
  exact_acl boolean;
  fixed_world constant text := 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
begin
  if session_user <> 'world_v2_season1_h0_observer'
    or current_user <> 'world_v2_h0_observer_owner'
    or (select oid from pg_roles where rolname=session_user) is distinct from observer
    or current_setting('transaction_read_only') <> 'on'
    or current_setting('transaction_isolation') <> 'repeatable read'
    or current_setting('role') <> 'none' or current_setting('row_security') <> 'on'
    or to_regrole('world_v2_h0_observer_bootstrap') is not null
    or (select count(*) from pg_roles r where
        ((r.oid=observer and r.rolcanlogin) or (r.oid=observer_owner and not r.rolcanlogin)
          or (r.oid=@WRITER_OID@::oid and r.rolname='world_v2_season1_h0_writer' and r.rolcanlogin)
          or (r.oid=@READER_OID@::oid and r.rolname='world_v2_season1_h0_reader' and r.rolcanlogin))
        and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolinherit)
        and not exists(select from pg_auth_members m where r.oid in (m.member,m.roleid))
        and not has_database_privilege(r.oid,current_database(),'CREATE')
        and not has_schema_privilege(r.oid,'world_v2','CREATE')) <> 4
    or exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='world_v2' and c.relkind in ('r','p','v','m','f')
        and (exists (select from (values (observer),(@WRITER_OID@::oid),(@READER_OID@::oid)) as login(id)
              where has_any_column_privilege(login.id,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
                 or has_table_privilege(login.id,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN'))
          or has_any_column_privilege(observer_owner,c.oid,'INSERT,UPDATE,REFERENCES')
          or has_table_privilege(observer_owner,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')))
    or exists(select from pg_proc f join pg_namespace n on n.oid=f.pronamespace
      where n.nspname='world_v2' and f.prosecdef
        and (
          (f.oid <> to_regprocedure('world_v2.observe_season1_h0_enrollment()')
            and has_function_privilege(observer,f.oid,'EXECUTE'))
          or (f.oid not in (to_regprocedure('world_v2.observe_season1_h0_enrollment()'),
            to_regprocedure('world_v2.h0_observer_target_and_ticket()'))
            and has_function_privilege(observer_owner,f.oid,'EXECUTE'))
        ))
  then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;

  if (select count(*) from (values
        ('world_v2.observe_season1_h0_enrollment()',observer_owner,observer),
        ('world_v2.h0_observer_target_and_ticket()',@REGISTRAR_OID@::oid,observer_owner))
      as x(signature,owner,grantee)
      join pg_proc f on f.oid=to_regprocedure(x.signature)
      where f.proowner=x.owner and f.prosecdef and f.provolatile='s'
        and f.proconfig=array['search_path=pg_catalog, pg_temp']
        and (select count(*)=2 and count(*) filter(where a.grantee=x.grantee)=1
          and bool_and(a.grantor=x.owner and a.privilege_type='EXECUTE'
            and (a.grantee=x.owner or (a.grantee=x.grantee and not a.is_grantable)))
          from aclexplode(f.proacl) a)) <> 2
  then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;

  -- Every queried relation must have its expected visibility. In particular
  -- do not turn RLS off on opening_seed or infer absence from a filtered zero.
  if exists (
    select from (values ('world_head',false),('schema_release',false),('opening_seed',true),
      ('command_submission',false),('authoritative_event',false),('world_writer_lease',false)) as x(name, rls)
    left join pg_class c on c.oid=to_regclass('world_v2.'||x.name)
    where c.oid is null or c.relkind<>'r' or c.relrowsecurity is distinct from x.rls
      or c.relforcerowsecurity is distinct from x.rls
  ) or not row_security_active('world_v2.opening_seed'::regclass)
  or (select count(*) from pg_policy p where p.polrelid='world_v2.opening_seed'::regclass
      and p.polcmd in ('r','*') and (observer_owner=any(p.polroles) or 0::oid=any(p.polroles))) <> 1
  or not exists (select from pg_policy p where p.polrelid='world_v2.opening_seed'::regclass
      and p.polname='season1_h0_observer_fixed_seed' and p.polcmd='r' and p.polpermissive
      and p.polroles=array[observer_owner] and p.polwithcheck is null
      and pg_get_expr(p.polqual,p.polrelid)=format('(world_id = %L::text)',fixed_world))
  then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;

  target_and_ticket := world_v2.h0_observer_target_and_ticket();
  select encode(sha256(convert_to(replace(jsonb_agg(jsonb_build_array(
    migration_id,artifact_sha256,source_repo_commit,release_order) order by release_order)::text,' ',''),'UTF8')),'hex')
    into ledger from world_v2.schema_release;
  if target_and_ticket->>'targetSha256' is distinct from '@TARGET@'
    or ledger is distinct from '530cc4522fe42567d2308f7b514c62c40baf2c076b5171b68d0073cc0af9ed43'
    or exists(select world_id from world_v2.world_head)
    or exists(select world_id from world_v2.opening_seed where world_id=fixed_world)
    or exists(select world_id from world_v2.command_submission where world_id=fixed_world)
    or exists(select world_id from world_v2.authoritative_event where world_id=fixed_world)
    or exists(select world_id from world_v2.world_writer_lease where world_id=fixed_world)
    or to_regclass('world_v2.opening_seed_simulation_source') is not null
    or to_regclass('world_v2.season1_490_forward_installation') is not null
    or to_regclass('world_v2.runtime_opening_admission') is not null
    or to_regclass('world_v2.runtime_read_seat') is not null
    or to_regclass('world_v2.world_command_execution_registration') is not null
    or to_regclass('world_v2.isolated_clock_input') is not null
    or to_regclass('world_v2.isolated_clock_head') is not null
  then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;

  select (h0_owner is not null)::int +
    (select count(*)::int from pg_attribute where attrelid='world_v2.opening_seed'::regclass
      and attname='season1_h0_manifest_sha256' and not attisdropped) +
    (select count(*)::int from pg_proc f where f.oid in
      (to_regprocedure('world_v2.season1_h0_target_sha256()'),
       to_regprocedure('world_v2.initialize_season1_h0(text,text,text)'),
       to_regprocedure('world_v2.audit_season1_h0(text,text)'),
       to_regprocedure('world_v2.season1_h0_state(text,text,boolean)')))
  into marker_count;
  select count(*)=3 into exact_acl
  from (values ('world_v2.initialize_season1_h0(text,text,text)', @WRITER_OID@::oid),
    ('world_v2.audit_season1_h0(text,text)', @READER_OID@::oid),
    ('world_v2.season1_h0_state(text,text,boolean)', null::oid)) as x(signature,grantee)
  join pg_proc f on f.oid=to_regprocedure(x.signature) where f.proowner=h0_owner
    and (select count(*) filter(where a.grantee<>h0_owner)=case when x.grantee is null then 0 else 1 end
      and bool_and(a.grantor=h0_owner and a.privilege_type='EXECUTE'
        and (a.grantee=h0_owner or (a.grantee=x.grantee and not a.is_grantable)))
      from aclexplode(f.proacl) a);
  if not (
    (marker_count=0 and target_and_ticket->>'ticketState'='ABSENT')
    or (marker_count=6 and target_and_ticket->>'ticketState'='EMPTY' and exact_acl
      and exists(select from pg_roles r where r.oid=h0_owner and not (r.rolcanlogin or r.rolsuper
        or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolinherit)
        and not has_schema_privilege(r.oid,'world_v2','CREATE')
        and not exists(select from pg_auth_members m where r.oid in (m.member,m.roleid))))
  ) then raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED'; end if;

  select encode(sha256(convert_to(jsonb_build_array(ledger, target_and_ticket->>'ticketState',
    (select jsonb_agg(jsonb_build_array(pg_get_functiondef(f.oid),pg_get_userbyid(f.proowner),f.proacl::text) order by f.proname)
      from pg_proc f where f.oid in
      (to_regprocedure('world_v2.observe_season1_h0_enrollment()'),
       to_regprocedure('world_v2.h0_observer_target_and_ticket()'),
       to_regprocedure('world_v2.season1_h0_target_sha256()'),
       to_regprocedure('world_v2.initialize_season1_h0(text,text,text)'),
       to_regprocedure('world_v2.audit_season1_h0(text,text)'),
       to_regprocedure('world_v2.season1_h0_state(text,text,boolean)'))),
    (select jsonb_agg(jsonb_build_array(p.polname,
      (select jsonb_agg(case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end
        order by case when role_oid=0 then 'PUBLIC' else pg_get_userbyid(role_oid) end)
        from unnest(p.polroles) as roles(role_oid)),pg_get_expr(p.polqual,p.polrelid))
      order by p.polname) from pg_policy p where p.polrelid='world_v2.opening_seed'::regclass)
  )::text,'UTF8')),'hex') into catalog;

  return target_and_ticket || jsonb_build_object(
    'state',case when marker_count=0 then 'ABSENT' else 'INSTALLED' end,
    'bindingSha256','@OBSERVER_BINDING@','catalogSha256',catalog,'readOnly',true,
    'writerOid',@WRITER_OID@,'readerOid',@READER_OID@,'rolesScoped',true,
    'ticketRows',case when marker_count=0 then null else 0 end,
    'worldInitialized',false,'worldVersion',null,'eventSequence',null,
    'simulationRows',0,'exactRuntimeAcl',exact_acl);
exception when insufficient_privilege or undefined_table or undefined_column then
  raise exception 'SEASON1_H0_OBSERVATION_UNVERIFIED';
end
$observer$;

revoke all on function world_v2.observe_season1_h0_enrollment() from public;
grant execute on function world_v2.observe_season1_h0_enrollment() to world_v2_season1_h0_observer;
alter function world_v2.observe_season1_h0_enrollment() owner to world_v2_h0_observer_owner;
revoke create on schema world_v2 from world_v2_h0_observer_owner;
set local role world_v2_h0_observer_bootstrap;
revoke world_v2_h0_observer_owner from session_user;
reset role;
revoke world_v2_h0_observer_bootstrap from session_user;
drop role world_v2_h0_observer_bootstrap;

do $boundaries$
begin
  if to_regrole('world_v2_h0_observer_bootstrap') is not null
     or exists(select from pg_auth_members where 'world_v2_h0_observer_owner'::regrole in (member,roleid))
     or has_schema_privilege('world_v2_h0_observer_owner','world_v2','CREATE')
     or clock_timestamp() >= '@EXPIRES_AT@'::timestamptz
  then raise exception 'SEASON1_H0_OBSERVER_INSTALL_DENIED'; end if;
end
$boundaries$;
commit;
