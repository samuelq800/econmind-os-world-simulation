-- REVIEW CANDIDATE ONLY. Do not invoke on production.
-- New role is NOLOGIN and the existing four scoped logins receive ONLY specific RPCs.
-- Requires separate native issuer, exact PG17 owner/ACL/host validation and protected review.
begin;
set local search_path=pg_catalog,pg_temp;
select pg_advisory_xact_lock(hashtext('econmind.world-v2.registered-node-schema'));
set local createrole_self_grant = '';
create role world_v2_epoch_bootstrap nologin noinherit createrole;
grant world_v2_epoch_bootstrap to session_user with set true, inherit false, admin false;
set local role world_v2_epoch_bootstrap;
create role world_v2_preopen_epoch_owner nologin noinherit;
grant world_v2_preopen_epoch_owner to session_user with set true, inherit false, admin false;
reset role;

grant usage,create on schema world_v2 to world_v2_preopen_epoch_owner;
grant select,insert,update(holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)
 on world_v2.world_writer_lease to world_v2_preopen_epoch_owner;
grant select,update(world_version) on world_v2.world_head to world_v2_preopen_epoch_owner;
grant execute on function world_v2.assert_world_writer_commit_guard(text,text,bigint,bigint,timestamptz),
 world_v2.acquire_world_writer_lease(text,text,timestamptz,bigint),
 world_v2.reject_authoritative_history_mutation() to world_v2_preopen_epoch_owner;
do $owner_baseline$
declare owner_name name;
begin
  if session_user <> 'postgres' or current_user <> session_user or current_setting('role') <> 'none'
    or not exists (select from pg_roles where rolname=session_user and rolcreaterole and rolbypassrls and not rolsuper)
  then raise exception 'PREOPEN_INSTALLER_BASELINE'; end if;
  foreach owner_name in array array['world_v2_admission_owner'::name,'world_v2_finance_budget_source_owner'::name] loop
    if not exists (select from pg_roles where rolname=owner_name and not (rolcanlogin or rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication))
      or (select count(*) from pg_auth_members m join pg_roles r on r.oid=m.roleid
          where r.rolname=owner_name and m.member='postgres'::regrole) <> 1
      or not exists (select from pg_auth_members m join pg_roles r on r.oid=m.roleid
          where r.rolname=owner_name and m.member='postgres'::regrole and m.grantor='supabase_admin'::regrole
            and m.admin_option and not m.inherit_option and not m.set_option)
      or pg_has_role(session_user,owner_name,'SET') or pg_has_role(session_user,owner_name,'USAGE')
      or has_schema_privilege(owner_name,'world_v2','CREATE')
    then raise exception 'PREOPEN_EXISTING_OWNER_BASELINE'; end if;
  end loop;
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='world_v2' and c.relname in ('runtime_admission_publication_permit','runtime_admission_publication_revocation')
       and c.relowner='world_v2_admission_owner'::regrole and c.relkind='r' and not c.relispartition and not c.relhassubclass) <> 2
   or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='world_v2' and c.relname in ('finance_budget_capacity_original','finance_budget_capacity_revocation')
       and c.relowner='world_v2_finance_budget_source_owner'::regrole and c.relkind='r' and not c.relispartition and not c.relhassubclass) <> 2
  then raise exception 'PREOPEN_EXISTING_TABLE_OWNER_BASELINE'; end if;
end $owner_baseline$;

grant world_v2_admission_owner,world_v2_finance_budget_source_owner to postgres
  with admin false,inherit false,set true granted by postgres;
set local role world_v2_admission_owner;
grant execute on function world_v2.preopen_admission_scope(text,text,boolean) to world_v2_preopen_epoch_owner;
reset role;
set local role world_v2_finance_budget_source_owner;
grant execute on function world_v2.preopen_capacity_scope(text,text,text,boolean) to world_v2_preopen_epoch_owner;
reset role;
revoke world_v2_admission_owner,world_v2_finance_budget_source_owner from postgres granted by postgres;
do $owner_restored$
declare owner_name name;
begin
  foreach owner_name in array array['world_v2_admission_owner'::name,'world_v2_finance_budget_source_owner'::name] loop
    if (select count(*) from pg_auth_members m join pg_roles r on r.oid=m.roleid
         where r.rolname=owner_name and m.member='postgres'::regrole) <> 1
      or not exists (select from pg_auth_members m join pg_roles r on r.oid=m.roleid
         where r.rolname=owner_name and m.member='postgres'::regrole and m.grantor='supabase_admin'::regrole
           and m.admin_option and not m.inherit_option and not m.set_option)
      or pg_has_role(session_user,owner_name,'SET') or pg_has_role(session_user,owner_name,'USAGE')
      or has_schema_privilege(owner_name,'world_v2','CREATE')
    then raise exception 'PREOPEN_OWNER_MEMBERSHIP_CHANGED'; end if;
  end loop;
  if exists (select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    where p.oid in ('world_v2.preopen_admission_scope(text,text,boolean)'::regprocedure,
                    'world_v2.preopen_capacity_scope(text,text,text,boolean)'::regprocedure)
      and (acl.grantee not in (p.proowner,'world_v2_preopen_owner'::regrole,'world_v2_preopen_epoch_owner'::regrole)
        or (acl.grantee in ('world_v2_preopen_owner'::regrole,'world_v2_preopen_epoch_owner'::regrole) and acl.is_grantable)))
    or not has_function_privilege('world_v2_preopen_owner','world_v2.preopen_admission_scope(text,text,boolean)','EXECUTE')
    or not has_function_privilege('world_v2_preopen_owner','world_v2.preopen_capacity_scope(text,text,text,boolean)','EXECUTE')
  or not has_function_privilege('world_v2_preopen_epoch_owner','world_v2.preopen_admission_scope(text,text,boolean)','EXECUTE')
    or not has_function_privilege('world_v2_preopen_epoch_owner','world_v2.preopen_capacity_scope(text,text,text,boolean)','EXECUTE')
  then raise exception 'PREOPEN_SCOPE_FUNCTION_ACL'; end if;
