-- Insertion between the pinned 490 bootstrap and simulation-only body.
-- No admission owner change, no ACL or row policy change on the six tables.
grant usage, create on schema world_v2 to world_v2_season1_490_owner;
grant usage on schema world_v2 to world_v2_season1_490_release;
grant select(world_id,world_version,event_sequence) on world_v2.world_head to world_v2_season1_490_owner;
grant select(world_id,seed_id,seed_fingerprint,canonical_payload,season1_h0_manifest_sha256)
  on world_v2.opening_seed to world_v2_season1_490_owner;
grant select(world_id) on world_v2.authoritative_event to world_v2_season1_490_owner;
-- SELECT FOR UPDATE needs a column update privilege on the non-login owner.
grant update(world_id) on world_v2.world_head to world_v2_season1_490_owner;
create policy season1_490_fixed_seed_read on world_v2.opening_seed
  for select to world_v2_season1_490_owner using (world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1');
