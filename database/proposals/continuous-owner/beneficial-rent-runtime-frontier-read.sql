-- Source-only actual bounded independent frontier read. No role or table grant,
-- no clock/queue/economic write. Protected install grants only this exact RPC to
-- the actual continuous worker. Existing mutable revocation fence protects
-- later mutation; this RR snapshot is read evidence and never authorizes it.
begin;
create function world_v2.read_continuous_beneficial_rent_frontier(p_world text,p_registration text,p_revision bigint,p_fact text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;h jsonb;t private.season1_continuous_ticket;m world_v2.opening_beneficial_rent_manifest;
 st text;wv bigint;es bigint;v_rows jsonb;
begin
 if current_setting('transaction_isolation') not in ('repeatable read','serializable')
  or current_setting('transaction_read_only')<>'on' then raise exception 'RENT_FRONTIER_READ_ONLY_SNAPSHOT_REQUIRED' using errcode='25001';end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'READ_CLOCK',false);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact
 then raise exception 'RENT_FRONTIER_EXACT_CHECKPOINT_REQUIRED' using errcode='40001';end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 select * into strict m from world_v2.opening_beneficial_rent_manifest where world_id=p_world and seed_id=t.seed_id;
 if m.country_count<>70 or m.lease_count<>244 or world_v2.opening_beneficial_rent_compact_complete(p_world,m.manifest_sha256) is not true
 then raise exception 'RENT_FRONTIER_EXACT_SOURCE_REQUIRED' using errcode='55000';end if;
 select world_version,event_sequence into strict wv,es from world_v2.world_head where world_id=p_world;
 st:=private.continuous_rent_cohort_state(p_world,h);
 if st is null or st not in ('FIRST','PENDING','COMPLETE') then raise exception 'RENT_FRONTIER_PRIOR_COHORT_INVALID' using errcode='55000';end if;
 if st<>'PENDING' then
  select jsonb_agg(jsonb_build_object('countryId',p.country_id,'leaseId',p.lease_id,'genesisReceiptFingerprint',p.genesis_receipt_fingerprint,
   'paidPeriodCount',p.paid_period_count::text,'startTick',l.start_tick::text,'endTick',l.end_tick::text,'periodTicks',l.period_ticks::text)
   order by p.country_id collate "C",p.lease_id collate "C") into v_rows
  from world_v2.read_beneficial_rent_paid_frontier(p_world,m.manifest_sha256,(h->>'simTime')::bigint,wv)p
  join world_v2.opening_beneficial_rent_lease_index l on l.world_id=p_world and l.country_id=p.country_id and l.lease_id=p.lease_id
    and l.receipt_fingerprint=p.genesis_receipt_fingerprint;
  if jsonb_typeof(v_rows) is distinct from 'array' or jsonb_array_length(v_rows)<>244 then raise exception 'RENT_FRONTIER_EXACT_LEASES_REQUIRED' using errcode='55000';end if;
 end if;
 return jsonb_build_object('state',st,'worldVersion',wv::text,'eventSequence',es::text,'simTime',h->>'simTime',
 'revision',h->>'revision','factSha256',h->>'factSha256','seedFingerprint',t.seed_fingerprint,'canonicalSha256',m.canonical_sha256,
 'admissionRef',t.admission_ref,'manifestSha256',m.manifest_sha256,'rows',v_rows);
end $fn$;
revoke all on function world_v2.read_continuous_beneficial_rent_frontier(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
