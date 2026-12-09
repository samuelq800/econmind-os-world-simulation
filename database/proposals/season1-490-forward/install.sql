-- Fresh-install-only forward proposal. The signed OS renderer supplies the outer
-- transaction, binding checks, lock, receipt and release-ledger append.
-- Kept separate from the four frozen proposals. No existing role is reused.
set local createrole_self_grant = '';
create role world_v2_season1_490_bootstrap nologin createrole nosuperuser nobypassrls nocreatedb noreplication noinherit;
grant world_v2_season1_490_bootstrap to session_user with set true, inherit false, admin false;
set local role world_v2_season1_490_bootstrap;
create role world_v2_season1_490_owner nologin nocreaterole nosuperuser nobypassrls nocreatedb noreplication noinherit;
create role world_v2_season1_490_release nologin nocreaterole nosuperuser nobypassrls nocreatedb noreplication noinherit;
grant world_v2_season1_490_owner to session_user with set true, inherit false, admin false;
reset role;

-- Forward revision of runtime-read-binding-storage.sql
-- UNNUMBERED SOURCE-ONLY PROPOSAL. Not registered in the release manifest.
-- No roles/grants/backfill/production action. Existing release chain only.
create table world_v2.runtime_read_seat (
  seat_ref text primary key default ('SEAT_' || upper(replace(pg_catalog.gen_random_uuid()::text, '-', '_')))
    check (seat_ref ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  world_id text not null references world_v2.world_head(world_id)
    check (world_id ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  auth_subject uuid not null,
  country_id text not null check (country_id ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  office_id text not null check (office_id in ('CAPTAIN','FINANCE','CENTRAL_BANK','INDUSTRY','TRADE','SOCIAL')),
  team_id text not null check (team_id ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  authorization_revision text not null check (
    authorization_revision = btrim(authorization_revision)
    and length(authorization_revision) between 1 and 256
  ),
  created_at_real timestamptz not null default current_timestamp,
  unique (world_id, auth_subject, office_id, authorization_revision)
);
comment on table world_v2.runtime_read_seat is
  'Immutable revision-scoped reference derived from current server authorization; not a role assignment, capability, active flag or grant. Existing current authorization and entitlement remain mandatory at every read.';

create function world_v2.validate_runtime_read_seat_insert()
returns trigger language plpgsql security invoker as $$
begin
  if not exists (
    select 1 from world_v2.current_commit_authorization a
    where a.world_id = new.world_id and a.auth_subject = new.auth_subject
      and a.country_id = new.country_id and a.office_id = new.office_id
      and a.team_id = new.team_id and a.authorization_version = new.authorization_revision
      and a.active
  ) or exists (
    select 1 from world_v2.current_commit_authorization a
    where a.world_id = new.world_id and a.auth_subject = new.auth_subject and a.active
      and (a.country_id is distinct from new.country_id
        or a.team_id is distinct from new.team_id
        or a.authorization_version is distinct from new.authorization_revision)
  ) then
    raise exception 'seat reference requires one coherent current membership and the exact Office assignment'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger runtime_read_seat_binds_current_assignment
before insert on world_v2.runtime_read_seat
for each row execute function world_v2.validate_runtime_read_seat_insert();
create trigger runtime_read_seat_is_immutable
before update or delete on world_v2.runtime_read_seat
for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger runtime_read_seat_cannot_truncate
before truncate on world_v2.runtime_read_seat
for each statement execute function world_v2.reject_authoritative_history_mutation();

create table world_v2.runtime_opening_admission (
  world_id text primary key references world_v2.world_head(world_id),
  admission_ref text not null unique default ('ADMISSION_' || upper(replace(pg_catalog.gen_random_uuid()::text, '-', '_')))
    check (admission_ref ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  seed_id text not null references world_v2.opening_seed(seed_id),
  seed_fingerprint text not null check (seed_fingerprint ~ '^sha256:[0-9a-f]{64}$'),
  model_version text not null check (length(model_version) between 1 and 256 and model_version = btrim(model_version)),
  replay_binding text not null check (replay_binding <> ''),
  admitted_at_real timestamptz not null default current_timestamp,
  foreign key (world_id, seed_fingerprint) references world_v2.opening_seed(world_id, seed_fingerprint)
);
comment on table world_v2.runtime_opening_admission is
  'Immutable exact seed/model/replay admission record. INSERT is vetoed until a real independently trusted ADMITTED-result publisher is reviewed and wired through the sole release chain. Seed/bootstrap/source/code approval is never admission.';
create function world_v2.guard_runtime_opening_admission_publication()
returns trigger language plpgsql security invoker as $$
declare opening world_v2.opening_seed%rowtype;
begin
  select * into opening from world_v2.opening_seed where world_id = new.world_id;
  if opening.world_id is null
    or opening.seed_id is distinct from new.seed_id
    or opening.seed_fingerprint is distinct from new.seed_fingerprint
    or opening.replay_binding is distinct from new.replay_binding
    or (opening.replay_binding::jsonb ->> 'modelVersion') is distinct from new.model_version then
    raise exception 'admission must bind exact immutable opening lineage' using errcode = '23514';
  end if;
  -- There is currently no real ADMITTED-result publication entrypoint.
  -- Never remove this veto because an owner selected source or code merged.
  raise exception 'ADMISSION_PUBLICATION_ENTRYPOINT_MISSING' using errcode = '55000';
end;
$$;
create trigger runtime_opening_admission_requires_real_publication
before insert on world_v2.runtime_opening_admission
for each row execute function world_v2.guard_runtime_opening_admission_publication();
create trigger runtime_opening_admission_is_immutable
before update or delete on world_v2.runtime_opening_admission
for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger runtime_opening_admission_cannot_truncate
before truncate on world_v2.runtime_opening_admission
for each statement execute function world_v2.reject_authoritative_history_mutation();

alter table world_v2.runtime_read_seat enable row level security;
alter table world_v2.runtime_read_seat force row level security;
alter table world_v2.runtime_opening_admission enable row level security;
alter table world_v2.runtime_opening_admission force row level security;
revoke all on world_v2.runtime_read_seat, world_v2.runtime_opening_admission from public;
revoke all on function world_v2.validate_runtime_read_seat_insert() from public;
revoke all on function world_v2.guard_runtime_opening_admission_publication() from public;

-- These policies confer no SQL privilege. Later reviewed provisioning must
-- grant separate publisher INSERT/SELECT and runtime-reader SELECT only.
create policy runtime_read_seat_current_subject_select on world_v2.runtime_read_seat
for select to public using (
  current_user not in ('anon','authenticated','service_role','world_v2_api_reader','world_v2_api_login')
  and auth_subject::text = current_setting('request.jwt.claim.sub', true)
  and exists (select 1 from world_v2.current_commit_authorization a
    where a.world_id = runtime_read_seat.world_id and a.auth_subject = runtime_read_seat.auth_subject
      and a.country_id = runtime_read_seat.country_id and a.office_id = runtime_read_seat.office_id
      and a.team_id = runtime_read_seat.team_id and a.authorization_version = runtime_read_seat.authorization_revision and a.active)
  and not exists (select 1 from world_v2.current_commit_authorization a
    where a.world_id = runtime_read_seat.world_id and a.auth_subject = runtime_read_seat.auth_subject and a.active
      and (a.country_id is distinct from runtime_read_seat.country_id or a.team_id is distinct from runtime_read_seat.team_id
        or a.authorization_version is distinct from runtime_read_seat.authorization_revision))
);
create policy runtime_read_seat_current_assignment_insert on world_v2.runtime_read_seat
for insert to public with check (
  current_user not in ('anon','authenticated','service_role','world_v2_api_reader','world_v2_api_login')
  and exists (select 1 from world_v2.current_commit_authorization a
    where a.world_id = runtime_read_seat.world_id and a.auth_subject = runtime_read_seat.auth_subject
      and a.country_id = runtime_read_seat.country_id and a.office_id = runtime_read_seat.office_id
      and a.team_id = runtime_read_seat.team_id and a.authorization_version = runtime_read_seat.authorization_revision and a.active)
);
create policy runtime_opening_admission_current_subject_select on world_v2.runtime_opening_admission
for select to public using (
  current_user not in ('anon','authenticated','service_role','world_v2_api_reader','world_v2_api_login')
  and exists (select 1 from world_v2.runtime_read_seat s
    where s.world_id = runtime_opening_admission.world_id
      and s.auth_subject::text = current_setting('request.jwt.claim.sub', true))
);
-- Intentionally NO INSERT policy for admission: fail closed at RLS and guard.
do $$
declare role_name text;
begin
  foreach role_name in array array['anon','authenticated','service_role','world_v2_api_reader','world_v2_api_login'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on world_v2.runtime_read_seat, world_v2.runtime_opening_admission from %I', role_name);
      execute format('revoke all on function world_v2.validate_runtime_read_seat_insert() from %I', role_name);
      execute format('revoke all on function world_v2.guard_runtime_opening_admission_publication() from %I', role_name);
    end if;
  end loop;
end;
$$;

-- Forward revision of runtime-admission-publication.sql
-- SOURCE-ONLY candidate; NOT in the migration manifest and NOT an installation.
-- The companion main-site-release-chain alone may review/install this artifact,
-- enroll the release registrar, and register previously verified signed permits.
-- No keys, signed records, external-role memberships, LOGINs or World starts.

grant usage, create on schema world_v2 to world_v2_season1_490_owner;
grant usage on schema world_v2 to world_v2_season1_490_release;

-- A permit is a release-installed exact publication decision, not a source DTO.
-- Its signature is checked by the existing PrivateOpeningAdmissionAuthority;
-- only the controlled release registrar may install a verified signed envelope.
create table world_v2.runtime_admission_publication_permit (
  authorization_id text primary key check (authorization_id ~ '^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'),
  authorization_sha256 text not null unique check (authorization_sha256 ~ '^[0-9a-f]{64}$'),
  canonical_authorization text not null check (octet_length(canonical_authorization) between 1 and 16384),
  signature_base64url text not null check (signature_base64url ~ '^[A-Za-z0-9_-]{86}$'),
  world_id text not null references world_v2.world_head(world_id),
  seed_id text not null references world_v2.opening_seed(seed_id),
  seed_fingerprint text not null check (seed_fingerprint ~ '^sha256:[0-9a-f]{64}$'),
  model_version text not null,
  replay_binding text not null,
  source_bundle_sha256 text not null check (source_bundle_sha256 ~ '^[0-9a-f]{64}$'),
  caller_session_role name not null check (caller_session_role::text ~ '^world_v2_opening_admission_[a-z0-9_]+$'),
  valid_from timestamptz not null,
  valid_until timestamptz not null check (valid_until > valid_from),
  registered_at timestamptz not null default clock_timestamp(),
  foreign key (world_id, seed_fingerprint) references world_v2.opening_seed(world_id, seed_fingerprint),
  check (authorization_sha256 = encode(sha256(convert_to(canonical_authorization, 'UTF8')), 'hex'))
);
create table world_v2.runtime_admission_publication_revocation (
  authorization_id text primary key references world_v2.runtime_admission_publication_permit(authorization_id),
  reason_ref text not null check (length(reason_ref) between 1 and 256),
  revoked_at timestamptz not null default clock_timestamp()
);
revoke all on world_v2.runtime_admission_publication_permit, world_v2.runtime_admission_publication_revocation from public;
grant insert on world_v2.runtime_admission_publication_permit, world_v2.runtime_admission_publication_revocation to world_v2_season1_490_release;

create function world_v2.validate_runtime_admission_permit()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare a jsonb;
begin
  if current_user <> 'world_v2_season1_490_release' then
    raise exception 'ADMISSION_RELEASE_REGISTRAR_REQUIRED' using errcode = '42501';
  end if;
  a := new.canonical_authorization::jsonb;
  if jsonb_typeof(a) is distinct from 'object'
    or (select count(*) from jsonb_object_keys(a)) <> 13
    or a->>'schemaVersion' is distinct from 'opening-publication-authorization-v1'
    or a->>'purpose' is distinct from 'AUTHORIZE_OFFICIAL_OPENING_ADMISSION_PUBLICATION'
    or coalesce(a->>'keyId','') = '' or coalesce(a->>'ownerIdentity','') = ''
    or a->>'authorizationId' is distinct from new.authorization_id
    or a->>'worldId' is distinct from new.world_id
    or a->>'seedId' is distinct from new.seed_id
    or a->>'seedFingerprint' is distinct from new.seed_fingerprint
    or a->>'modelVersion' is distinct from new.model_version
    or a->>'replayBinding' is distinct from new.replay_binding
    or a->>'sourceBundleSha256' is distinct from new.source_bundle_sha256
    or (a->>'issuedAtReal')::timestamptz is distinct from new.valid_from
    or (a->>'expiresAtReal')::timestamptz is distinct from new.valid_until then
    raise exception 'ADMISSION_PERMIT_SIGNED_BINDING_MISMATCH' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger runtime_admission_permit_exact before insert on world_v2.runtime_admission_publication_permit
for each row execute function world_v2.validate_runtime_admission_permit();

-- Serialize append-only revocation against an in-flight publication's SHARE
-- lock. PostgreSQL's role setting is permission checked, not an approval GUC.
create function world_v2.validate_runtime_admission_revocation()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if session_user <> 'world_v2_season1_490_release'
    and current_setting('role') <> 'world_v2_season1_490_release' then
    raise exception 'ADMISSION_RELEASE_REGISTRAR_REQUIRED' using errcode = '42501';
  end if;
  perform 1 from world_v2.runtime_admission_publication_permit p
    where p.authorization_id = new.authorization_id for update;
  if not found then raise exception 'ADMISSION_PERMIT_REQUIRED' using errcode = '23503'; end if;
  return new;
end;
$$;
create trigger runtime_admission_revocation_registered before insert on world_v2.runtime_admission_publication_revocation
for each row execute function world_v2.validate_runtime_admission_revocation();
do $$
declare t text;
begin
  foreach t in array array['runtime_admission_publication_permit','runtime_admission_publication_revocation'] loop
    execute format('create trigger %I before update or delete on world_v2.%I for each row execute function world_v2.reject_authoritative_history_mutation()', t || '_immutable', t);
    execute format('create trigger %I before truncate on world_v2.%I for each statement execute function world_v2.reject_authoritative_history_mutation()', t || '_no_truncate', t);
  end loop;
end;
$$;

create function world_v2.runtime_admission_permit_for_caller(p_reference text, p_authorization_sha256 text, p_source_sha256 text)
returns world_v2.runtime_admission_publication_permit language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.runtime_admission_publication_permit%rowtype;
begin
  if current_user <> 'world_v2_season1_490_owner' or current_setting('role') <> 'none'
    or not exists(select 1 from pg_roles r where r.rolname=session_user
      and not r.rolsuper and not r.rolbypassrls and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication)
    or exists(select 1 from pg_roles r where r.rolname in
      ('anon','authenticated','service_role','postgres','supabase_admin','supabase_auth_admin','world_v2_api_reader','world_v2_api_login',
       'world_v2_admission_owner', 'world_v2_admission_release', 'world_v2_season1_490_owner', 'world_v2_season1_490_release')
      and pg_has_role(session_user,r.oid,'MEMBER'))
    or has_table_privilege(session_user,'world_v2.world_head','UPDATE')
    or has_table_privilege(session_user,'world_v2.runtime_opening_admission','INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'ADMISSION_CALLER_ROLE_DENIED' using errcode = '42501';
  end if;
  select * into p from world_v2.runtime_admission_publication_permit q
    where q.authorization_id=p_reference and q.authorization_sha256=p_authorization_sha256
      and q.source_bundle_sha256=p_source_sha256 and q.caller_session_role=session_user
      and q.valid_from <= clock_timestamp() and clock_timestamp() < q.valid_until for share;
  if not found or exists(select 1 from world_v2.runtime_admission_publication_revocation r where r.authorization_id=p_reference) then
    raise exception 'ADMISSION_PUBLICATION_ENTRYPOINT_MISSING' using errcode = '55000';
  end if;
  return p;
end;
$$;

create function world_v2.read_runtime_admission_publication_authorization(p_reference text)
returns table(canonical_authorization text, signature_base64url text) language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.runtime_admission_publication_permit%rowtype;
begin
  select * into p from world_v2.runtime_admission_publication_permit q where q.authorization_id=p_reference;
  if not found then return; end if;
  p := world_v2.runtime_admission_permit_for_caller(p_reference,p.authorization_sha256,p.source_bundle_sha256);
  return query select p.canonical_authorization,p.signature_base64url;
end;
$$;

create function world_v2.lock_runtime_admission_publication(p_reference text, p_authorization_sha256 text, p_source_sha256 text)
returns table(world_version text, event_sequence text) language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.runtime_admission_publication_permit%rowtype;
begin
  p := world_v2.runtime_admission_permit_for_caller(p_reference,p_authorization_sha256,p_source_sha256);
  return query select h.world_version::text,h.event_sequence::text from world_v2.world_head h where h.world_id=p.world_id for update;
end;
$$;

-- Retain the existing trigger: it now proves a controlled exact permit rather
-- than accepting a runtime flag. Direct invoker INSERT always fails.
create or replace function world_v2.guard_runtime_opening_admission_publication()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare p world_v2.runtime_admission_publication_permit%rowtype; s world_v2.opening_seed%rowtype;
begin
  if current_user <> 'world_v2_season1_490_owner' then
    raise exception 'ADMISSION_PUBLICATION_ENTRYPOINT_MISSING' using errcode = '55000';
  end if;
  select * into p from world_v2.runtime_admission_publication_permit q
    where 'ADMISSION_' || upper(q.authorization_sha256)=new.admission_ref and q.caller_session_role=session_user;
  if not found then raise exception 'ADMISSION_PUBLICATION_ENTRYPOINT_MISSING' using errcode = '55000'; end if;
  p := world_v2.runtime_admission_permit_for_caller(p.authorization_id,p.authorization_sha256,p.source_bundle_sha256);
  select * into s from world_v2.opening_seed where world_id=p.world_id;
  if new.world_id is distinct from p.world_id or new.seed_id is distinct from p.seed_id
    or new.seed_fingerprint is distinct from p.seed_fingerprint or new.model_version is distinct from p.model_version
    or new.replay_binding is distinct from p.replay_binding
    or s.seed_id is distinct from p.seed_id or s.seed_fingerprint is distinct from p.seed_fingerprint
    or s.replay_binding is distinct from p.replay_binding or s.replay_binding::jsonb->>'modelVersion' is distinct from p.model_version
    or not exists(select 1 from world_v2.world_head h where h.world_id=p.world_id and h.world_version=0 and h.event_sequence=0)
    or exists(select 1 from world_v2.authoritative_event e where e.world_id=p.world_id)
    or exists(select 1 from world_v2.inventory_posting i where i.world_id=p.world_id)
    or exists(select 1 from world_v2.financial_posting_batch f where f.world_id=p.world_id) then
    raise exception 'ADMISSION_PERMIT_SEED_OR_HEAD_MISMATCH' using errcode = '23514';
  end if;
  return new;
end;
$$;

create function world_v2.publish_runtime_admission_publication(p_reference text, p_authorization_sha256 text, p_source_sha256 text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.runtime_admission_publication_permit%rowtype; existing world_v2.runtime_opening_admission%rowtype;
begin
  perform * from world_v2.lock_runtime_admission_publication(p_reference,p_authorization_sha256,p_source_sha256);
  p := world_v2.runtime_admission_permit_for_caller(p_reference,p_authorization_sha256,p_source_sha256);
  select * into existing from world_v2.runtime_opening_admission a where a.world_id=p.world_id;
  if found then
    if existing.admission_ref is distinct from 'ADMISSION_' || upper(p.authorization_sha256)
      or existing.seed_id is distinct from p.seed_id or existing.seed_fingerprint is distinct from p.seed_fingerprint
      or existing.model_version is distinct from p.model_version or existing.replay_binding is distinct from p.replay_binding then
      raise exception 'ADMISSION_PERMIT_CONFLICT' using errcode = '23514';
    end if;
    return;
  end if;
  insert into world_v2.runtime_opening_admission(world_id,admission_ref,seed_id,seed_fingerprint,model_version,replay_binding,admitted_at_real)
    values(p.world_id,'ADMISSION_' || upper(p.authorization_sha256),p.seed_id,p.seed_fingerprint,p.model_version,p.replay_binding,clock_timestamp());
end;
$$;

create function world_v2.read_runtime_admission_publication(p_reference text, p_authorization_sha256 text, p_source_sha256 text)
returns table(admission_ref text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real text)
language plpgsql security definer set search_path = pg_catalog as $$
declare p world_v2.runtime_admission_publication_permit%rowtype;
begin
  p := world_v2.runtime_admission_permit_for_caller(p_reference,p_authorization_sha256,p_source_sha256);
  if exists(select 1 from world_v2.runtime_opening_admission a where a.world_id=p.world_id
    and (a.admission_ref is distinct from 'ADMISSION_' || upper(p.authorization_sha256)
      or a.seed_id is distinct from p.seed_id or a.seed_fingerprint is distinct from p.seed_fingerprint
      or a.model_version is distinct from p.model_version or a.replay_binding is distinct from p.replay_binding)) then
    raise exception 'ADMISSION_PERMIT_CONFLICT' using errcode = '23514';
  end if;
  return query select a.admission_ref,a.world_id,a.seed_id,a.seed_fingerprint,a.model_version,a.replay_binding,
    to_char(a.admitted_at_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    from world_v2.runtime_opening_admission a where a.world_id=p.world_id;
end;
$$;

-- Only the inaccessible definer owner obtains source SELECT. Runtime source
-- permissions are a separate reviewed installation prerequisite: most existing
-- ledger tables have no RLS, so a policy alone would not restrict their SELECT.
grant select on world_v2.world_head,world_v2.opening_seed,world_v2.authoritative_event,
  world_v2.inventory_posting,world_v2.financial_posting_batch,world_v2.runtime_opening_admission to world_v2_season1_490_owner;
create policy admission_owner_seed_read on world_v2.opening_seed for select to world_v2_season1_490_owner using (true);
create policy admission_owner_read on world_v2.runtime_opening_admission for select to world_v2_season1_490_owner using (true);
grant update(world_version) on world_v2.world_head to world_v2_season1_490_owner;
-- world_head does not currently enable RLS. Its lock capability is confined
-- by NOLOGIN/no memberships and fixed definer bodies, not an inert RLS policy.
grant insert on world_v2.runtime_opening_admission to world_v2_season1_490_owner;
create policy admission_owner_exact_insert on world_v2.runtime_opening_admission for insert to world_v2_season1_490_owner with check (true);

revoke all on function world_v2.validate_runtime_admission_permit(), world_v2.validate_runtime_admission_revocation(),
  world_v2.runtime_admission_permit_for_caller(text,text,text),world_v2.read_runtime_admission_publication_authorization(text),
  world_v2.lock_runtime_admission_publication(text,text,text),world_v2.publish_runtime_admission_publication(text,text,text),
  world_v2.read_runtime_admission_publication(text,text,text),
  world_v2.guard_runtime_opening_admission_publication() from public;
-- No runtime role is enrolled here. The reviewed companion release separately
-- grants only registry/lock/publish/readback EXECUTE to an
-- exact dedicated session role after reviewing that role's actual privileges.

-- Forward revision of season1-opening-simulation-source.sql
-- Review candidate. Install only through the companion protected release chain.
-- Requires the existing private admission owner/registrar. No login or runtime grant.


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

alter table world_v2.season1_simulation_permit enable row level security;
alter table world_v2.season1_simulation_permit force row level security;
alter table world_v2.opening_seed_simulation_source enable row level security;
alter table world_v2.opening_seed_simulation_source force row level security;
revoke all on world_v2.season1_simulation_permit, world_v2.opening_seed_simulation_source from public;
grant select(reference, revoked_at), insert(reference, canonical_authorization, signature_base64url),
  update(revoked_at) on world_v2.season1_simulation_permit to world_v2_season1_490_release;
create policy simulation_definer_registry on world_v2.season1_simulation_permit to world_v2_season1_490_owner
using (true) with check (true);
create policy simulation_registrar_lookup on world_v2.season1_simulation_permit for select to world_v2_season1_490_release using (true);
create policy simulation_registrar_append on world_v2.season1_simulation_permit for insert to world_v2_season1_490_release with check (revoked_at is null);
create policy simulation_registrar_revoke on world_v2.season1_simulation_permit for update to world_v2_season1_490_release
using (revoked_at is null) with check (revoked_at is not null);
create policy simulation_definer_read on world_v2.opening_seed_simulation_source for select to world_v2_season1_490_owner using (true);
create policy simulation_definer_insert on world_v2.opening_seed_simulation_source for insert to world_v2_season1_490_owner with check (true);

-- Server-observed, restart-stable database identity. The controlled release
-- binds this independently observed fingerprint to the approved project/node.
create function world_v2.season1_simulation_target_sha256() returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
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
      'world_v2_api_reader', 'world_v2_api_login', 'world_v2_admission_owner', 'world_v2_admission_release', 'world_v2_season1_490_owner', 'world_v2_season1_490_release')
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
revoke all on function world_v2.require_season1_simulation_for_admission() from public;
create trigger runtime_admission_requires_season1_simulation
before insert on world_v2.runtime_opening_admission for each row
when (new.world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1')
execute function world_v2.require_season1_simulation_for_admission();

revoke all on function world_v2.read_season1_simulation_source(text), world_v2.read_season1_simulation_permit(text),
  world_v2.import_season1_simulation_source(text,text,text), world_v2.season1_simulation_permit_for_caller(text),
  world_v2.season1_simulation_target_sha256(), world_v2.season1_simulation_caller_allowed(text) from public;
grant execute on function world_v2.season1_simulation_target_sha256(), world_v2.season1_simulation_caller_allowed(text)
  to world_v2_season1_490_owner;

-- Forward revision of season1-opening-simulation-receipt.sql
-- Review candidate. Install only through the companion protected release chain.

-- Keep legacy rows untouched. New inserts record the database clock in the
-- same transaction as the immutable source attachment.
alter table world_v2.opening_seed_simulation_source
  add column written_at timestamptz;
alter table world_v2.opening_seed_simulation_source
  alter column written_at set default clock_timestamp();

-- Reuse the existing independent reader, exact target and read-only checks.
-- Its result and the immutable batch metadata come from the same snapshot.
create function world_v2.read_season1_simulation_receipt(p_world text)
returns table (release_manifest_sha256 text, target_sha256 text, conversion_manifest_sha256 text,
  data_sha256 text, seed_fingerprint text, world_version text, event_sequence text, admitted boolean,
  records jsonb, batch_id text, written_at text)
language sql security definer set search_path = pg_catalog as $$
  select r.*, s.authorization_reference,
    to_char(s.written_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  from world_v2.read_season1_simulation_source(p_world) r
  join world_v2.opening_seed_simulation_source s
    on s.world_id = p_world and s.seed_fingerprint = r.seed_fingerprint
$$;

revoke all on function world_v2.read_season1_simulation_receipt(text) from public;

-- Complete ownership transfers after ACL and RLS DDL.
alter table world_v2.runtime_admission_publication_permit owner to world_v2_season1_490_owner;
alter table world_v2.runtime_admission_publication_revocation owner to world_v2_season1_490_owner;
alter function world_v2.validate_runtime_admission_revocation() owner to world_v2_season1_490_owner;
alter function world_v2.runtime_admission_permit_for_caller(text,text,text) owner to world_v2_season1_490_owner;
alter function world_v2.read_runtime_admission_publication_authorization(text) owner to world_v2_season1_490_owner;
alter function world_v2.lock_runtime_admission_publication(text,text,text) owner to world_v2_season1_490_owner;
alter function world_v2.guard_runtime_opening_admission_publication() owner to world_v2_season1_490_owner;
alter function world_v2.publish_runtime_admission_publication(text,text,text) owner to world_v2_season1_490_owner;
alter function world_v2.read_runtime_admission_publication(text,text,text) owner to world_v2_season1_490_owner;
alter table world_v2.season1_simulation_permit owner to world_v2_season1_490_owner;
alter table world_v2.opening_seed_simulation_source owner to world_v2_season1_490_owner;
alter function world_v2.require_season1_simulation_for_admission() owner to world_v2_season1_490_owner;
alter function world_v2.read_season1_simulation_source(text) owner to world_v2_season1_490_owner;
alter function world_v2.read_season1_simulation_permit(text) owner to world_v2_season1_490_owner;
alter function world_v2.import_season1_simulation_source(text,text,text) owner to world_v2_season1_490_owner;
alter function world_v2.season1_simulation_permit_for_caller(text) owner to world_v2_season1_490_owner;
alter function world_v2.read_season1_simulation_receipt(text)
  owner to world_v2_season1_490_owner;
revoke create on schema world_v2 from world_v2_season1_490_owner;

-- Temporary SET is top-level. The fixed owner sees only its reviewed row policy.
set local role world_v2_season1_490_owner;
do $h0$
begin
  if not exists (
    select from world_v2.opening_seed s
    where s.world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
      and s.seed_id = 'SEED_POSTWAR_GCU_OPENING_20261029_V1'
      and s.seed_fingerprint = 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
      and 'sha256:' || encode(sha256(convert_to(E'SHA-256\n' || s.canonical_payload, 'UTF8')), 'hex') = s.seed_fingerprint
      and s.season1_h0_manifest_sha256::text = current_setting('econmind.season1_forward_h0_receipt')
  ) then raise exception 'SEASON1_490_FORWARD_H0_CONTENT_MISMATCH'; end if;
end
$h0$;
reset role;

set local role world_v2_season1_490_bootstrap;
revoke world_v2_season1_490_owner from session_user;
reset role;
revoke world_v2_season1_490_bootstrap from session_user;
drop role world_v2_season1_490_bootstrap;
do $owners$
begin
  if to_regrole('world_v2_season1_490_bootstrap') is not null
     or 2 <> (select count(*) from pg_roles r
       where rolname in ('world_v2_season1_490_owner', 'world_v2_season1_490_release')
         and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)
         and not has_schema_privilege(r.oid, 'world_v2', 'CREATE')
         and not exists (select from pg_auth_members m where m.member = r.oid or m.roleid = r.oid))
  then raise exception 'SEASON1_490_FORWARD_ROLE_RESIDUE'; end if;
end
$owners$;
