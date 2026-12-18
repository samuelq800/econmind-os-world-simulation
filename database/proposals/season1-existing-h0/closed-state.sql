-- Fail closed on a missing/different veto or any physical evidence of activity.
-- This is a pre-start gate only. No positive inference from an RLS-filtered zero.
select exists (
  select from pg_constraint k
  where k.conrelid='world_v2.runtime_opening_admission'::regclass
    and k.conname='season1_block_admission_until_review' and k.contype='c'
    and k.convalidated and k.conislocal
    and pg_get_expr(k.conbin,k.conrelid) = '(world_id <> ''WORLD_POSTWAR_GCU_OPENING_20261029_V1''::text)'
) and count(*)=11 and bool_and(c.relkind='r' and c.relpersistence='p'
  and not c.relispartition and not c.relhassubclass
  and c.relam=(select oid from pg_am where amname='heap')
  and pg_relation_size(c.oid) is not distinct from 0::bigint)
from pg_class c where c.relnamespace='world_v2'::regnamespace and c.relname in
 ('runtime_opening_admission','runtime_read_seat','runtime_admission_publication_permit',
  'runtime_admission_publication_revocation','world_command_execution_registration',
  'world_command_execution_revocation','world_writer_lease','command_submission',
  'authoritative_event','current_commit_authorization','financial_posting_batch')
