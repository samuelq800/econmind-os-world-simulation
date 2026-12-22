-- Review candidate after the Season 1 source-only import AND independently verified admission/capacity publication. No login, secret,
-- ticket, installation hook, admission or modification of the release ledger.
begin;
set local search_path = pg_catalog, pg_temp;
select pg_advisory_xact_lock(hashtext('econmind.world-v2.registered-node-schema'));

-- Fail on an existing principal. Only a separate protected enrollment may
-- enable LOGIN and allocate SCRAM secrets for the four non-owner roles.
-- PG17 CREATEROLE need not be a superuser. Leave no path to SET ROLE
-- into the definer after installation.
set local createrole_self_grant = '';
create role world_v2_preopen_bootstrap nologin noinherit createrole;
grant world_v2_preopen_bootstrap to session_user with set true, inherit false, admin false;
set local role world_v2_preopen_bootstrap;
create role world_v2_preopen_owner nologin noinherit;
grant world_v2_preopen_owner to session_user with set true, inherit false, admin false;
reset role;
create role world_v2_preopen_release nologin noinherit;
create role world_v2_preopen_writer nologin noinherit;
create role world_v2_preopen_fact nologin noinherit;
create role world_v2_preopen_state nologin noinherit;
alter role world_v2_preopen_fact set default_transaction_read_only = on;
alter role world_v2_preopen_state set default_transaction_read_only = on;
grant usage on schema world_v2 to world_v2_preopen_owner, world_v2_preopen_release,
  world_v2_preopen_writer, world_v2_preopen_fact, world_v2_preopen_state;
grant create on schema world_v2 to world_v2_preopen_owner;
grant select, insert, update(renewed_at_real, lease_expires_at_real)
  on world_v2.world_writer_lease to world_v2_preopen_owner;
grant select, update(world_version) on world_v2.world_head to world_v2_preopen_owner;
grant execute on function world_v2.assert_world_writer_commit_guard(text,text,bigint,bigint,timestamptz),
  world_v2.reject_authoritative_history_mutation() to world_v2_preopen_owner;

-- The production installer is CREATEROLE/BYPASSRLS but NOT superuser.
-- Its existing table-owner membership grants ADMIN, not SET or INHERIT.
-- Take a separate transaction-local grant as postgres, create narrow routines
-- as the original table owners, and remove only that new edge. Any unexpected
-- baseline, pre-existing CREATE grant, or ACL drift aborts the full install.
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
grant create on schema world_v2 to world_v2_admission_owner,world_v2_finance_budget_source_owner;
grant world_v2_admission_owner,world_v2_finance_budget_source_owner to postgres
  with admin false, inherit false, set true granted by postgres;

set local role world_v2_admission_owner;
-- Only the admission owner can acquire FOR SHARE without widening table ACLs.
-- Its existing revocation RPC locks the same immutable permit FOR UPDATE.
create function world_v2.preopen_admission_scope(p_world text,p_ref text,p_lock boolean)
returns boolean language plpgsql security definer
set search_path=pg_catalog,pg_temp as $admission$
declare
  a world_v2.runtime_opening_admission;
  permit_id text;
begin
  if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
    or (p_ref ~ '^ADMISSION_[A-F0-9]{64}$') is not true or p_lock is null
    or (p_lock and current_setting('transaction_read_only') <> 'off')
  then return false; end if;
  select * into a from world_v2.runtime_opening_admission
    where world_id=p_world and admission_ref=p_ref
      and seed_id='SEED_POSTWAR_GCU_OPENING_20261029_V1'
      and seed_fingerprint='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
  if not found then return false; end if;
  if p_lock then
    select q.authorization_id into permit_id from world_v2.runtime_admission_publication_permit q
      where 'ADMISSION_'||upper(q.authorization_sha256)=p_ref
        and (q.world_id,q.seed_id,q.seed_fingerprint,q.model_version,q.replay_binding)=
            (a.world_id,a.seed_id,a.seed_fingerprint,a.model_version,a.replay_binding)
        and a.admitted_at_real>=q.valid_from and a.admitted_at_real<q.valid_until for share;
  else
    select q.authorization_id into permit_id from world_v2.runtime_admission_publication_permit q
      where 'ADMISSION_'||upper(q.authorization_sha256)=p_ref
        and (q.world_id,q.seed_id,q.seed_fingerprint,q.model_version,q.replay_binding)=
            (a.world_id,a.seed_id,a.seed_fingerprint,a.model_version,a.replay_binding)
        and a.admitted_at_real>=q.valid_from and a.admitted_at_real<q.valid_until;
  end if;
  return permit_id is not null and not exists (
     select from world_v2.runtime_admission_publication_revocation r where r.authorization_id=permit_id);
