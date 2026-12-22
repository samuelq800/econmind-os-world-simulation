-- Source-only read adapter, no grants, no authority issuance. A protected
-- caller must have complete world-scoped journal visibility, and the genuine
-- Core replay/financial balance verifier must independently agree with these
-- compact per-lease cursors. Never count queued, rejected or pending commands.
begin;
create function world_v2.read_beneficial_rent_paid_frontier(
 p_world text,p_manifest_sha text,p_locked_tick bigint,p_expected_world_version bigint
) returns table(country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint)
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $fn$
declare actual_version bigint; expected_paid bigint; verified_paid bigint;
begin
 if p_world is null or p_locked_tick is null or p_locked_tick<0 or
    p_expected_world_version is null or p_expected_world_version<0 or
    not coalesce(world_v2.opening_beneficial_rent_compact_complete(p_world,p_manifest_sha),false)
 then raise exception 'RENT_PAID_FRONTIER_EXACT_SCOPE_REQUIRED' using errcode='23514';end if;
 if current_setting('transaction_isolation') not in ('repeatable read','serializable') then
   raise exception 'RENT_PAID_FRONTIER_SNAPSHOT_REQUIRED' using errcode='25001';end if;
 select h.world_version into strict actual_version from world_v2.world_head h where h.world_id=p_world;
 if actual_version is distinct from p_expected_world_version then
   raise exception 'RENT_PAID_FRONTIER_STALE_HEAD' using errcode='40001';end if;
 select count(*) into expected_paid
 from world_v2.authoritative_event e where e.world_id=p_world
 and e.event_type='POSTWAR_BENEFICIAL_HOUSING_RENT_SETTLED_V1';
 -- Each event must bind the actual committed command/receipt/queue, exact
 -- compact lease identity, true due time, canonical logical idempotency,
 -- and exact immutable financial batch. This proves identity and history,
 -- not monetary correctness; Core separately validates full economics.
 with e as materialized (
  select ev.*,ev.canonical_payload::jsonb payload from world_v2.authoritative_event ev
  where ev.world_id=p_world and ev.event_type='POSTWAR_BENEFICIAL_HOUSING_RENT_SETTLED_V1'
 ), facts as materialized (
  select c.country_id, l.lease_id,l.receipt_fingerprint,
    (c.canonical_payload::jsonb->>'periodIndex')::numeric period_index
  from e
  join world_v2.command_submission c on c.world_id=e.world_id and c.command_id=e.causation_command_id
  join world_v2.command_receipt r on r.world_id=c.world_id and r.command_id=c.command_id and r.command_fingerprint=c.command_fingerprint
  join world_v2.command_queue q on q.world_id=c.world_id and q.command_id=c.command_id
  join world_v2.opening_beneficial_rent_lease_index l on l.world_id=c.world_id and l.country_id=c.country_id
   and l.lease_id=c.canonical_payload::jsonb->>'leaseId'
   and l.receipt_fingerprint=c.canonical_payload::jsonb->>'genesisReceiptFingerprint'
  cross join lateral (select upper(substr(encode(sha256(convert_to('SHA-256'||chr(10)||
    world_v2.canonical_json(jsonb_build_object('leaseId',l.lease_id,'periodIndex',c.canonical_payload::jsonb->>'periodIndex','receipt',l.receipt_fingerprint)),'UTF8')),'hex'),1,48)) logical) key
  join world_v2.financial_posting_batch b on b.world_id=c.world_id and b.causation_command_id=c.command_id
   and b.batch_id='BATCH_BENEFICIAL_RENT_'||key.logical
  where c.command_type='POSTWAR_BENEFICIAL_HOUSING_RENT_V1' and c.office_id is null
   and c.canonical_payload::jsonb->>'schemaVersion'='beneficial-housing-rent-command.v1'
   and c.canonical_payload::jsonb->>'periodIndex'~'^(0|[1-9][0-9]{0,18})$'
   and c.idempotency_key='BENEFICIAL_RENT_'||key.logical
   and e.payload->>'schemaVersion'='beneficial-housing-rent-event.v1'
   and e.payload->>'leaseId'=l.lease_id and e.payload->>'genesisReceiptFingerprint'=l.receipt_fingerprint
   and e.payload->>'periodIndex'=c.canonical_payload::jsonb->>'periodIndex'
   and e.corrects_event_id is null and e.world_version<=actual_version and e.sim_time=c.sim_time and c.sim_time<=p_locked_tick
   and l.start_tick::numeric+((c.canonical_payload::jsonb->>'periodIndex')::numeric+1)*l.period_ticks::numeric<=least(l.end_tick::numeric,c.sim_time::numeric)
   and e.payload_sha256='sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||e.canonical_payload,'UTF8')),'hex')
   and q.authority_kind='VERSIONED_AUTOMATIC' and q.queue_state='FINALIZED' and q.available_at_sim_time=c.sim_time
   and r.outcome='COMMITTED' and r.reason_code is null
   and r.event_ids=jsonb_build_array(e.event_id) and r.sim_time=c.sim_time
   and r.world_version_before=c.expected_world_version and r.world_version_after=e.world_version
   and b.event_ids=r.event_ids and b.sim_time=c.sim_time
   and b.world_version_before=r.world_version_before and b.world_version_after=r.world_version_after
   and b.batch_fingerprint='sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||b.canonical_payload,'UTF8')),'hex')
   and not exists(select 1 from world_v2.financial_posting_batch other
     where other.world_id=b.world_id and other.causation_command_id=b.causation_command_id and other.batch_id<>b.batch_id)
 ), counts as (
  select f.country_id,f.lease_id,f.receipt_fingerprint,count(*) n,count(distinct f.period_index) unique_n,min(f.period_index) low,max(f.period_index) high
  from facts f group by f.country_id,f.lease_id,f.receipt_fingerprint
 )
 select coalesce(sum(n) filter(where unique_n=n and low=0 and high=n-1),0)::bigint into verified_paid from counts;
 if verified_paid<>expected_paid or
    (select count(*) from world_v2.command_receipt r join world_v2.command_submission c
      on c.world_id=r.world_id and c.command_id=r.command_id
      where r.world_id=p_world and r.outcome='COMMITTED' and c.command_type='POSTWAR_BENEFICIAL_HOUSING_RENT_V1')<>expected_paid
 then raise exception 'RENT_PAID_FRONTIER_INCOMPLETE_OR_NONCONTIGUOUS' using errcode='23514';end if;
 -- The validated set is complete; return one cursor per lease, including
 -- zero-period entries. Do not return the growing event/replay payload.
 return query with paid as (
   select c.country_id,c.canonical_payload::jsonb->>'leaseId' lease,
     c.canonical_payload::jsonb->>'genesisReceiptFingerprint' fp,count(*) n
   from world_v2.command_receipt r join world_v2.command_submission c
    on c.world_id=r.world_id and c.command_id=r.command_id
   where r.world_id=p_world and r.outcome='COMMITTED' and c.command_type='POSTWAR_BENEFICIAL_HOUSING_RENT_V1'
   group by c.country_id,c.canonical_payload::jsonb->>'leaseId',c.canonical_payload::jsonb->>'genesisReceiptFingerprint'
 )
 select l.country_id,l.lease_id,l.receipt_fingerprint,coalesce(p.n,0)
 from world_v2.opening_beneficial_rent_lease_index l left join paid p
  on p.country_id=l.country_id and p.lease=l.lease_id and p.fp=l.receipt_fingerprint
 where l.world_id=p_world order by l.country_id collate "C",l.lease_id collate "C";
end $fn$;
revoke all on function world_v2.read_beneficial_rent_paid_frontier(text,text,bigint,bigint)
 from public,anon,authenticated,service_role;
commit;
