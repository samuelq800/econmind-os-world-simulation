-- Source-only scheduler adapter. The actual fixed publisher and protected
-- registered worker must be separately installed and bound. No queue mutation,
-- writer role, runtime grants or season start. Existing owner/clock checks remain.
begin;
create function world_v2.read_continuous_beneficial_rent_due_source(
 p_world text,p_registration text,p_revision bigint,p_fact text
) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;h jsonb;e jsonb;t private.season1_continuous_ticket; wv bigint;
 m world_v2.opening_beneficial_rent_manifest%rowtype; c record; matches integer;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null
  or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact then
  raise exception 'RENT_CONTINUOUS_OWNER_OR_HEAD_REQUIRED' using errcode='42501';end if;
 select x into e from jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
 where x->>'status'='PENDING' and (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 order by (x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C" limit 1;
 if not found or e->>'eventType' is distinct from 'BENEFICIAL_HOUSING_RENT_DUE_V1' then return null;end if;
 if e->>'priorityId' is distinct from 'ORDER_PRIORITY_000' or e->>'scheduledEventId' is distinct from e->>'idempotencyKey'
  or coalesce(e->>'idempotencyKey','')!~'^BENEFICIAL_RENT_[A-F0-9]{48}$' then
  raise exception 'RENT_CONTINUOUS_EVENT_SCOPE' using errcode='23514';end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 select world_version into strict wv from world_v2.world_head where world_id=p_world;
 select * into strict m from world_v2.opening_beneficial_rent_manifest where world_id=p_world and seed_id=t.seed_id;
 -- Cursor verifier requires the caller's complete repeatable-read snapshot.
 -- It validates the actual committed journal against exact immutable lease rows.
 with eligible as (
 select l.country_id,l.lease_id,l.receipt_fingerprint,p.paid_period_count,
  l.start_tick::numeric+(p.paid_period_count::numeric+1)*l.period_ticks::numeric as due,
  upper(substr(encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.canonical_json(jsonb_build_object(
   'leaseId',l.lease_id,'periodIndex',p.paid_period_count::text,'receipt',l.receipt_fingerprint)),'UTF8')),'hex'),1,48)) logical
 from world_v2.read_beneficial_rent_paid_frontier(p_world,m.manifest_sha256,(h->>'simTime')::bigint,wv)p
 join world_v2.opening_beneficial_rent_lease_index l on l.world_id=p_world and l.country_id=p.country_id
  and l.lease_id=p.lease_id and l.receipt_fingerprint=p.genesis_receipt_fingerprint
 join world_v2.postwar_beneficial_rent_source s on s.world_id=l.world_id and s.country_id=l.country_id
  and s.receipt_fingerprint=l.receipt_fingerprint and s.seed_fingerprint=t.seed_fingerprint and s.admission_ref=t.admission_ref
 join world_v2.opening_beneficial_rent_country_index k on k.world_id=l.world_id and k.country_id=l.country_id
  and k.receipt_fingerprint=s.receipt_fingerprint and k.source_id=s.source_id and k.source_payload_hash=s.source_payload_hash
 where l.start_tick::numeric+(p.paid_period_count::numeric+1)*l.period_ticks::numeric<=l.end_tick
 and not exists(select 1 from world_v2.postwar_beneficial_rent_revocation x where x.world_id=s.world_id and x.registration_ref=s.registration_ref)
 )
 select count(*) into matches from eligible x where x.due=(e->>'dueSimTime')::numeric and 'BENEFICIAL_RENT_'||x.logical=e->>'idempotencyKey';
 if matches<>1 then raise exception 'RENT_CONTINUOUS_EXACT_NEXT_ORIGINAL_REQUIRED' using errcode='55000';end if;
 -- Reuse only bounded immutable typed source identity; no caller supplied
 -- receipt or period. Read the identical row from this repeatable snapshot.
 select l.country_id,l.lease_id,l.receipt_fingerprint,
   (((e->>'dueSimTime')::numeric-l.start_tick::numeric)/l.period_ticks::numeric-1)::bigint as period_index
 into strict c from world_v2.opening_beneficial_rent_lease_index l
 where l.world_id=p_world
 and (e->>'dueSimTime')::numeric>l.start_tick and (e->>'dueSimTime')::numeric<=l.end_tick
 and mod((e->>'dueSimTime')::numeric-l.start_tick,l.period_ticks)=0
 and 'BENEFICIAL_RENT_'||upper(substr(encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.canonical_json(jsonb_build_object(
  'leaseId',l.lease_id,'periodIndex',(((e->>'dueSimTime')::numeric-l.start_tick::numeric)/l.period_ticks::numeric-1)::bigint::text,'receipt',l.receipt_fingerprint)),'UTF8')),'hex'),1,48))=e->>'idempotencyKey';
 return jsonb_build_object('kind','BENEFICIAL_RENT','countryId',c.country_id,'leaseId',c.lease_id,
  'periodIndex',c.period_index::text,'genesisReceiptFingerprint',c.receipt_fingerprint,
  'expectedIdempotencyKey',e->>'idempotencyKey','dueSimTime',e->>'dueSimTime',
  'lockedSimTime',h->>'simTime','expectedWorldVersion',wv::text);
end $fn$;
revoke all on function world_v2.read_continuous_beneficial_rent_due_source(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
