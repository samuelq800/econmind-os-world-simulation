-- Review candidate. Install only through the companion protected release chain.
begin;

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

alter function world_v2.read_season1_simulation_receipt(text)
  owner to world_v2_admission_owner;
revoke all on function world_v2.read_season1_simulation_receipt(text) from public;
commit;
