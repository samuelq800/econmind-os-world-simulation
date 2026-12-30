-- UNNUMBERED SOURCE-ONLY PROPOSAL for independent review.
-- Not in the release manifest. No grants, data changes or runtime activation.
-- Exclude historical rows from due-head selection and manual admission checks.
-- Preserve the numeric time, priority and command-ID ordering of the consumer.
create index command_queue_active_head_idx
  on world_v2.command_queue (world_id, available_at_sim_time, priority_rank, command_id)
  include (authority_kind)
  where queue_state in ('PENDING','CLAIMED');