end $admission$;
revoke all on function world_v2.preopen_admission_scope(text,text,boolean) from public;
grant execute on function world_v2.preopen_admission_scope(text,text,boolean) to world_v2_preopen_owner;
reset role;

set local role world_v2_finance_budget_source_owner;
-- Only the existing capacity owner takes these locks; its revocation RPC
-- locks the same original row FOR UPDATE. Stable country order is deliberate.
create function world_v2.preopen_capacity_scope(p_world text,p_ref text,p_digest text,p_lock boolean)
returns boolean language plpgsql security definer
set search_path=pg_catalog,pg_temp as $capacity$
declare matches boolean;
begin
  if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
    or (p_ref ~ '^ADMISSION_[A-F0-9]{64}$') is not true
    or (p_digest ~ '^[a-f0-9]{64}$') is not true or p_lock is null
    or (p_lock and current_setting('transaction_read_only') <> 'off')
  then return false; end if;
  if p_lock then
    perform 1 from world_v2.finance_budget_capacity_original x
      where x.world_id=p_world order by x.country_id for share;
  end if;
  if exists (select from world_v2.finance_budget_capacity_revocation r
    join world_v2.finance_budget_capacity_original c using(capacity_ref) where c.world_id=p_world)
  then return false; end if;
  select count(*)=70 and count(distinct c.country_id)=70
    and bool_and(c.country_id in (select 'COUNTRY_'||lpad(i::text,2,'0') from generate_series(1,70) as i))
    and bool_and(c.admission_ref=p_ref and c.seed_fingerprint='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a')
    and encode(sha256(convert_to(jsonb_agg(jsonb_build_array(c.country_id,c.source_sha256) order by c.country_id)::text,'UTF8')),'hex')=p_digest
    into matches from world_v2.finance_budget_capacity_original c where c.world_id=p_world;
  return matches is true;
end $capacity$;
revoke all on function world_v2.preopen_capacity_scope(text,text,text,boolean) from public;
grant execute on function world_v2.preopen_capacity_scope(text,text,text,boolean) to world_v2_preopen_owner;
reset role;

revoke world_v2_admission_owner,world_v2_finance_budget_source_owner from postgres granted by postgres;
revoke create on schema world_v2 from world_v2_admission_owner,world_v2_finance_budget_source_owner;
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
      and (acl.grantee not in (p.proowner,'world_v2_preopen_owner'::regrole)
        or (acl.grantee='world_v2_preopen_owner'::regrole and acl.is_grantable)))
    or not has_function_privilege('world_v2_preopen_owner','world_v2.preopen_admission_scope(text,text,boolean)','EXECUTE')
    or not has_function_privilege('world_v2_preopen_owner','world_v2.preopen_capacity_scope(text,text,text,boolean)','EXECUTE')
  then raise exception 'PREOPEN_SCOPE_FUNCTION_ACL'; end if;
end $owner_restored$;

