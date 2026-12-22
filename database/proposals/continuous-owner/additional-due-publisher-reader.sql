-- Review-only later binding: after these two private source link proposals.
-- No GRANT: an approved direct registered worker must be bound by the owner.
begin;
create function world_v2.read_continuous_additional_due_source(p_world text,p_registration text,p_revision bigint,p_fact text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;h jsonb;e jsonb;s jsonb;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact
  then raise exception 'ADDITIONAL_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 select x into e from jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
 where x->>'status'='PENDING' and (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 order by (x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C" limit 1;
 if not found then return null;end if;
 if e->>'eventType'='SOCIAL_JOB_MATCH_DUE_V1' then
  s:=private.continuous_social_match_due_source(p_world,e);
  if s is null then raise exception 'SOCIAL_DUE_ORIGINAL_HOLD' using errcode='55000';end if;
  return jsonb_build_object('kind','SOCIAL_MATCH','source',s,'dueSimTime',e->>'dueSimTime');
 elsif e->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' then
  s:=private.continuous_industry_wage_due_source(p_world,e);
  if s is null then raise exception 'INDUSTRY_WAGE_DUE_ORIGINAL_HOLD' using errcode='55000';end if;
  return jsonb_build_object('kind','INDUSTRY_WAGE','source',s,'dueSimTime',e->>'dueSimTime');
 end if;
 -- Existing Industry work and other families have separate owner bindings.
 return null;
end $fn$;
revoke all on function world_v2.read_continuous_additional_due_source(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
