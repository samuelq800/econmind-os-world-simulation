-- The existing admission owner must authorize this exact incremental DDL.
-- Hold one table lock through validation and installation of a durable veto.
-- It protects this World even during the gap before the permit trigger exists.
lock table only world_v2.runtime_opening_admission in access exclusive mode;
do $closed$
begin
  if current_user <> session_user or session_user <> 'postgres'
    or not exists (select from pg_roles r join pg_class c on c.relowner=r.oid
        where r.rolname=session_user and not r.rolsuper
          and c.oid='world_v2.runtime_opening_admission'::regclass)
    or (@PROFILE@) is distinct from '@BEFORE@'
  then raise exception 'SEASON1_EXISTING_GRAPH_DENIED'; end if;
end $closed$;
alter table only world_v2.runtime_opening_admission
  add constraint season1_block_admission_until_review
  check (world_id <> 'WORLD_POSTWAR_GCU_OPENING_20261029_V1');
