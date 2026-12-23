-- Review-only splice: run as the original world_v2_preopen_owner INSIDE the
-- initial #262 installation before its temporary SET/CREATE rights are revoked.
-- Do not recreate membership after installation. No direct table grants.
do $guard$
begin
 if current_user<>'world_v2_preopen_owner' or session_user<>'postgres'
   then raise exception 'CONTINUOUS_BRIDGE_INSTALL_SCOPE'; end if;
end $guard$;

create function world_v2.inspect_continuous_preopen_predecessor(p_world text,p_ref text,p_lock boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare r world_v2.preopen_registration; t world_v2.preopen_ticket;
 f world_v2.preopen_lease_fact; l world_v2.world_writer_lease; h record;
begin
 if p_lock then
  select * into strict r from world_v2.preopen_registration where world_id=p_world and registration_ref=p_ref for update;
 else
  select * into strict r from world_v2.preopen_registration where world_id=p_world and registration_ref=p_ref;
 end if;
 select * into strict t from world_v2.preopen_ticket where world_id=p_world and registration_ref=p_ref;
 if p_lock then
  select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;
  select * into strict h from world_v2.world_head where world_id=p_world for update;
 else
  select * into strict l from world_v2.world_writer_lease where world_id=p_world;
  select * into strict h from world_v2.world_head where world_id=p_world;
 end if;
 select * into strict f from world_v2.preopen_lease_fact where world_id=p_world order by ordinal desc limit 1;
 if r.revoked_at is not null or r.binding<>sha256(convert_to(to_jsonb(t)::text,'UTF8'))
  or f.registration_ref<>r.registration_ref or f.revision<>t.revision or f.binding<>r.binding or f.ordinal<2
  or l.holder_id<>t.holder_id or l.fencing_token<>1
  or (f.holder_id,f.fencing_token,f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
      is distinct from (l.holder_id,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)
  or h.world_version<>0 or h.event_sequence<>0 or t.valid_from>clock_timestamp()
  or t.valid_until<=clock_timestamp() or l.lease_expires_at_real<=clock_timestamp()
  or world_v2.preopen_authority_current(t,false,p_lock) is not true
 then raise exception 'CONTINUOUS_PREDECESSOR_REQUIRED' using errcode='55000'; end if;
 return jsonb_build_object('ticket',to_jsonb(t),'bindingSha256',encode(r.binding,'hex'),'latestFact',to_jsonb(f),'lease',to_jsonb(l));
end $fn$;

-- The actual #261 owner calls this after storing its start receipt and
-- successor control in THE SAME transaction. It is not callable by an admin
-- JWT directly (only the existing postgres-owned SECDEF wrapper).
create function world_v2.consume_continuous_preopen_predecessor(p_world text,p_ref text,p_binding text,p_receipt text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' as $fn$
declare pred jsonb;
begin
 if p_binding !~ '^[a-f0-9]{64}$' or p_receipt !~ '^START_[A-F0-9]{64}$'
 then raise exception 'CONTINUOUS_BRIDGE_EXACT_RECEIPT'; end if;
 pred:=world_v2.inspect_continuous_preopen_predecessor(p_world,p_ref,true);
 if pred->>'bindingSha256' is distinct from p_binding then raise exception 'CONTINUOUS_PREDECESSOR_CHANGED'; end if;
 update world_v2.preopen_registration set revoked_at=clock_timestamp(),reason_ref='CONTINUOUS_HANDOFF_'||p_receipt
 where world_id=p_world and registration_ref=p_ref and revoked_at is null;
 if not found then raise exception 'CONTINUOUS_PREDECESSOR_CHANGED'; end if;
end $fn$;

-- Reuse exact existing admission/capacity owner predicates after handoff;
-- do not reuse the PREOPEN zero-head/no-commands predicate in RUNNING.
create function world_v2.continuous_opening_authority(p_world text,p_admission text,p_capacity text,p_lock boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $fn$
begin
 return world_v2.preopen_admission_scope(p_world,p_admission,p_lock) is true
    and world_v2.preopen_capacity_scope(p_world,p_admission,p_capacity,p_lock) is true;
end $fn$;
revoke all on function world_v2.inspect_continuous_preopen_predecessor(text,text,boolean),
 world_v2.consume_continuous_preopen_predecessor(text,text,text,text),
 world_v2.continuous_opening_authority(text,text,text,boolean) from public;
grant execute on function world_v2.inspect_continuous_preopen_predecessor(text,text,boolean),
 world_v2.consume_continuous_preopen_predecessor(text,text,text,text),
 world_v2.continuous_opening_authority(text,text,text,boolean) to postgres;
