-- Review-only bridge to the independently registered, real continuous rent
-- publisher. It attaches only existing immutable command/publication/queue
-- evidence to the genuine earliest event. No publication/enqueue/role grants,
-- no TEST_ONLY path, no start or clock mutation.
begin;
create function private.continuous_beneficial_rent_publication_link(
 p_world text,p_registration text,p_event jsonb,p_due_key text
) returns jsonb language plpgsql volatile security definer
set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb; h jsonb; earliest jsonb; t private.season1_continuous_ticket;
 c world_v2.command_submission; q world_v2.command_queue;
 pub world_v2.postwar_beneficial_rent_publication;
 src world_v2.postwar_beneficial_rent_source;
 l world_v2.opening_beneficial_rent_lease_index;
 payload jsonb; actual_version bigint; expected_due numeric;
 n text; now_real timestamptz;
begin
 if p_event->>'eventType' is distinct from 'BENEFICIAL_HOUSING_RENT_DUE_V1' then return null;end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null
  or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or p_due_key is distinct from encode(sha256(convert_to(jsonb_build_array(
   'season1-due-v1',p_world,h->>'startReceiptId',p_event-'status')::text,'UTF8')),'hex')
  then raise exception 'RENT_DUE_LINK_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 select x into earliest from jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
 where x->>'status'='PENDING' and (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 order by (x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C" limit 1;
 if earliest is distinct from p_event or p_event->>'priorityId' is distinct from 'ORDER_PRIORITY_000'
  or p_event->>'scheduledEventId' is distinct from p_event->>'idempotencyKey'
  or coalesce(p_event->>'idempotencyKey','')!~'^BENEFICIAL_RENT_[A-F0-9]{48}$'
  then raise exception 'RENT_DUE_LINK_EXACT_FIRST_EVENT_REQUIRED' using errcode='23514';end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if t.clock_source_ref like 'TEST_ONLY_%' or p_world like 'WORLD_TEST_ONLY_%'
  then raise exception 'RENT_DUE_LINK_FORMAL_CLOCK_REQUIRED' using errcode='42501';end if;
 -- The exact existing world revocation fence is updated by the real
 -- append-only revocation triggers. A held SHARE lock catches a stale
 -- repeatable snapshot (40001), and serializes concurrent revocations at RC.
 foreach n in array array['runtime_admission_publication_revocation','postwar_beneficial_rent_revocation','postwar_beneficial_rent_publication_revocation'] loop
  if not exists(select 1 from pg_trigger x where x.tgrelid=to_regclass('world_v2.'||n)
   and x.tgname='a00_postwar_revocation_fence' and x.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()')
   and x.tgenabled='O' and not x.tgisinternal) then raise exception 'RENT_DUE_LINK_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
 end loop;
 perform 1 from world_v2.postwar_source_revocation_fence x where x.world_id=p_world for share;
 if not found then raise exception 'RENT_DUE_LINK_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
 -- Recheck the real registered owner after locking the source fence.
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  then raise exception 'RENT_DUE_LINK_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 select world_version into strict actual_version from world_v2.world_head x where x.world_id=p_world for share;
 select * into c from world_v2.command_submission x where x.world_id=p_world and x.idempotency_key=p_event->>'idempotencyKey';
 if not found then return null;end if;
 select * into pub from world_v2.postwar_beneficial_rent_publication x where x.world_id=p_world and x.command_id=c.command_id;
 if not found then return null;end if;
 select * into q from world_v2.command_queue x where x.world_id=p_world and x.command_id=c.command_id for update;
 if not found then return null;end if;
 now_real:=clock_timestamp();
 if c.command_type is distinct from 'POSTWAR_BENEFICIAL_HOUSING_RENT_V1'
  or c.office_id is not null or c.expected_world_version is distinct from actual_version
  or c.sim_time::text is distinct from h->>'simTime' or c.sim_time<(p_event->>'dueSimTime')::bigint
  or q.authority_kind is distinct from 'VERSIONED_AUTOMATIC' or q.queue_state is distinct from 'PENDING'
  or q.priority_rank is distinct from 0 or q.available_at_sim_time is distinct from c.sim_time
  or pub.country_id is distinct from c.country_id or pub.command_fingerprint is distinct from c.command_fingerprint
  or pub.worker_id is distinct from t.worker_id or pub.clock_binding_ref is distinct from t.clock_source_ref
  or pub.clock_sim_time is distinct from h->>'simTime'
  or pub.valid_from_real>now_real or pub.valid_until_real<=now_real
  or pub.valid_from_real<(a->>'activeFrom')::timestamptz or pub.valid_until_real>(a->>'validUntil')::timestamptz
  or a->>'activeFrom' is null or a->>'validUntil' is null
  or exists(select 1 from world_v2.postwar_beneficial_rent_publication_revocation x where x.world_id=p_world and x.publication_ref=pub.publication_ref)
  or exists(select 1 from world_v2.command_receipt x where x.world_id=p_world and x.command_id=c.command_id)
  then raise exception 'RENT_DUE_LINK_PUBLICATION_SCOPE_INVALID' using errcode='55000';end if;
 payload:=c.canonical_payload::jsonb;
 if payload->>'schemaVersion' is distinct from 'beneficial-housing-rent-command.v1'
  or coalesce(payload->>'periodIndex','')!~'^(0|[1-9][0-9]{0,18})$'
  or jsonb_typeof(payload) is distinct from 'object'
  or (select count(*) from jsonb_object_keys(payload))<>4
  or c.canonical_payload is distinct from world_v2.canonical_json(payload)
  or c.payload_sha256 is distinct from 'sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||c.canonical_payload,'UTF8')),'hex')
  then raise exception 'RENT_DUE_LINK_CANONICAL_COMMAND_REQUIRED' using errcode='23514';end if;
 select * into strict src from world_v2.postwar_beneficial_rent_source x where x.world_id=p_world and x.country_id=c.country_id
  and x.registration_ref=pub.registration_ref and x.seed_id=t.seed_id and x.seed_fingerprint=t.seed_fingerprint and x.admission_ref=t.admission_ref;
 select * into strict l from world_v2.opening_beneficial_rent_lease_index x where x.world_id=p_world and x.country_id=c.country_id
  and x.lease_id=payload->>'leaseId' and x.receipt_fingerprint=src.receipt_fingerprint;
 expected_due:=l.start_tick::numeric+((payload->>'periodIndex')::numeric+1)*l.period_ticks::numeric;
 if src.receipt_fingerprint is distinct from payload->>'genesisReceiptFingerprint'
  or expected_due is distinct from (p_event->>'dueSimTime')::numeric or expected_due>l.end_tick
  or c.idempotency_key is distinct from 'BENEFICIAL_RENT_'||upper(substr(encode(sha256(convert_to('SHA-256'||chr(10)||
    world_v2.canonical_json(jsonb_build_object('leaseId',l.lease_id,'periodIndex',payload->>'periodIndex','receipt',l.receipt_fingerprint)),'UTF8')),'hex'),1,48))
  or not exists(select 1 from world_v2.opening_beneficial_rent_country_index x where x.world_id=p_world and x.country_id=c.country_id
    and x.receipt_fingerprint=src.receipt_fingerprint and x.source_id=src.source_id and x.source_payload_hash=src.source_payload_hash)
  or exists(select 1 from world_v2.postwar_beneficial_rent_revocation x where x.world_id=p_world and x.registration_ref=src.registration_ref)
  then raise exception 'RENT_DUE_LINK_EXACT_ORIGINAL_REQUIRED' using errcode='55000';end if;
 return jsonb_build_object('dueKey',p_due_key,'commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
end $fn$;
revoke all on function private.continuous_beneficial_rent_publication_link(text,text,jsonb,text) from public,anon,authenticated,service_role;
commit;