end $owner_restored$;


-- The existing independently protected issuer is the sole writer of permits.
-- It must bind native approval, exact reviewed image/host and actual live backend
-- before insertion. Existing v1 ticket cannot coexist with v2.
-- Single protocol cutover: lock the legacy permit table before installing
-- V2. No old row may exist. Preserve old table/history/RPCs but permanently
-- reject new V1 inserts using the existing immutable-history trigger.
-- This is inside the exact native candidate transaction, not a separate write.
lock table world_v2.preopen_ticket in access exclusive mode;
do $legacy_guard$ begin
 if exists(select from world_v2.preopen_ticket)
   or exists(select from world_v2.world_writer_lease)
   or not exists(select from pg_class where oid='world_v2.preopen_ticket'::regclass
      and relowner='postgres'::regrole and relkind='r' and not relispartition and not relhassubclass)
 then raise exception 'PREOPEN_EPOCH_V1_CUTOVER_REQUIRES_EMPTY_HISTORY'; end if;
end $legacy_guard$;
create trigger preopen_ticket_v2_cutover_no_insert before insert on world_v2.preopen_ticket
 for each statement execute function world_v2.reject_authoritative_history_mutation();

create table world_v2.preopen_epoch_ticket (
 like world_v2.preopen_ticket including constraints,
 authority_epoch bigint not null check(authority_epoch>0),
 native_run_id bigint unique not null check(native_run_id>0),
 authority_sha256 text unique not null check(authority_sha256 ~ '^[a-f0-9]{64}$'),
 authority_until timestamptz not null,
 primary key(world_id,authority_epoch,registration_ref), unique(registration_ref),
 check(isfinite(authority_until) and authority_until>=valid_until and authority_until<=valid_from+interval '24 hours'),
 check(valid_until<=valid_from+interval '5 minutes'),
 check(valid_from=date_trunc('milliseconds',valid_from) and valid_until=date_trunc('milliseconds',valid_until) and authority_until=date_trunc('milliseconds',authority_until))
);
revoke all on world_v2.preopen_epoch_ticket from public;
grant select,references(world_id,authority_epoch,registration_ref) on world_v2.preopen_epoch_ticket to world_v2_preopen_epoch_owner;
create trigger preopen_epoch_ticket_immutable before update or delete or truncate on world_v2.preopen_epoch_ticket
 for each statement execute function world_v2.reject_authoritative_history_mutation();
