-- SOURCE REVIEW ONLY. Integrate with the separately approved epoch owner installer.
-- No standalone installation, production native authorization, row disclosure or replay.
begin;
do $review$ begin raise exception 'REVIEW_ONLY_FULL_PERMIT_READBACK'; end $review$;
set local role world_v2_preopen_epoch_owner;
create function world_v2.verify_preopen_epoch_issued_permit_full(
 p_world text,p_epoch bigint,p_ref text,p_native_run bigint,p_authority_sha256 text,
 p_prior jsonb,p_expected jsonb)
returns boolean language plpgsql stable security definer
set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $$
declare actual world_v2.preopen_epoch_ticket; expected world_v2.preopen_epoch_ticket; actual_json jsonb; expected_json jsonb;
begin
 if (session_user='postgres' and current_setting('role')='none'
     and current_setting('transaction_read_only')='on'
     and current_setting('transaction_isolation')='read committed'
     and not pg_is_in_recovery()) is not true then
   raise exception 'PREOPEN_EPOCH_FULL_READBACK_SCOPE' using errcode='42501';
 end if;
 if jsonb_typeof(p_expected) is distinct from 'object' then return false; end if;
 if (select array_agg(key order by key) from jsonb_object_keys(p_expected) as keys(key))
   is distinct from array[
      'admission_ref','authority_epoch','authority_sha256','authority_until','backend_start','batch_id',
      'capacity_binding_sha256','holder_id','instance_sha256','login_oid','native_run_id','registration_ref',
      'release_sha256','revision','server_start','session_pid','target_sha256','ttl_ms',
      'valid_from','valid_until','witness_sha256','world_id'
   ]::text[] then return false; end if;
 if world_v2.verify_preopen_epoch_issued_permit(p_world,p_epoch,p_ref,p_native_run,p_authority_sha256,p_prior) is not true then return false; end if;
 select * into expected from jsonb_populate_record(null::world_v2.preopen_epoch_ticket,p_expected);
 if (expected.world_id=p_world and expected.authority_epoch=p_epoch and expected.registration_ref=p_ref
     and expected.native_run_id=p_native_run and expected.authority_sha256=p_authority_sha256) is not true then return false; end if;
 select * into strict actual from world_v2.preopen_epoch_ticket
   where world_id=p_world and authority_epoch=p_epoch and registration_ref=p_ref
     and native_run_id=p_native_run and authority_sha256=p_authority_sha256;
 actual_json:=to_jsonb(actual); expected_json:=to_jsonb(expected);
 -- Expected body comes only from approved intent and verified handoff, never from this stored record.
 -- Typed serialization normalizes timestamps/OIDs before comparing both hash and exact object.
 return actual_json=expected_json
   and sha256(convert_to(actual_json::text,'UTF8'))=sha256(convert_to(expected_json::text,'UTF8'));
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range or no_data_found or too_many_rows then return false;
end $$;
revoke all on function world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb) from public;
grant execute on function world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb) to postgres;
reset role;
rollback;
