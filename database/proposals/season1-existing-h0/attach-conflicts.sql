-- Read-only before the first write. Report only names from the pinned forward
-- program and its OS receipt splice. Children of new tables need no global test.
select string_agg(conflict, ', ' order by conflict collate "C") as conflicts
from (
  select 'relation/type ' || n as conflict from (values
    ('world_v2.season1_simulation_permit'),
    ('world_v2.opening_seed_simulation_source'),
    ('world_v2.season1_490_forward_installation')
  ) as relations(n) where to_regclass(n) is not null or to_regtype(n) is not null
  union all
  select 'role ' || n from (values
    ('world_v2_season1_490_bootstrap'),
    ('world_v2_season1_490_owner'),
    ('world_v2_season1_490_release')
  ) as roles(n) where to_regrole(n) is not null
  union all
  select 'routine ' || n from (values
    ('world_v2.season1_simulation_target_sha256()'),
    ('world_v2.season1_simulation_caller_allowed(text)'),
    ('world_v2.season1_simulation_permit_for_caller(text)'),
    ('world_v2.read_season1_simulation_permit(text)'),
    ('world_v2.import_season1_simulation_source(text,text,text)'),
    ('world_v2.read_season1_simulation_source(text)'),
    ('world_v2.require_season1_simulation_for_admission()'),
    ('world_v2.read_season1_simulation_receipt(text)'),
    ('world_v2.read_season1_490_forward_installation()')
  ) as routines(n) where to_regprocedure(n) is not null
  union all
  select 'policy world_v2.opening_seed.season1_490_fixed_seed_read'
    from pg_policy where polrelid=to_regclass('world_v2.opening_seed')
    and polname='season1_490_fixed_seed_read'
  union all
  select 'trigger world_v2.runtime_opening_admission.runtime_admission_requires_season1_simulation'
    from pg_trigger where tgrelid=to_regclass('world_v2.runtime_opening_admission')
    and tgname='runtime_admission_requires_season1_simulation'
) as occupied