-- No principal above can issue, edit or replace this decision. The protected
-- publisher records an independent original-batch readback and host attestation.
create table world_v2.preopen_ticket (
  world_id text primary key check (world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'),
  registration_ref text unique not null check (registration_ref ~ '^[A-Z][A-Z0-9_-]{0,255}$'),
  holder_id text not null check (holder_id ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  batch_id text not null check (batch_id ~ '^DUALADMIN_[A-F0-9]{64}$'),
  admission_ref text not null check (admission_ref ~ '^ADMISSION_[A-F0-9]{64}$'),
  capacity_binding_sha256 text not null check (capacity_binding_sha256 ~ '^[a-f0-9]{64}$'),
  target_sha256 text not null check (target_sha256 ~ '^[a-f0-9]{64}$'),
  release_sha256 text not null check (release_sha256 ~ '^[a-f0-9]{64}$'),
  witness_sha256 text not null check (witness_sha256 ~ '^[a-f0-9]{64}$'),
  instance_sha256 text not null check (instance_sha256 ~ '^[a-f0-9]{64}$'),
  login_oid oid not null, session_pid integer not null check (session_pid > 0),
  server_start timestamptz not null, backend_start timestamptz not null,
  revision bigint not null check (revision >= 0),
  ttl_ms integer not null check (ttl_ms between 1000 and 86400000),
  valid_from timestamptz not null, valid_until timestamptz not null,
  check (isfinite(valid_from) and isfinite(valid_until) and valid_from < valid_until)
);
revoke all on world_v2.preopen_ticket from public;
grant select on world_v2.preopen_ticket to world_v2_preopen_owner;
create trigger preopen_ticket_immutable before update or delete or truncate
  on world_v2.preopen_ticket for each statement
  execute function world_v2.reject_authoritative_history_mutation();

-- Publisher-owned predicate only. The custodian gets no monitoring, seed,
-- source, role administration, BYPASSRLS or admission privileges. The publisher
-- must be able to see all source and admission rows and backend_start.
create function world_v2.preopen_scope_current(p_world text, p_verify_rows boolean)
returns boolean language plpgsql security definer
set search_path = pg_catalog, pg_temp set row_security = off as $$
declare
  t world_v2.preopen_ticket;
  source_row world_v2.opening_seed_simulation_source;
  matches boolean;
begin
  select * into strict t from world_v2.preopen_ticket where world_id = p_world;
  if pg_is_in_recovery() or t.server_start <> pg_postmaster_start_time()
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
revoke all on function world_v2.preopen_scope_current(text,boolean) from public;
grant execute on function world_v2.preopen_scope_current(text,boolean) to world_v2_preopen_owner;

set local role world_v2_preopen_owner;
create table world_v2.preopen_registration (
  world_id text primary key, registration_ref text unique not null,
  binding bytea not null check (octet_length(binding) = 32),
  revoked_at timestamptz, reason_ref text,
  check ((revoked_at is null) = (reason_ref is null)),
  unique (world_id, registration_ref, binding)
);
create table world_v2.preopen_lease_fact (
  world_id text not null, ordinal bigint not null check (ordinal > 0),
  registration_ref text not null, revision bigint not null, binding bytea not null,
  holder_id text not null, fencing_token bigint not null check (fencing_token = 1),
  acquired_at_real timestamptz not null, renewed_at_real timestamptz not null,
  lease_expires_at_real timestamptz not null,
  written_in xid8 not null default pg_current_xact_id(),
  primary key (world_id, ordinal), unique (world_id, written_in),
  foreign key (world_id, registration_ref, binding)
    references world_v2.preopen_registration(world_id, registration_ref, binding),
  check ((ordinal = 1) = (acquired_at_real = renewed_at_real)
    and acquired_at_real <= renewed_at_real and renewed_at_real < lease_expires_at_real)
);
revoke all on world_v2.preopen_registration, world_v2.preopen_lease_fact from public;
create trigger preopen_fact_immutable before update or delete or truncate
  on world_v2.preopen_lease_fact for each statement
  execute function world_v2.reject_authoritative_history_mutation();

-- Callable only within the PREOPEN owner-definer routines. For write
-- calls the two original owners acquire and retain their own row locks through
-- transaction commit; the observer path is all read-only/no-lock. No caller
-- obtains a direct privilege on an authority table or a table-owner role.
create function world_v2.preopen_authority_current(
    p_ticket world_v2.preopen_ticket, p_verify_rows boolean, p_lock boolean)
returns boolean language plpgsql
set search_path=pg_catalog,pg_temp as $scope$
begin
  if world_v2.preopen_admission_scope(p_ticket.world_id,p_ticket.admission_ref,p_lock) is not true
    or world_v2.preopen_capacity_scope(p_ticket.world_id,p_ticket.admission_ref,p_ticket.capacity_binding_sha256,p_lock) is not true
    then return false; end if;
  return world_v2.preopen_scope_current(p_ticket.world_id,p_verify_rows);
end $scope$;
revoke all on function world_v2.preopen_authority_current(world_v2.preopen_ticket,boolean,boolean) from public;

create function world_v2.preopen_login(expected name)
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

-- The first issue consumes the protected ticket once. There is no reacquire,
-- retry, takeover, clock or command path. Registration and ordinal 1 are atomic.
create function world_v2.register_preopen(p_world text, p_ref text)
returns void language plpgsql security definer
set search_path = pg_catalog, pg_temp set timezone = 'UTC' set datestyle = 'ISO, YMD' as $$
declare
  t world_v2.preopen_ticket;
  digest bytea;
  observed timestamptz;
  deadline timestamptz;
begin
  perform world_v2.preopen_login('world_v2_preopen_release');
  select * into strict t from world_v2.preopen_ticket
    where world_id = p_world and registration_ref = p_ref;
  digest := sha256(convert_to(to_jsonb(t)::text,'UTF8'));
  insert into world_v2.preopen_registration(world_id,registration_ref,binding)
    values (p_world,p_ref,digest);
  perform 1 from world_v2.world_writer_lease where world_id = p_world for update;
  if found then raise exception 'PREOPEN_PRIOR_LINEAGE' using errcode = '55000'; end if;
  perform 1 from world_v2.world_head where world_id = p_world
    and world_version = 0 and event_sequence = 0 for update;
  if not found or world_v2.preopen_authority_current(t,true,true) is not true then
    raise exception 'PREOPEN_OPENING_REQUIRED' using errcode = '55000';
  end if;
  observed := date_trunc('milliseconds',clock_timestamp());
  deadline := observed + t.ttl_ms * interval '1 millisecond';
  if observed < t.valid_from or deadline > t.valid_until then
    raise exception 'PREOPEN_OUTSIDE_WINDOW' using errcode = '55000'; end if;
  insert into world_v2.world_writer_lease
    (world_id,holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)
    values (p_world,t.holder_id,1,observed,observed,deadline);
  insert into world_v2.preopen_lease_fact
    (world_id,ordinal,registration_ref,revision,binding,holder_id,fencing_token,
     acquired_at_real,renewed_at_real,lease_expires_at_real)
    values (p_world,1,p_ref,t.revision,digest,t.holder_id,1,observed,observed,deadline);
end $$;

create function world_v2.revoke_preopen(p_world text, p_ref text, p_reason text)
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform world_v2.preopen_login('world_v2_preopen_release');
  update world_v2.preopen_registration set revoked_at = clock_timestamp(), reason_ref = p_reason
    where world_id = p_world and registration_ref = p_ref and revoked_at is null
      and length(btrim(p_reason)) between 1 and 256;
  if not found then raise exception 'PREOPEN_ACTIVE_SCOPE_REQUIRED' using errcode = '55000'; end if;
end $$;

-- This private lock is shared with revocation. The immutable ticket fixes the
-- control revision. The only possible transition is CLOSED/HOLD -> revoked.
create function world_v2.lock_preopen_renewal_authority(p_world text)
returns world_v2.preopen_ticket language plpgsql
set search_path = pg_catalog, pg_temp set timezone = 'UTC' set datestyle = 'ISO, YMD' as $$
declare
  r world_v2.preopen_registration;
  t world_v2.preopen_ticket;
begin
  perform world_v2.preopen_login('world_v2_preopen_writer');
  select * into strict r from world_v2.preopen_registration where world_id = p_world for update;
  select * into strict t from world_v2.preopen_ticket where world_id = p_world;
  if (r.revoked_at is null and t.registration_ref = r.registration_ref
      and t.login_oid = (select oid from pg_roles where rolname = session_user)
      and t.session_pid = pg_backend_pid() and t.server_start = pg_postmaster_start_time()
      and r.binding = sha256(convert_to(to_jsonb(t)::text,'UTF8'))) is not true then
    raise exception 'PREOPEN_CURRENT_AUTHORITY_REQUIRED' using errcode = '42501';
  end if;
  return t;
end $$;

create function world_v2.extend_preopen_held(
  p_world text, p_holder text, p_registration text, p_revision bigint,
  p_next bigint, p_acquired timestamptz, p_renewed timestamptz, p_expiry timestamptz
) returns void language plpgsql security definer
set search_path = pg_catalog, pg_temp set timezone = 'UTC' set datestyle = 'ISO, YMD' as $$
declare
  a world_v2.preopen_ticket;
  digest bytea;
  h record;
  prior record;
  appended record;
  held world_v2.world_writer_lease%rowtype;
  observed timestamptz;
  deadline timestamptz;
begin
  if current_setting('transaction_isolation') <> 'read committed'
     or (p_next >= 2 and p_revision >= 0) is not true then
    raise exception 'HELD_LEASE_INPUT_REQUIRED' using errcode = '22023';
  end if;

  select * into strict a from world_v2.lock_preopen_renewal_authority(p_world);
  if (a.holder_id = p_holder and a.registration_ref = p_registration
      and a.revision = p_revision) is not true then
    raise exception 'PREOPEN_CURRENT_AUTHORITY_REQUIRED' using errcode = '42501';
  end if;
  digest := sha256(convert_to(to_jsonb(a)::text,'UTF8'));

  -- Reuse 0005's lock order and fencing guard. Do not call the acquisition
  -- function, which also supports a change of holder after expiry.
  select * into strict h from world_v2.assert_world_writer_commit_guard(
    p_world, p_holder, 1::bigint, 0::bigint, clock_timestamp());
  select * into strict held from world_v2.world_writer_lease where world_id = p_world;
  select * into strict prior from world_v2.preopen_lease_fact
    where world_id = p_world order by ordinal desc limit 1;

  observed := date_trunc('milliseconds', clock_timestamp());
  deadline := observed + a.ttl_ms * interval '1 millisecond';
  if (h.world_version = 0 and h.event_sequence = 0
      and prior.registration_ref = p_registration and prior.revision = p_revision
      and prior.binding = digest and prior.ordinal = p_next - 1
      and prior.holder_id = p_holder and prior.fencing_token = 1
      and (prior.ordinal = 1) = (p_acquired = p_renewed)
      and (prior.acquired_at_real, prior.renewed_at_real, prior.lease_expires_at_real)
          = (p_acquired, p_renewed, p_expiry)
      and (held.acquired_at_real, held.renewed_at_real, held.lease_expires_at_real)
          = (p_acquired, p_renewed, p_expiry)
      and p_acquired = date_trunc('milliseconds', p_acquired)
      and p_renewed = date_trunc('milliseconds', p_renewed)
      and p_expiry = date_trunc('milliseconds', p_expiry)
      and a.valid_from <= p_acquired and observed > p_renewed
      and observed < p_expiry and deadline > p_expiry and deadline <= a.valid_until
      and world_v2.preopen_authority_current(a,false,true)) is not true then
    raise exception 'PREOPEN_EXACT_PREDECESSOR_REQUIRED' using errcode = '55000';
  end if;

  update world_v2.world_writer_lease
     set renewed_at_real = observed, lease_expires_at_real = deadline
   where world_id = p_world and holder_id = p_holder and fencing_token = 1
     and acquired_at_real = p_acquired and renewed_at_real = p_renewed
     and lease_expires_at_real = p_expiry and lease_expires_at_real > clock_timestamp()
   returning * into strict held;
  insert into world_v2.preopen_lease_fact
    (world_id, ordinal, registration_ref, revision, binding, holder_id, fencing_token,
     acquired_at_real, renewed_at_real, lease_expires_at_real)
  values
    (p_world, p_next, p_registration, p_revision, digest, held.holder_id,
     held.fencing_token, held.acquired_at_real, held.renewed_at_real, held.lease_expires_at_real)
  returning * into strict appended;
  if (appended.world_id, appended.ordinal, appended.registration_ref, appended.revision,
      appended.binding, appended.holder_id, appended.fencing_token, appended.acquired_at_real,
      appended.renewed_at_real, appended.lease_expires_at_real) is distinct from
     (p_world, p_next, p_registration, p_revision, digest, p_holder, 1::bigint, p_acquired,
      observed, deadline) then
    raise exception 'PREOPEN_FACT_MISMATCH' using errcode = '55000';
  end if;
end;
$$;

-- Readers have disjoint entry points. Return exact timestamptz values as UTC
-- strings so a JS Date cannot silently round a mismatched predecessor.
create function world_v2.preopen_time(p_at timestamptz)
returns text language sql stable strict set search_path = pg_catalog, pg_temp as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  where isfinite(p_at) and date_trunc('milliseconds',p_at) = p_at
$$;

create function world_v2.read_preopen_fact(p_world text)
returns table (registration_ref text, revision text, ordinal text, holder_id text,
  fencing_token text, acquired text, renewed text, expiry text)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform world_v2.preopen_login('world_v2_preopen_fact');
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'PREOPEN_READ_ONLY_REQUIRED' using errcode = '42501'; end if;
  return query select f.registration_ref, f.revision::text, f.ordinal::text, f.holder_id,
    f.fencing_token::text, world_v2.preopen_time(f.acquired_at_real),
    world_v2.preopen_time(f.renewed_at_real), world_v2.preopen_time(f.lease_expires_at_real)
    from world_v2.preopen_lease_fact f where f.world_id = p_world order by f.ordinal desc limit 1;
end $$;

create function world_v2.read_preopen_current(p_world text)
returns table (registration_ref text, revision text, revoked boolean, observed text,
  holder_id text, fencing_token text, acquired text, renewed text, expiry text)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform world_v2.preopen_login('world_v2_preopen_state');
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'PREOPEN_READ_ONLY_REQUIRED' using errcode = '42501'; end if;
  return query select r.registration_ref, t.revision::text,
    r.revoked_at is not null or h.world_version <> 0 or h.event_sequence <> 0
      or t.valid_until <= clock_timestamp() or t.valid_from > clock_timestamp()
      or world_v2.preopen_authority_current(t,false,false) is not true,
    world_v2.preopen_time(date_trunc('milliseconds',clock_timestamp())),
    l.holder_id, l.fencing_token::text, world_v2.preopen_time(l.acquired_at_real),
    world_v2.preopen_time(l.renewed_at_real), world_v2.preopen_time(l.lease_expires_at_real)
    from world_v2.world_writer_lease l join world_v2.world_head h using (world_id)
    join world_v2.preopen_registration r using (world_id)
    join world_v2.preopen_ticket t on t.world_id = r.world_id and t.registration_ref = r.registration_ref
    where l.world_id = p_world;
end $$;

revoke all on function world_v2.preopen_login(name), world_v2.preopen_time(timestamptz),
  world_v2.lock_preopen_renewal_authority(text),
  world_v2.register_preopen(text,text), world_v2.revoke_preopen(text,text,text),
  world_v2.extend_preopen_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz),
  world_v2.read_preopen_fact(text), world_v2.read_preopen_current(text) from public;
grant execute on function world_v2.register_preopen(text,text),
  world_v2.revoke_preopen(text,text,text) to world_v2_preopen_release;
grant execute on function world_v2.extend_preopen_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz)
  to world_v2_preopen_writer;
grant execute on function world_v2.read_preopen_fact(text) to world_v2_preopen_fact;
grant execute on function world_v2.read_preopen_current(text) to world_v2_preopen_state;
reset role;
revoke create on schema world_v2 from world_v2_preopen_owner;
set local role world_v2_preopen_bootstrap;
revoke world_v2_preopen_owner from session_user;
reset role;
revoke world_v2_preopen_bootstrap from session_user;
drop role world_v2_preopen_bootstrap;
do $verify$
begin
  if exists (select from pg_auth_members where roleid = 'world_v2_preopen_owner'::regrole
    or member = 'world_v2_preopen_owner'::regrole) then
    raise exception 'PREOPEN_OWNER_MEMBERSHIP';
  end if;
end $verify$;
commit;