-- Existing START receipt is a terminal boundary for PREOPEN even before a
-- new world event advances H0. This definer returns only a boolean.
create function world_v2.preopen_epoch_clock_unstarted(p_world text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare started boolean;
begin
 if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1' then return false; end if;
 if to_regclass('private.season1_runtime_clock_start') is null then return true; end if;
 execute 'select exists(select 1 from private.season1_runtime_clock_start where world_id=$1)' into started using p_world;
 return started is false;
end $$;
revoke all on function world_v2.preopen_epoch_clock_unstarted(text) from public;
grant execute on function world_v2.preopen_epoch_clock_unstarted(text) to world_v2_preopen_epoch_owner;
create function world_v2.preopen_epoch_scope_current(p_world text,p_epoch bigint,p_ref text,p_verify_rows boolean)
returns boolean language plpgsql security definer
set search_path = pg_catalog, pg_temp set row_security = off as $$
declare
  t world_v2.preopen_epoch_ticket;
  source_row world_v2.opening_seed_simulation_source;
  matches boolean;
begin
  select * into strict t from world_v2.preopen_epoch_ticket where world_id = p_world and authority_epoch=p_epoch and registration_ref=p_ref;
  if exists (select from world_v2.preopen_ticket where world_id=p_world) or pg_is_in_recovery() or t.server_start <> pg_postmaster_start_time()
    or not exists (select from pg_stat_activity where pid = t.session_pid
      and backend_start = t.backend_start and datname = current_database()
      and usesysid = t.login_oid and usename = 'world_v2_preopen_writer'
      and backend_type = 'client backend')
    or exists (select from world_v2.runtime_read_seat where world_id = p_world)
    -- PREOPEN holds no MANUAL_FINITE execution registration; resident authority is its own bound table.
    or exists (select from world_v2.world_command_execution_registration where world_id = p_world)
    or exists (select from world_v2.command_submission where world_id = p_world)
    or exists (select from world_v2.authoritative_event where world_id = p_world)
    or not exists (select from pg_control_system() where t.target_sha256 =
      encode(sha256(convert_to(jsonb_build_array(system_identifier::text, current_database(),
        (select oid::text from pg_database where datname = current_database()))::text,'UTF8')),'hex'))
  then return false; end if;
  -- Admission and capacity are checked by their own owners under the
  -- exact revocation locks by the enclosing PREOPEN routines. This installer
  -- owned helper is strictly read-only and has no authority-table lock access.
  select s.* into strict source_row from world_v2.opening_seed_simulation_source s
    join world_v2.opening_seed o using (world_id, seed_fingerprint)
    where s.world_id = p_world and s.authorization_reference = t.batch_id
      and s.release_manifest_sha256 = t.release_sha256 and s.target_sha256 = t.target_sha256
      and s.approval_actor_id=258837680 and s.native_run_id>0
      and s.authorization_reference='DUALADMIN_'||upper(s.authorization_manifest_sha256)
      and o.opening_world_version = 0 and o.seed_id = 'SEED_POSTWAR_GCU_OPENING_20261029_V1'
      and s.seed_fingerprint = 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
  -- Immutable import. Recompute the ordered record evidence at first issue,
  -- never trust counts supplied by the caller. The fixed file hash binds values.
  if p_verify_rows then
    if encode(sha256(convert_to(source_row.rows_jsonl,'UTF8')),'hex') <>
      '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee'
      then return false; end if;
    select count(*) = 490 and count(distinct line::json->>'recordId') = 490
      and encode(sha256(convert_to(jsonb_agg(jsonb_build_array(line::json->>'recordId',
        encode(sha256(convert_to(line,'UTF8')),'hex')) order by n)::text,'UTF8')),'hex') = t.witness_sha256
      into matches from string_to_table(left(source_row.rows_jsonl,-1),E'\n')
        with ordinality as records(line,n);
    return matches is true;
  end if;
  return true;
end $$;
revoke all on function world_v2.preopen_epoch_scope_current(text,bigint,text,boolean) from public;
grant execute on function world_v2.preopen_epoch_scope_current(text,bigint,text,boolean) to world_v2_preopen_epoch_owner;


set local role world_v2_preopen_epoch_owner;
create table world_v2.preopen_epoch_registration (
 world_id text not null, authority_epoch bigint not null, registration_ref text unique not null,
 binding bytea not null check(octet_length(binding)=32), native_run_id bigint unique not null,
 primary key(world_id,authority_epoch), unique(world_id,authority_epoch,registration_ref,binding),
 foreign key(world_id,authority_epoch,registration_ref) references world_v2.preopen_epoch_ticket(world_id,authority_epoch,registration_ref)
);
create table world_v2.preopen_epoch_revocation (
 world_id text not null, authority_epoch bigint not null, revoked_at timestamptz not null,
 reason_ref text not null check(length(btrim(reason_ref)) between 1 and 256),
 primary key(world_id,authority_epoch), foreign key(world_id,authority_epoch) references world_v2.preopen_epoch_registration
);
create table world_v2.preopen_epoch_lease_fact (
 world_id text not null, authority_epoch bigint not null, ordinal bigint not null check(ordinal>0),
 registration_ref text not null, revision bigint not null, binding bytea not null,
 holder_id text not null, fencing_token bigint not null check(fencing_token=authority_epoch),
 acquired_at_real timestamptz not null, renewed_at_real timestamptz not null, lease_expires_at_real timestamptz not null,
 written_in xid8 not null default pg_current_xact_id(),
 primary key(world_id,authority_epoch,ordinal), unique(world_id,written_in),
 foreign key(world_id,authority_epoch,registration_ref,binding) references world_v2.preopen_epoch_registration(world_id,authority_epoch,registration_ref,binding),
 check((ordinal=1)=(acquired_at_real=renewed_at_real) and acquired_at_real<=renewed_at_real and renewed_at_real<lease_expires_at_real)
);
revoke all on world_v2.preopen_epoch_registration,world_v2.preopen_epoch_revocation,world_v2.preopen_epoch_lease_fact from public;
create trigger preopen_epoch_registration_immutable before update or delete or truncate on world_v2.preopen_epoch_registration for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger preopen_epoch_revocation_immutable before update or delete or truncate on world_v2.preopen_epoch_revocation for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger preopen_epoch_fact_immutable before update or delete or truncate on world_v2.preopen_epoch_lease_fact for each statement execute function world_v2.reject_authoritative_history_mutation();
create function world_v2.preopen_epoch_login(expected name)
returns void language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if (current_setting('transaction_isolation') = 'read committed'
    and current_setting('role') = 'none' and session_user = expected
    and system_user = 'scram-sha-256:' || session_user
    and exists (select from pg_roles r where r.rolname = session_user and r.rolcanlogin
      and not (r.rolinherit or r.rolsuper or r.rolcreaterole or r.rolcreatedb
        or r.rolreplication or r.rolbypassrls)
      and not exists (select from pg_auth_members m where m.member = r.oid)))
    is not true then raise exception 'PREOPEN_SCOPE_DENIED' using errcode = '42501'; end if;
end $$;


create function world_v2.preopen_epoch_time(p_at timestamptz)
returns text language sql stable strict set search_path = pg_catalog, pg_temp as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  where isfinite(p_at) and date_trunc('milliseconds',p_at) = p_at
$$;


create function world_v2.preopen_epoch_authority_current(t world_v2.preopen_epoch_ticket,p_verify boolean,p_lock boolean)
returns boolean language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  if world_v2.preopen_admission_scope(t.world_id,t.admission_ref,p_lock) is not true
    or world_v2.preopen_capacity_scope(t.world_id,t.admission_ref,t.capacity_binding_sha256,p_lock) is not true
  then return false; end if;
  return world_v2.preopen_epoch_scope_current(t.world_id,t.authority_epoch,t.registration_ref,p_verify);
end $$;

create function world_v2.register_preopen_epoch(p_world text,p_ref text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare t world_v2.preopen_epoch_ticket; r world_v2.preopen_epoch_registration; prior world_v2.preopen_epoch_lease_fact; p world_v2.preopen_epoch_ticket; l world_v2.world_writer_lease; h world_v2.world_head; result record; observed timestamptz; deadline timestamptz; digest bytea;
begin
 perform world_v2.preopen_epoch_login('world_v2_preopen_release');
 perform pg_advisory_xact_lock(hashtextextended('econmind.preopen.epoch:'||p_world,0));
 select * into strict t from world_v2.preopen_epoch_ticket where world_id=p_world and registration_ref=p_ref;
 select * into l from world_v2.world_writer_lease where world_id=p_world for update;
 select * into strict h from world_v2.world_head where world_id=p_world for update;
 select * into r from world_v2.preopen_epoch_registration where world_id=p_world order by authority_epoch desc limit 1;
 if r.world_id is null then
   if t.authority_epoch<>1 or l.world_id is not null then raise exception 'PREOPEN_EPOCH_UNRECOGNIZED_LINEAGE'; end if;
 else
   select * into strict prior from world_v2.preopen_epoch_lease_fact where world_id=p_world and authority_epoch=r.authority_epoch order by ordinal desc limit 1;
   select * into strict p from world_v2.preopen_epoch_ticket where world_id=p_world and authority_epoch=r.authority_epoch and registration_ref=r.registration_ref;
   if (t.authority_epoch=r.authority_epoch+1 and l.fencing_token=r.authority_epoch and l.holder_id=prior.holder_id
       and (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)=(prior.acquired_at_real,prior.renewed_at_real,prior.lease_expires_at_real)
       and r.binding=sha256(convert_to(to_jsonb(p)::text,'UTF8')) and prior.binding=r.binding
       and prior.registration_ref=r.registration_ref and p.registration_ref=r.registration_ref
       and (t.session_pid,t.server_start,t.backend_start) is distinct from (p.session_pid,p.server_start,p.backend_start)) is not true
     then raise exception 'PREOPEN_EPOCH_EXACT_PRIOR_REQUIRED'; end if;
 end if;
 if (h.world_version=0 and h.event_sequence=0 and world_v2.preopen_epoch_clock_unstarted(p_world) and world_v2.preopen_epoch_authority_current(t,true,true)) is not true then raise exception 'PREOPEN_EPOCH_OPENING_REQUIRED'; end if;
 observed:=date_trunc('milliseconds',clock_timestamp()); deadline:=observed+t.ttl_ms*interval '1 millisecond';
 if (observed>=t.valid_from and observed<t.valid_until and deadline<=t.authority_until and
     not exists(select from world_v2.preopen_epoch_ticket other where other.world_id=p_world and other.authority_epoch=t.authority_epoch and other.registration_ref<>t.registration_ref and other.valid_from<=observed and other.valid_until>observed) and (l.world_id is null or l.lease_expires_at_real<=observed)) is not true then raise exception 'PREOPEN_EPOCH_WINDOW_OR_PRIOR_ACTIVE'; end if;
 digest:=sha256(convert_to(to_jsonb(t)::text,'UTF8'));
 select * into strict result from world_v2.acquire_world_writer_lease(p_world,t.holder_id,observed,t.ttl_ms);
 if (result.fencing_token=t.authority_epoch and result.acquisition_kind in ('ACQUIRED','TAKEN_OVER')
    and result.acquired_at_real=observed and result.renewed_at_real=observed and result.lease_expires_at_real=deadline) is not true then raise exception 'PREOPEN_EPOCH_ACQUIRE_MISMATCH'; end if;
 insert into world_v2.preopen_epoch_registration values(p_world,t.authority_epoch,p_ref,digest,t.native_run_id);
 insert into world_v2.preopen_epoch_lease_fact(world_id,authority_epoch,ordinal,registration_ref,revision,binding,holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)
 values(p_world,t.authority_epoch,1,p_ref,t.revision,digest,t.holder_id,t.authority_epoch,observed,observed,deadline);
end $$;

create function world_v2.revoke_preopen_epoch(p_world text,p_ref text,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare r world_v2.preopen_epoch_registration;
begin
 perform world_v2.preopen_epoch_login('world_v2_preopen_release');
 perform pg_advisory_xact_lock(hashtextextended('econmind.preopen.epoch:'||p_world,0));
 select * into strict r from world_v2.preopen_epoch_registration where world_id=p_world order by authority_epoch desc limit 1;
 if r.registration_ref is distinct from p_ref then raise exception 'PREOPEN_EPOCH_CURRENT_REQUIRED'; end if;
 insert into world_v2.preopen_epoch_revocation values(p_world,r.authority_epoch,clock_timestamp(),p_reason);
end $$;

create function world_v2.extend_preopen_epoch_held(
 p_world text,p_holder text,p_registration text,p_revision bigint,p_next bigint,p_acquired timestamptz,p_renewed timestamptz,p_expiry timestamptz,p_epoch bigint)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare t world_v2.preopen_epoch_ticket; r world_v2.preopen_epoch_registration; f world_v2.preopen_epoch_lease_fact; l world_v2.world_writer_lease; h record; result record; observed timestamptz; deadline timestamptz;
begin
 perform world_v2.preopen_epoch_login('world_v2_preopen_writer');
 perform pg_advisory_xact_lock(hashtextextended('econmind.preopen.epoch:'||p_world,0));
 select * into strict r from world_v2.preopen_epoch_registration where world_id=p_world order by authority_epoch desc limit 1;
 select * into strict t from world_v2.preopen_epoch_ticket where world_id=p_world and authority_epoch=r.authority_epoch and registration_ref=r.registration_ref;
 if (r.authority_epoch=p_epoch and r.registration_ref=p_registration and t.registration_ref=p_registration
  and t.holder_id=p_holder and t.revision=p_revision and t.login_oid=(select oid from pg_roles where rolname=session_user)
  and t.session_pid=pg_backend_pid() and t.server_start=pg_postmaster_start_time()
  -- Exact backend_start is checked by preopen_epoch_scope_current under the installer-owned read-only helper; this NOLOGIN owner cannot read the protected pg_stat_activity field directly.
  and r.binding=sha256(convert_to(to_jsonb(t)::text,'UTF8')) and p_next>=2) is not true
  or exists(select from world_v2.preopen_epoch_revocation where world_id=p_world and authority_epoch=p_epoch)
 then raise exception 'PREOPEN_EPOCH_CURRENT_REQUIRED' using errcode='42501'; end if;
 select * into strict h from world_v2.assert_world_writer_commit_guard(p_world,p_holder,p_epoch,0,clock_timestamp());
 select * into strict l from world_v2.world_writer_lease where world_id=p_world;
 select * into strict f from world_v2.preopen_epoch_lease_fact where world_id=p_world and authority_epoch=p_epoch order by ordinal desc limit 1;
 if (h.world_version=0 and h.event_sequence=0 and f.ordinal=p_next-1 and f.registration_ref=p_registration and f.binding=r.binding
  and f.revision=p_revision and f.holder_id=p_holder and f.fencing_token=p_epoch
  and (f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)=(p_acquired,p_renewed,p_expiry)
  and (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)=(p_acquired,p_renewed,p_expiry)
  and world_v2.preopen_epoch_clock_unstarted(p_world) and world_v2.preopen_epoch_authority_current(t,false,true)) is not true then raise exception 'PREOPEN_EPOCH_PREDECESSOR_REQUIRED'; end if;
 observed:=date_trunc('milliseconds',clock_timestamp()); deadline:=observed+t.ttl_ms*interval '1 millisecond';
 if (observed>p_renewed and observed<p_expiry and deadline>p_expiry and deadline<=t.authority_until and p_acquired>=t.valid_from) is not true then raise exception 'PREOPEN_EPOCH_TIME_REQUIRED'; end if;
 select * into strict result from world_v2.acquire_world_writer_lease(p_world,p_holder,observed,t.ttl_ms);
 if (result.acquisition_kind='RENEWED' and result.fencing_token=p_epoch and result.acquired_at_real=p_acquired and result.renewed_at_real=observed and result.lease_expires_at_real=deadline) is not true then raise exception 'PREOPEN_EPOCH_RENEW_MISMATCH'; end if;
 insert into world_v2.preopen_epoch_lease_fact(world_id,authority_epoch,ordinal,registration_ref,revision,binding,holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)
 values(p_world,p_epoch,p_next,p_registration,p_revision,r.binding,p_holder,p_epoch,p_acquired,observed,deadline);
end $$;

create function world_v2.read_preopen_epoch_fact(p_world text)
returns table(registration_ref text,revision text,ordinal text,holder_id text,fencing_token text,acquired text,renewed text,expiry text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform world_v2.preopen_epoch_login('world_v2_preopen_fact');
 if current_setting('transaction_read_only')<>'on' then raise exception 'PREOPEN_READ_ONLY_REQUIRED' using errcode='42501'; end if;
 return query select f.registration_ref,f.revision::text,f.ordinal::text,f.holder_id,f.fencing_token::text,
 world_v2.preopen_epoch_time(f.acquired_at_real),world_v2.preopen_epoch_time(f.renewed_at_real),world_v2.preopen_epoch_time(f.lease_expires_at_real)
 from world_v2.preopen_epoch_lease_fact f where f.world_id=p_world order by f.authority_epoch desc,f.ordinal desc limit 1;
end $$;
create function world_v2.read_preopen_epoch_current(p_world text)
returns table(registration_ref text,revision text,revoked boolean,observed text,holder_id text,fencing_token text,acquired text,renewed text,expiry text)
language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
begin
 perform world_v2.preopen_epoch_login('world_v2_preopen_state');
 if current_setting('transaction_read_only')<>'on' then raise exception 'PREOPEN_READ_ONLY_REQUIRED' using errcode='42501'; end if;
 return query select r.registration_ref,t.revision::text,
 exists(select from world_v2.preopen_epoch_revocation x where x.world_id=r.world_id and x.authority_epoch=r.authority_epoch)
 or h.world_version<>0 or h.event_sequence<>0 or world_v2.preopen_epoch_clock_unstarted(p_world) is not true or t.authority_until<=clock_timestamp()
 or l.fencing_token<>r.authority_epoch or l.holder_id<>t.holder_id
 or r.binding<>sha256(convert_to(to_jsonb(t)::text,'UTF8'))
 or world_v2.preopen_epoch_authority_current(t,false,false) is not true,
 world_v2.preopen_epoch_time(date_trunc('milliseconds',clock_timestamp())),
 l.holder_id,l.fencing_token::text,world_v2.preopen_epoch_time(l.acquired_at_real),world_v2.preopen_epoch_time(l.renewed_at_real),world_v2.preopen_epoch_time(l.lease_expires_at_real)
 from world_v2.preopen_epoch_registration r join world_v2.preopen_epoch_ticket t using(world_id,authority_epoch,registration_ref)
 join world_v2.world_writer_lease l using(world_id) join world_v2.world_head h using(world_id)
 where r.world_id=p_world order by r.authority_epoch desc limit 1;
end $$;
-- Narrow issuer checkpoint, not a raw history grant. It serializes with
-- register/renew under the same per-World lock; protected caller must retain
-- this xact through one native permit insertion and compare approved intent.
create function world_v2.review_preopen_epoch_issuer_checkpoint(p_world text,p_epoch bigint)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare r world_v2.preopen_epoch_registration; t world_v2.preopen_epoch_ticket;
 a world_v2.preopen_epoch_ticket; f world_v2.preopen_epoch_lease_fact;
 l world_v2.world_writer_lease; h world_v2.world_head; now_at timestamptz;
 prior_json jsonb:=null; attempt_json jsonb:=null;
begin
 if (session_user='postgres' and current_setting('role')='none'
  and current_setting('transaction_isolation')='read committed'
  and p_world='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and p_epoch>0
  and not pg_is_in_recovery()) is not true then raise exception 'PREOPEN_EPOCH_ISSUER_SCOPE' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('econmind.preopen.epoch:'||p_world,0));
 select * into l from world_v2.world_writer_lease where world_id=p_world for update;
 select * into strict h from world_v2.world_head where world_id=p_world for update;
 now_at:=date_trunc('milliseconds',clock_timestamp());
 if (h.world_version=0 and h.event_sequence=0 and world_v2.preopen_epoch_clock_unstarted(p_world)) is not true then raise exception 'PREOPEN_EPOCH_ISSUER_H0'; end if;
 select * into r from world_v2.preopen_epoch_registration where world_id=p_world order by authority_epoch desc limit 1;
 if r.world_id is null then
  if p_epoch<>1 or l.world_id is not null then raise exception 'PREOPEN_EPOCH_ISSUER_FIRST'; end if;
 else
  select * into strict t from world_v2.preopen_epoch_ticket where world_id=p_world and authority_epoch=r.authority_epoch and registration_ref=r.registration_ref;
  select * into strict f from world_v2.preopen_epoch_lease_fact where world_id=p_world and authority_epoch=r.authority_epoch order by ordinal desc limit 1;
  if (p_epoch=r.authority_epoch+1 and l.fencing_token=r.authority_epoch and l.holder_id=f.holder_id
    and (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)=(f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
    and l.lease_expires_at_real<=now_at and r.registration_ref=f.registration_ref and r.binding=f.binding
    and r.native_run_id=t.native_run_id and r.binding=sha256(convert_to(to_jsonb(t)::text,'UTF8'))) is not true
   then raise exception 'PREOPEN_EPOCH_ISSUER_PRIOR_OR_ACTIVE'; end if;
  prior_json:=jsonb_build_object('authorityEpoch',r.authority_epoch::text,'authoritySha256',t.authority_sha256,
    'fencingToken',l.fencing_token::text,'nativeRunId',t.native_run_id::text,'registrationRef',r.registration_ref);
 end if;
 if exists(select from world_v2.preopen_epoch_ticket q where q.world_id=p_world and q.authority_epoch=p_epoch and q.valid_until>now_at)
  then raise exception 'PREOPEN_EPOCH_ISSUER_OUTSTANDING_ATTEMPT'; end if;
 select * into a from world_v2.preopen_epoch_ticket q where q.world_id=p_world and q.authority_epoch=p_epoch order by q.valid_from desc,q.native_run_id desc limit 1;
 if a.world_id is not null then
  attempt_json:=jsonb_build_object('authorityEpoch',a.authority_epoch::text,'authoritySha256',a.authority_sha256,
   'nativeRunId',a.native_run_id::text,'registered',false,'registrationRef',a.registration_ref,'validUntil',world_v2.preopen_epoch_time(a.valid_until));
 end if;
 return jsonb_build_object('authorityEpoch',p_epoch::text,'prior',prior_json,'expiredAttempt',attempt_json,'observedAt',world_v2.preopen_epoch_time(now_at));
end $$;
revoke all on function world_v2.review_preopen_epoch_issuer_checkpoint(text,bigint) from public;
grant execute on function world_v2.review_preopen_epoch_issuer_checkpoint(text,bigint) to postgres;
create function world_v2.assert_preopen_epoch_issuer_sources(p_world text,p_admission text,p_capacity text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if (session_user='postgres' and current_setting('role')='none'
   and current_setting('transaction_isolation')='read committed'
   and p_world='WORLD_POSTWAR_GCU_OPENING_20261029_V1'
   and p_admission~'^ADMISSION_[A-F0-9]{64}$' and p_capacity~'^[a-f0-9]{64}$'
   and not pg_is_in_recovery()) is not true then raise exception 'PREOPEN_EPOCH_ISSUER_SOURCE_SCOPE' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('econmind.preopen.epoch:'||p_world,0));
 if world_v2.preopen_admission_scope(p_world,p_admission,true) is not true
   or world_v2.preopen_capacity_scope(p_world,p_admission,p_capacity,true) is not true
 then raise exception 'PREOPEN_EPOCH_ISSUER_ORIGINAL_SCOPE'; end if;
end $$;
revoke all on function world_v2.assert_preopen_epoch_issuer_sources(text,text,text) from public;
grant execute on function world_v2.assert_preopen_epoch_issuer_sources(text,text,text) to postgres;
-- Post-commit reconciliation only: read-only, no lock, no source data or credential disclosure.
create function world_v2.verify_preopen_epoch_issued_permit(
 p_world text,p_epoch bigint,p_ref text,p_native_run bigint,p_authority_sha256 text,p_prior jsonb)
returns boolean language plpgsql stable security definer
set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare r world_v2.preopen_epoch_registration; t world_v2.preopen_epoch_ticket;
 f world_v2.preopen_epoch_lease_fact; l world_v2.world_writer_lease; actual_prior jsonb:=null;
begin
 if (session_user='postgres' and current_setting('role')='none'
  and current_setting('transaction_read_only')='on'
  and current_setting('transaction_isolation')='read committed'
  and p_world='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and p_epoch>0
  and p_native_run>0 and p_authority_sha256~'^[a-f0-9]{64}$'
  and length(p_ref) between 1 and 256 and not pg_is_in_recovery()) is not true
 then raise exception 'PREOPEN_EPOCH_READBACK_SCOPE' using errcode='42501'; end if;
 if not exists(select from world_v2.preopen_epoch_ticket where world_id=p_world and authority_epoch=p_epoch
    and registration_ref=p_ref and native_run_id=p_native_run and authority_sha256=p_authority_sha256)
  or exists(select from world_v2.preopen_epoch_registration where world_id=p_world and authority_epoch>=p_epoch)
  or exists(select from world_v2.preopen_epoch_lease_fact where world_id=p_world and authority_epoch>=p_epoch)
  or world_v2.preopen_epoch_clock_unstarted(p_world) is not true or not exists(select from world_v2.world_head where world_id=p_world and world_version=0 and event_sequence=0)
 then return false; end if;
 select * into l from world_v2.world_writer_lease where world_id=p_world;
 select * into r from world_v2.preopen_epoch_registration where world_id=p_world order by authority_epoch desc limit 1;
 if r.world_id is null then
  if p_epoch<>1 or l.world_id is not null then return false; end if;
 else
  select * into strict t from world_v2.preopen_epoch_ticket where world_id=p_world and authority_epoch=r.authority_epoch and registration_ref=r.registration_ref;
  select * into strict f from world_v2.preopen_epoch_lease_fact where world_id=p_world and authority_epoch=r.authority_epoch order by ordinal desc limit 1;
  if (p_epoch=r.authority_epoch+1 and l.fencing_token=r.authority_epoch and l.holder_id=f.holder_id
   and (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)=(f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
   and l.lease_expires_at_real<=statement_timestamp() and r.registration_ref=f.registration_ref and r.binding=f.binding
   and r.native_run_id=t.native_run_id and r.binding=sha256(convert_to(to_jsonb(t)::text,'UTF8'))) is not true then return false; end if;
  actual_prior:=jsonb_build_object('authorityEpoch',r.authority_epoch::text,'authoritySha256',t.authority_sha256,
    'fencingToken',l.fencing_token::text,'nativeRunId',t.native_run_id::text,'registrationRef',r.registration_ref);
 end if;
 return (actual_prior is not distinct from p_prior);
end $$;
revoke all on function world_v2.verify_preopen_epoch_issued_permit(text,bigint,text,bigint,text,jsonb) from public;
grant execute on function world_v2.verify_preopen_epoch_issued_permit(text,bigint,text,bigint,text,jsonb) to postgres;
create function world_v2.verify_preopen_epoch_issued_permit_full(
 p_world text,p_epoch bigint,p_ref text,p_native_run bigint,p_authority_sha256 text,
 p_prior jsonb,p_expected jsonb)
returns boolean language plpgsql stable security definer
set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare actual world_v2.preopen_epoch_ticket; expected world_v2.preopen_epoch_ticket; actual_json jsonb; expected_json jsonb;
begin
 if (session_user='postgres' and current_setting('role')='none'
     and current_setting('transaction_read_only')='on'
     and current_setting('transaction_isolation')='read committed'
     and not pg_is_in_recovery()) is not true then
   raise exception 'PREOPEN_EPOCH_FULL_READBACK_SCOPE' using errcode='42501';
 end if;
 if jsonb_typeof(p_expected) is distinct from 'object' then return false; end if;
 if (select array_agg(key order by key) from jsonb_object_keys(p_expected) as keys(key))
   is distinct from array[
      'admission_ref','authority_epoch','authority_sha256','authority_until','backend_start','batch_id',
      'capacity_binding_sha256','holder_id','instance_sha256','login_oid','native_run_id','registration_ref',
      'release_sha256','revision','server_start','session_pid','target_sha256','ttl_ms',
      'valid_from','valid_until','witness_sha256','world_id'
   ]::text[] then return false; end if;
 if world_v2.verify_preopen_epoch_issued_permit(p_world,p_epoch,p_ref,p_native_run,p_authority_sha256,p_prior) is not true then return false; end if;
 select * into expected from jsonb_populate_record(null::world_v2.preopen_epoch_ticket,p_expected);
 if (expected.world_id=p_world and expected.authority_epoch=p_epoch and expected.registration_ref=p_ref
     and expected.native_run_id=p_native_run and expected.authority_sha256=p_authority_sha256) is not true then return false; end if;
 select * into strict actual from world_v2.preopen_epoch_ticket
   where world_id=p_world and authority_epoch=p_epoch and registration_ref=p_ref
     and native_run_id=p_native_run and authority_sha256=p_authority_sha256;
 actual_json:=to_jsonb(actual); expected_json:=to_jsonb(expected);
 -- Expected body comes only from approved intent and verified handoff, never from this stored record.
 -- Typed serialization normalizes timestamps/OIDs before comparing both hash and exact object.
 return actual_json=expected_json
   and sha256(convert_to(actual_json::text,'UTF8'))=sha256(convert_to(expected_json::text,'UTF8'));
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range or no_data_found or too_many_rows then return false;
end $$;
revoke all on function world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb) from public;
grant execute on function world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb) to postgres;
-- Read-only V2 PREOPEN successor review interface. No start or consume operation.
-- The existing CONTINUOUS owner must explicitly bind the epoch and actual start receipt.
create function world_v2.inspect_continuous_preopen_epoch_predecessor(p_world text,p_ref text,p_epoch bigint,p_lock boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare r world_v2.preopen_epoch_registration; t world_v2.preopen_epoch_ticket;
 f world_v2.preopen_epoch_lease_fact; l world_v2.world_writer_lease; h world_v2.world_head; observed timestamptz;
begin
 if (p_world='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and p_epoch>0 and p_lock is not null
     and length(p_ref) between 1 and 256 and not pg_is_in_recovery()) is not true
 then raise exception 'CONTINUOUS_EPOCH_PREDECESSOR_SCOPE' using errcode='42501'; end if;
 if p_lock then
  perform pg_advisory_xact_lock(hashtextextended('econmind.preopen.epoch:'||p_world,0));
  select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;
  select * into strict h from world_v2.world_head where world_id=p_world for update;
 else
  select * into strict l from world_v2.world_writer_lease where world_id=p_world;
  select * into strict h from world_v2.world_head where world_id=p_world;
 end if;
 select * into strict r from world_v2.preopen_epoch_registration where world_id=p_world order by authority_epoch desc limit 1;
 select * into strict t from world_v2.preopen_epoch_ticket where world_id=p_world and authority_epoch=r.authority_epoch and registration_ref=r.registration_ref;
 select * into strict f from world_v2.preopen_epoch_lease_fact where world_id=p_world and authority_epoch=r.authority_epoch order by ordinal desc limit 1;
 observed:=clock_timestamp();
 if (r.authority_epoch=p_epoch and r.registration_ref=p_ref and r.native_run_id=t.native_run_id
  and r.binding=sha256(convert_to(to_jsonb(t)::text,'UTF8'))
  and not exists(select from world_v2.preopen_epoch_revocation where world_id=p_world and authority_epoch=p_epoch)
  and f.registration_ref=p_ref and f.revision=t.revision and f.binding=r.binding and f.ordinal>=2
  and f.holder_id=t.holder_id and f.fencing_token=p_epoch and l.fencing_token=p_epoch and l.holder_id=t.holder_id
  and (f.holder_id,f.fencing_token,f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
   =(l.holder_id,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)
  and h.world_version=0 and h.event_sequence=0 and t.valid_from<=l.acquired_at_real and l.acquired_at_real<t.valid_until
  and observed<l.lease_expires_at_real and l.lease_expires_at_real<=t.authority_until
  and world_v2.preopen_epoch_authority_current(t,false,p_lock)) is not true
 then raise exception 'CONTINUOUS_EPOCH_PREDECESSOR_REQUIRED' using errcode='55000'; end if;
 return jsonb_build_object('authorityEpoch',p_epoch::text,'ticket',to_jsonb(t),'bindingSha256',encode(r.binding,'hex'),
  'latestFact',to_jsonb(f),'lease',to_jsonb(l));
end $$;
revoke all on function world_v2.inspect_continuous_preopen_epoch_predecessor(text,text,bigint,boolean) from public;
grant execute on function world_v2.inspect_continuous_preopen_epoch_predecessor(text,text,bigint,boolean) to postgres;
-- CONTINUOUS owner only, final atomic handoff. The C-owned verifier MUST
-- exist and match the actual same-transaction start/control/first fact.
-- There is no public grant or ability to create a start receipt here.
create function world_v2.consume_continuous_preopen_epoch_predecessor(p_world text,p_ref text,p_epoch bigint,p_binding text,p_receipt text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
declare pred jsonb; exact_start boolean;
begin
 if (p_binding~'^[a-f0-9]{64}$' and p_receipt~'^START_[A-F0-9]{64}$'
   and to_regprocedure('world_v2.verify_continuous_epoch_start_receipt(text,text,bigint,text,text)') is not null) is not true
 then raise exception 'CONTINUOUS_EPOCH_REAL_START_REQUIRED' using errcode='42501'; end if;
 pred:=world_v2.inspect_continuous_preopen_epoch_predecessor(p_world,p_ref,p_epoch,true);
 if pred->>'bindingSha256' is distinct from p_binding then raise exception 'CONTINUOUS_EPOCH_PREDECESSOR_CHANGED'; end if;
 execute 'select world_v2.verify_continuous_epoch_start_receipt($1,$2,$3,$4,$5)'
 into exact_start using p_world,p_ref,p_epoch,p_binding,p_receipt;
 if exact_start is not true then raise exception 'CONTINUOUS_EPOCH_REAL_START_REQUIRED' using errcode='42501'; end if;
 insert into world_v2.preopen_epoch_revocation values(p_world,p_epoch,clock_timestamp(),'CONTINUOUS_HANDOFF_'||p_receipt);
end $$;
revoke all on function world_v2.consume_continuous_preopen_epoch_predecessor(text,text,bigint,text,text) from public;
grant execute on function world_v2.consume_continuous_preopen_epoch_predecessor(text,text,bigint,text,text) to postgres;
revoke all on function world_v2.preopen_epoch_login(name),world_v2.preopen_epoch_time(timestamptz),
 world_v2.preopen_epoch_authority_current(world_v2.preopen_epoch_ticket,boolean,boolean),
 world_v2.register_preopen_epoch(text,text),world_v2.revoke_preopen_epoch(text,text,text),
 world_v2.extend_preopen_epoch_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz,bigint),
 world_v2.read_preopen_epoch_fact(text),world_v2.read_preopen_epoch_current(text) from public;
grant execute on function world_v2.register_preopen_epoch(text,text),world_v2.revoke_preopen_epoch(text,text,text) to world_v2_preopen_release;
grant execute on function world_v2.extend_preopen_epoch_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz,bigint) to world_v2_preopen_writer;
grant execute on function world_v2.read_preopen_epoch_fact(text) to world_v2_preopen_fact;
grant execute on function world_v2.read_preopen_epoch_current(text) to world_v2_preopen_state;
reset role;
revoke create on schema world_v2 from world_v2_preopen_epoch_owner;
set local role world_v2_epoch_bootstrap;
revoke world_v2_preopen_epoch_owner from session_user;
reset role;
revoke world_v2_epoch_bootstrap from session_user;
drop role world_v2_epoch_bootstrap;
do $verify$
begin
 if exists(select from pg_auth_members where roleid='world_v2_preopen_epoch_owner'::regrole or member='world_v2_preopen_epoch_owner'::regrole) then raise exception 'PREOPEN_EPOCH_OWNER_MEMBERSHIP'; end if;
 if exists (select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid in ('world_v2.preopen_epoch_registration'::regclass,'world_v2.preopen_epoch_revocation'::regclass,'world_v2.preopen_epoch_lease_fact'::regclass) and a.grantee<>c.relowner) then raise exception 'PREOPEN_EPOCH_RAW_HISTORY_ACL'; end if;
 if exists (select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid='world_v2.preopen_epoch_ticket'::regclass and a.grantee not in (c.relowner,'world_v2_preopen_epoch_owner'::regrole)) then raise exception 'PREOPEN_EPOCH_RAW_PERMIT_ACL'; end if;
end $verify$;
commit;
