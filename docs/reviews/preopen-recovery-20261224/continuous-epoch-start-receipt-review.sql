-- REVIEW ONLY: install with the independently approved V2 continuous owner
-- after the existing actual START/clock tables exist. Never dispatch standalone.
-- The PREOPEN NOLOGIN owner receives EXECUTE only, no raw private-table grants.
create function world_v2.verify_continuous_epoch_start_receipt(
 p_world text,p_ref text,p_epoch bigint,p_binding text,p_receipt text)
returns boolean language plpgsql volatile security definer
set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
declare tx xid;
begin
 if (p_world='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and p_epoch>0
    and length(p_ref) between 1 and 256 and p_binding~'^[a-f0-9]{64}$'
    and p_receipt~'^START_[A-F0-9]{64}$'
    and current_setting('transaction_read_only')='off'
    and current_setting('transaction_isolation')='read committed'
    and not pg_is_in_recovery()) is not true then return false; end if;
 tx:=pg_current_xact_id_if_assigned()::xid;
 if tx is null then return false; end if;
 return exists(select 1 from private.season1_runtime_clock_start s
  join private.season1_runtime_clock_binding b using(world_id)
  join private.season1_continuous_ticket t using(world_id)
  join private.season1_continuous_control c using(world_id)
  join private.season1_continuous_lease_fact f using(world_id)
  join world_v2.world_writer_lease l using(world_id)
  where s.world_id=p_world and s.receipt_id=p_receipt
    and s.receipt_id='START_'||upper(encode(sha256(convert_to(s.world_id||chr(10)||s.readiness_version,'UTF8')),'hex'))
    and s.receipt_sha256=encode(sha256(convert_to(s.receipt_original,'UTF8')),'hex')
    and s.receipt_original::jsonb->>'receiptId'=p_receipt
    and s.receipt_original::jsonb->>'worldId'=p_world
    and s.receipt_original::jsonb->>'registrationRef'=t.registration_ref
    and s.scheduler_sha256=encode(sha256(convert_to(s.scheduler_bytes,'UTF8')),'hex')
    and s.xmin=tx and c.xmin=tx and f.xmin=tx
    and b.registration_ref=t.registration_ref and b.fence=p_epoch
    and b.registration_sha256=encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
    and t.preopen_ref=p_ref and t.preopen_epoch=p_epoch and t.preopen_binding_sha256=p_binding
    and t.valid_from<=s.anchor_real and s.anchor_real<t.valid_until
    and c.registration_ref=t.registration_ref and c.start_receipt_id=p_receipt
    and c.control_revision=1 and c.anchor_real=s.anchor_real and c.revoked_at is null
    and f.ordinal=1 and f.registration_ref=t.registration_ref and f.start_receipt_id=p_receipt
    and f.holder_id=t.worker_id and f.fencing_token=p_epoch
    and (l.holder_id,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)
     =(f.holder_id,f.fencing_token,f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
    and l.lease_expires_at_real>clock_timestamp());
end $$;
revoke all on function world_v2.verify_continuous_epoch_start_receipt(text,text,bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function world_v2.verify_continuous_epoch_start_receipt(text,text,bigint,text,text) to world_v2_preopen_epoch_owner;
