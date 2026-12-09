-- Candidate only. Keep outside the 23-migration release ledger.
begin;
create role world_v2_season1_h0_owner nologin nosuperuser nobypassrls
  nocreatedb nocreaterole noreplication noinherit;
grant usage, create on schema world_v2 to world_v2_season1_h0_owner;
grant execute on function pg_catalog.pg_control_system() to world_v2_season1_h0_owner;
grant select on world_v2.schema_release, world_v2.world_head, world_v2.opening_seed,
  world_v2.command_submission, world_v2.authoritative_event, world_v2.world_writer_lease
  to world_v2_season1_h0_owner;
-- The opening-seed trigger locks the exact head. No runtime login receives these privileges.
grant insert (world_id, world_version, event_sequence), update (world_id)
  on world_v2.world_head to world_v2_season1_h0_owner;

alter table world_v2.opening_seed
  add column season1_h0_manifest_sha256 text
  check (season1_h0_manifest_sha256 ~ '^[0-9a-f]{64}$');
grant insert (world_id, seed_id, opening_world_version, replay_binding, canonical_payload,
  seed_fingerprint, bootstrapped_at_real, season1_h0_manifest_sha256)
  on world_v2.opening_seed to world_v2_season1_h0_owner;
create policy season1_h0_owner_read on world_v2.opening_seed for select
  to world_v2_season1_h0_owner using (world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1');
create policy season1_h0_owner_insert on world_v2.opening_seed for insert
  to world_v2_season1_h0_owner with check (
    world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
    and seed_id = 'SEED_POSTWAR_GCU_OPENING_20261029_V1'
    and seed_fingerprint = 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
    and season1_h0_manifest_sha256 is not null
  );

-- An authorized registrar enrolls one immutable ticket after the exact native
-- deployment approval. Runtime identities have no access to this relation.
create table world_v2.season1_h0_ticket (
  singleton boolean primary key default true check (singleton),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  target_sha256 text not null check (target_sha256 ~ '^[0-9a-f]{64}$'),
  writer name not null,
  reader name not null,
  expected_ledger jsonb not null check (jsonb_typeof(expected_ledger) = 'array' and jsonb_array_length(expected_ledger) = 23),
  expires_at timestamptz not null,
  check (writer <> reader)
);
revoke all on world_v2.season1_h0_ticket from public;
grant select on world_v2.season1_h0_ticket to world_v2_season1_h0_owner;
create trigger season1_h0_ticket_immutable before update or delete or truncate
  on world_v2.season1_h0_ticket for each statement
  execute function world_v2.reject_authoritative_history_mutation();

create function world_v2.season1_h0_state(p_manifest text, p_target text, p_write boolean)
returns jsonb language plpgsql set search_path = pg_catalog as $$
declare
  fixed_world constant text := 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
  fixed_seed constant text := 'SEED_POSTWAR_GCU_OPENING_20261029_V1';
  fixed_fingerprint constant text := 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
  ticket world_v2.season1_h0_ticket;
  current_seed world_v2.opening_seed;
  current_head world_v2.world_head;
  observed_ledger jsonb;
  empty_target boolean;
begin
  select * into ticket from world_v2.season1_h0_ticket where singleton;
  if not found
     or p_manifest is distinct from ticket.manifest_sha256 or p_target is distinct from ticket.target_sha256
     or session_user is distinct from (case when p_write then ticket.writer else ticket.reader end)
     or current_setting('role') <> 'none'
     or (p_write and clock_timestamp() >= ticket.expires_at)
     or (not p_write and current_setting('transaction_read_only') <> 'on')
     or exists (
       select from (values (ticket.writer), (ticket.reader)) as bound(login)
       cross join (values ('world_v2.opening_seed'), ('world_v2.world_head'),
         ('world_v2.command_submission'), ('world_v2.authoritative_event'),
         ('world_v2.world_writer_lease'), ('world_v2.season1_h0_ticket')) as sensitive(relation)
       where has_any_column_privilege(bound.login, sensitive.relation, 'SELECT, INSERT, UPDATE, REFERENCES')
          or has_table_privilege(bound.login, sensitive.relation, 'DELETE, TRUNCATE, TRIGGER')
     )
     or not exists (select from pg_roles r where r.rolname = session_user and r.rolcanlogin
       and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)
       and not exists(select from pg_auth_members m where m.member = r.oid or m.roleid = r.oid))
     or p_target is distinct from (select encode(sha256(convert_to(jsonb_build_array(
       system_identifier::text, current_database(),
       (select oid::text from pg_database where datname=current_database()))::text,'UTF8')),'hex')
       from pg_control_system() where not pg_is_in_recovery() and inet_server_addr() is not null)
  then raise exception 'SEASON1_H0_IDENTITY_OR_TARGET_DENIED'; end if;

  select coalesce(jsonb_agg(jsonb_build_array(migration_id, artifact_sha256, source_repo_commit, release_order)
    order by release_order),'[]') into observed_ledger from world_v2.schema_release;
  if observed_ledger is distinct from ticket.expected_ledger
     or to_regclass('world_v2.runtime_opening_admission') is not null
     or to_regclass('world_v2.runtime_read_seat') is not null
     or to_regclass('world_v2.world_command_execution_registration') is not null
     or to_regclass('world_v2.isolated_clock_input') is not null
     or to_regclass('world_v2.isolated_clock_head') is not null
     or exists (select from world_v2.world_head where world_id <> fixed_world)
     or exists (select from world_v2.command_submission where world_id = fixed_world)
     or exists (select from world_v2.authoritative_event where world_id = fixed_world)
     or exists (select from world_v2.world_writer_lease where world_id = fixed_world)
  then raise exception 'SEASON1_H0_BASELINE_OR_HISTORY_CONFLICT'; end if;
  select * into current_head from world_v2.world_head where world_id = fixed_world;
  select * into current_seed from world_v2.opening_seed where world_id = fixed_world;
  empty_target := current_head.world_id is null and current_seed.world_id is null;
  if not empty_target and (
       current_head.world_version is distinct from 0 or current_head.event_sequence is distinct from 0
       or current_seed.seed_id is distinct from fixed_seed
       or current_seed.seed_fingerprint is distinct from fixed_fingerprint
       or current_seed.season1_h0_manifest_sha256 is distinct from p_manifest
       or 'sha256:'||encode(sha256(convert_to(E'SHA-256\n'||current_seed.canonical_payload,'UTF8')),'hex')
           is distinct from fixed_fingerprint
       or current_seed.replay_binding is distinct from (current_seed.canonical_payload::json -> 'replayBinding')::text
     )
  then raise exception 'SEASON1_H0_PARTIAL_ADVANCED_OR_OTHER_BATCH'; end if;
  return jsonb_build_object('status', case when empty_target then 'EMPTY' else 'H0' end,
    'targetSha256',p_target,'manifestSha256',p_manifest,'worldId',fixed_world,'seedId',fixed_seed,
    'seedFingerprint',case when empty_target then null else fixed_fingerprint end,
    'worldVersion',current_head.world_version::text,'eventSequence',current_head.event_sequence::text,
    'writtenAt',to_char(current_seed.bootstrapped_at_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'admitted',false,'seats',0,'commands',0,'events',0,'writerLeases',0,'clockStarted',false,'ledger',observed_ledger);
end;
$$;

create function world_v2.initialize_season1_h0(p_manifest text, p_target text, p_payload text)
returns text language plpgsql security definer set search_path = pg_catalog as $$
declare before_state jsonb;
begin
  perform pg_advisory_xact_lock(629011,490);
  lock table world_v2.schema_release in access share mode;
  perform from world_v2.world_head
    where world_id = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1' for update;
  before_state := world_v2.season1_h0_state(p_manifest,p_target,true);
  if octet_length(p_payload) is null or octet_length(p_payload) > 134217728
     or 'sha256:'||encode(sha256(convert_to(E'SHA-256\n'||p_payload,'UTF8')),'hex')
        is distinct from 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
  then raise exception 'SEASON1_H0_FIXED_SEED_REQUIRED'; end if;
  if before_state->>'status' = 'H0' then return 'ALREADY_BOOTSTRAPPED'; end if;
  if not exists (select from world_v2.season1_h0_ticket where expires_at > clock_timestamp())
  then raise exception 'SEASON1_H0_WRITE_AUTHORIZATION_EXPIRED'; end if;

  insert into world_v2.world_head(world_id,world_version,event_sequence)
    values ('WORLD_POSTWAR_GCU_OPENING_20261029_V1',0,0);
  insert into world_v2.opening_seed(world_id,seed_id,opening_world_version,replay_binding,
    canonical_payload,seed_fingerprint,bootstrapped_at_real,season1_h0_manifest_sha256)
    values ('WORLD_POSTWAR_GCU_OPENING_20261029_V1','SEED_POSTWAR_GCU_OPENING_20261029_V1',0,
      (p_payload::json -> 'replayBinding')::text,p_payload,
      'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
      clock_timestamp(),p_manifest);
  if world_v2.season1_h0_state(p_manifest,p_target,true)->>'status' is distinct from 'H0'
  then raise exception 'SEASON1_H0_WRITE_UNVERIFIED'; end if;
  return 'BOOTSTRAPPED';
end;
$$;

create function world_v2.audit_season1_h0(p_manifest text, p_target text)
returns jsonb language sql security definer set search_path = pg_catalog as $$
  select world_v2.season1_h0_state(p_manifest,p_target,false)
$$;
alter function world_v2.season1_h0_state(text,text,boolean) owner to world_v2_season1_h0_owner;
alter function world_v2.initialize_season1_h0(text,text,text) owner to world_v2_season1_h0_owner;
alter function world_v2.audit_season1_h0(text,text) owner to world_v2_season1_h0_owner;
revoke create on schema world_v2 from world_v2_season1_h0_owner;
revoke all on function world_v2.season1_h0_state(text,text,boolean),
  world_v2.initialize_season1_h0(text,text,text),world_v2.audit_season1_h0(text,text) from public;
-- A reviewed separate enrollment assigns initialize EXECUTE to the writer and
-- audit EXECUTE to the distinct reader. This candidate grants neither.
commit;
