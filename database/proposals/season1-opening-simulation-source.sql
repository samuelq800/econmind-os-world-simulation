-- Review candidate. Install only through the companion protected release chain.
-- Requires the existing private admission owner/registrar. No login or runtime grant.
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'world_v2_admission_owner'
                 and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
     or exists (select 1 from pg_auth_members where roleid = 'world_v2_admission_owner'::regrole) then
    raise exception 'SEASON1_SIMULATION_UNSAFE_DEFINER';
  end if;
end;
$$;

-- Durable release registry. Only the existing protected registrar may register
-- a verified signature or revoke it. The write function holds a SHARE lock.
create table world_v2.season1_simulation_permit (
  reference text primary key check (reference ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  canonical_authorization text not null check (octet_length(canonical_authorization) between 1 and 16384),
  signature_base64url text not null check (signature_base64url ~ '^[A-Za-z0-9_-]{86}$'),
  revoked_at timestamptz
);

-- Immutable H0 source attachment to the one canonical seed. The attachment is
-- consumed by the selected World's official publication preflight. It contains
-- simulation inputs only and is never interpreted as a ledger or seat grant.
create table world_v2.opening_seed_simulation_source (
  world_id text primary key check (world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'),
  seed_fingerprint text not null,
  authorization_reference text not null references world_v2.season1_simulation_permit(reference),
  rows_jsonl text not null check (octet_length(rows_jsonl) = 2255861),
  foreign key (world_id, seed_fingerprint) references world_v2.opening_seed(world_id, seed_fingerprint),
  check (encode(sha256(convert_to(rows_jsonl, 'UTF8')), 'hex') =
         '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee')
);
create trigger opening_simulation_immutable before update or delete on world_v2.opening_seed_simulation_source
for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger opening_simulation_no_truncate before truncate on world_v2.opening_seed_simulation_source
for each statement execute function world_v2.reject_authoritative_history_mutation();

alter table world_v2.season1_simulation_permit owner to world_v2_admission_owner;
alter table world_v2.opening_seed_simulation_source owner to world_v2_admission_owner;
alter table world_v2.season1_simulation_permit enable row level security;
alter table world_v2.season1_simulation_permit force row level security;
alter table world_v2.opening_seed_simulation_source enable row level security;
alter table world_v2.opening_seed_simulation_source force row level security;
revoke all on world_v2.season1_simulation_permit, world_v2.opening_seed_simulation_source from public;
grant select(reference, revoked_at), insert(reference, canonical_authorization, signature_base64url),
  update(revoked_at) on world_v2.season1_simulation_permit to world_v2_admission_release;
create policy simulation_definer_registry on world_v2.season1_simulation_permit to world_v2_admission_owner
using (true) with check (true);
create policy simulation_registrar_lookup on world_v2.season1_simulation_permit for select to world_v2_admission_release using (true);
create policy simulation_registrar_append on world_v2.season1_simulation_permit for insert to world_v2_admission_release with check (revoked_at is null);
create policy simulation_registrar_revoke on world_v2.season1_simulation_permit for update to world_v2_admission_release
using (revoked_at is null) with check (revoked_at is not null);
create policy simulation_definer_read on world_v2.opening_seed_simulation_source for select to world_v2_admission_owner using (true);
create policy simulation_definer_insert on world_v2.opening_seed_simulation_source for insert to world_v2_admission_owner with check (true);

-- Server-observed, restart-stable database identity. The controlled release
-- binds this independently observed fingerprint to the approved project/node.
create function world_v2.season1_simulation_target_sha256() returns text
language sql stable set search_path = pg_catalog as $$
  select encode(sha256(convert_to(jsonb_build_array(system_identifier::text, current_database(),
    (select oid::text from pg_database where datname = current_database()))::text, 'UTF8')), 'hex')
  from pg_control_system() where not pg_is_in_recovery() and inet_server_addr() is not null
$$;

create function world_v2.season1_simulation_caller_allowed(role_name text) returns boolean
language sql stable set search_path = pg_catalog as $$
  select current_setting('role') = 'none' and session_user::text = role_name and exists (
    select 1 from pg_roles r where r.rolname = session_user and r.rolcanlogin
      and not (r.rolsuper or r.rolbypassrls or r.rolcreatedb or r.rolcreaterole or r.rolreplication))
    and not exists (select 1 from pg_roles r where r.rolname in (
      'anon', 'authenticated', 'service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin',
      'world_v2_api_reader', 'world_v2_api_login', 'world_v2_admission_owner', 'world_v2_admission_release')
      and pg_has_role(session_user, r.oid, 'MEMBER'))
$$;

create function world_v2.season1_simulation_permit_for_caller(p_reference text)
returns world_v2.season1_simulation_permit language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.season1_simulation_permit; a jsonb; observed_target text;
begin
  select * into p from world_v2.season1_simulation_permit where reference = p_reference for share;
  if not found or p.revoked_at is not null then raise exception 'SEASON1_SIMULATION_PERMIT_REQUIRED' using errcode = '42501'; end if;
  a := p.canonical_authorization::jsonb;
  observed_target := world_v2.season1_simulation_target_sha256();
  if a->>'schemaVersion' is distinct from 'season1-simulation-import-authorization-v1'
     or a->>'purpose' is distinct from 'IMPORT_SEASON1_SIMULATION_SOURCE_ONLY'
     or a->>'reference' is distinct from p.reference
     or a->>'worldId' is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
     or a->>'seedId' is distinct from 'SEED_POSTWAR_GCU_OPENING_20261029_V1'
     or a->>'seedFingerprint' is distinct from 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
     or a->>'conversionManifestSha256' is distinct from '06dbb3b13868528689be1a1918b68fd5f51eacb85697c204cfbb9eea522219b4'
     or a->>'dataSha256' is distinct from '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee'
     or coalesce(a->>'releaseManifestSha256', '') !~ '^[0-9a-f]{64}$'
     or observed_target is null or a->>'targetSha256' is distinct from observed_target
     or world_v2.season1_simulation_caller_allowed(a->>'publisherRole') is distinct from true
     or coalesce(a->>'readerRole', '') in ('', a->>'publisherRole')
     or a->>'issuedAtReal' is null or a->>'expiresAtReal' is null
     or clock_timestamp() < (a->>'issuedAtReal')::timestamptz
     or clock_timestamp() >= (a->>'expiresAtReal')::timestamptz then
    raise exception 'SEASON1_SIMULATION_PERMIT_BINDING_DENIED' using errcode = '42501';
  end if;
  return p;
end;
$$;

create function world_v2.read_season1_simulation_permit(p_reference text)
returns table (canonical_authorization text, signature_base64url text)
language sql security definer set search_path = pg_catalog as $$
  select p.canonical_authorization, p.signature_base64url
  from world_v2.season1_simulation_permit_for_caller(p_reference) p
$$;

create function world_v2.import_season1_simulation_source(p_reference text, p_authorization_sha256 text, p_rows text)
returns text language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.season1_simulation_permit; a jsonb; existing_reference text;
begin
  p := world_v2.season1_simulation_permit_for_caller(p_reference);
  a := p.canonical_authorization::jsonb;
  if p_authorization_sha256 is distinct from encode(sha256(convert_to(p.canonical_authorization, 'UTF8')), 'hex')
     or octet_length(p_rows) is distinct from 2255861
     or encode(sha256(convert_to(p_rows, 'UTF8')), 'hex') is distinct from a->>'dataSha256' then
    raise exception 'SEASON1_SIMULATION_SOURCE_MISMATCH' using errcode = '23514';
  end if;
  -- The existing private admission owner has the same H0 lock capability.
  perform 1 from world_v2.world_head where world_id = a->>'worldId' for update;
  if not found then raise exception 'SEASON1_SIMULATION_WORLD_REQUIRED' using errcode = '55000'; end if;
  select authorization_reference into existing_reference from world_v2.opening_seed_simulation_source
    where world_id = a->>'worldId';
  if found then
    if existing_reference is distinct from p_reference then raise exception 'SEASON1_SIMULATION_IMPORT_CONFLICT' using errcode = '23514'; end if;
    return 'ALREADY_IMPORTED';
  end if;
  if not exists (select 1 from world_v2.world_head where world_id = a->>'worldId' and world_version = 0 and event_sequence = 0)
     or exists (select 1 from world_v2.runtime_opening_admission where world_id = a->>'worldId')
     or exists (select 1 from world_v2.authoritative_event where world_id = a->>'worldId')
     or not exists (select 1 from world_v2.opening_seed where world_id = a->>'worldId'
         and seed_id = a->>'seedId' and seed_fingerprint = a->>'seedFingerprint'
         and 'sha256:' || encode(sha256(convert_to(E'SHA-256\n' || canonical_payload, 'UTF8')), 'hex') = seed_fingerprint) then
    raise exception 'SEASON1_SIMULATION_EXACT_UNADMITTED_H0_REQUIRED' using errcode = '55000';
  end if;
  -- Recheck the database wall clock after the head lock and at the write boundary.
  p := world_v2.season1_simulation_permit_for_caller(p_reference);
  insert into world_v2.opening_seed_simulation_source values (a->>'worldId', a->>'seedFingerprint', p_reference, p_rows);
  perform world_v2.season1_simulation_permit_for_caller(p_reference);
  return 'IMPORTED';
end;
$$;

-- Only the separately registered read-only identity can request evidence. The
-- keys and hashes are derived from stored bytes and the read is one snapshot.
create function world_v2.read_season1_simulation_source(p_world text)
returns table (release_manifest_sha256 text, target_sha256 text, conversion_manifest_sha256 text,
  data_sha256 text, seed_fingerprint text, world_version text, event_sequence text, admitted boolean,
  records jsonb)
language plpgsql security definer set search_path = pg_catalog as $$
declare a jsonb; payload text; observed_target text;
begin
  if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
     or current_setting('transaction_read_only') <> 'on' then
    raise exception 'SEASON1_SIMULATION_READBACK_SCOPE_DENIED' using errcode = '42501';
  end if;
  select p.canonical_authorization::jsonb, s.rows_jsonl into a, payload
  from world_v2.opening_seed_simulation_source s
  join world_v2.season1_simulation_permit p on p.reference = s.authorization_reference
  where s.world_id = p_world and p.revoked_at is null;
  observed_target := world_v2.season1_simulation_target_sha256();
  if a is null or observed_target is null or a->>'targetSha256' is distinct from observed_target
     or a->>'readerRole' = a->>'publisherRole'
     or world_v2.season1_simulation_caller_allowed(a->>'readerRole') is distinct from true
     or has_function_privilege(session_user, 'world_v2.import_season1_simulation_source(text,text,text)', 'EXECUTE')
     or has_schema_privilege(session_user, 'world_v2', 'CREATE')
     or exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'world_v2' and c.relkind in ('r','p') and
         (has_table_privilege(session_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')
          or has_any_column_privilege(session_user, c.oid, 'INSERT,UPDATE'))) then
    raise exception 'SEASON1_SIMULATION_READBACK_UNAVAILABLE' using errcode = '42501';
  end if;
  return query select a->>'releaseManifestSha256', observed_target, a->>'conversionManifestSha256',
    encode(sha256(convert_to(payload, 'UTF8')), 'hex'), a->>'seedFingerprint',
    h.world_version::text, h.event_sequence::text,
    exists (select 1 from world_v2.runtime_opening_admission r where r.world_id = p_world),
    (select jsonb_agg(jsonb_build_array(line::json->>'recordId',
            encode(sha256(convert_to(line, 'UTF8')), 'hex')) order by ordinal)
       from string_to_table(left(payload, -1), E'\n') with ordinality as lines(line, ordinal))
    from world_v2.world_head h where h.world_id = p_world;
end;
$$;

-- Guard the existing SQL publication path as well as the Worker's readback.
-- Use the same permit lock as import to serialize against revocation.
create function world_v2.require_season1_simulation_for_admission()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  perform 1 from world_v2.opening_seed_simulation_source s
  join world_v2.season1_simulation_permit p on p.reference = s.authorization_reference
  where s.world_id = new.world_id and s.seed_fingerprint = new.seed_fingerprint
    and p.revoked_at is null
    and p.canonical_authorization::jsonb->>'targetSha256' = world_v2.season1_simulation_target_sha256()
  for share of p;
  if not found then raise exception 'SEASON1_SIMULATION_SOURCE_REQUIRED_FOR_ADMISSION' using errcode = '55000'; end if;
  return new;
end;
$$;
alter function world_v2.require_season1_simulation_for_admission() owner to world_v2_admission_owner;
revoke all on function world_v2.require_season1_simulation_for_admission() from public;
create trigger runtime_admission_requires_season1_simulation
before insert on world_v2.runtime_opening_admission for each row
when (new.world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1')
execute function world_v2.require_season1_simulation_for_admission();

alter function world_v2.read_season1_simulation_source(text) owner to world_v2_admission_owner;
alter function world_v2.read_season1_simulation_permit(text) owner to world_v2_admission_owner;
alter function world_v2.import_season1_simulation_source(text,text,text) owner to world_v2_admission_owner;
alter function world_v2.season1_simulation_permit_for_caller(text) owner to world_v2_admission_owner;
revoke all on function world_v2.read_season1_simulation_source(text), world_v2.read_season1_simulation_permit(text),
  world_v2.import_season1_simulation_source(text,text,text), world_v2.season1_simulation_permit_for_caller(text),
  world_v2.season1_simulation_target_sha256(), world_v2.season1_simulation_caller_allowed(text) from public;
grant execute on function world_v2.season1_simulation_target_sha256(), world_v2.season1_simulation_caller_allowed(text)
  to world_v2_admission_owner;
commit;
