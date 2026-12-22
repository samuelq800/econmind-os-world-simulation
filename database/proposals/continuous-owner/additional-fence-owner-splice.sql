-- Existing revocation-fence owner only; protected install before its own
-- CREATE/SET revoke. Lock known actual fences, no further runtime grant.
do $g$ begin
 if current_user<>'world_v2_revocation_fence_owner' or session_user<>'postgres'
 then raise exception 'CONTINUOUS_ADDITIONAL_FENCE_OWNER_INSTALL_REQUIRED';end if;
end $g$;
create function world_v2.lock_continuous_additional_publication_fence(p_world text)
returns void language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $f$
declare n text;
begin
 if p_world is null or p_world!~'^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$' or current_setting('transaction_read_only')<>'off'
 then raise exception 'CONTINUOUS_ADDITIONAL_FENCE_EXACT_WRITABLE_WORLD_REQUIRED' using errcode='42501';end if;
 foreach n in array array['runtime_admission_publication_revocation','social_operating_match_publisher_revocation','social_operating_source_revocation',
  'postwar_industry_first_day_source_revocation','postwar_industry_original_revocation'] loop
  if not exists(select 1 from pg_trigger x where x.tgrelid=to_regclass('world_v2.'||n)
   and x.tgname='a00_postwar_revocation_fence' and x.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()') and x.tgenabled='O' and not x.tgisinternal)
   then raise exception 'CONTINUOUS_ADDITIONAL_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
 end loop;
 perform set_config('econmind.revocation_fence_world',p_world,true);
 perform 1 from world_v2.postwar_source_revocation_fence x where x.world_id=p_world for share;
 if not found then raise exception 'CONTINUOUS_ADDITIONAL_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
end $f$;
revoke all on function world_v2.lock_continuous_additional_publication_fence(text) from public,anon,authenticated,service_role;
grant execute on function world_v2.lock_continuous_additional_publication_fence(text) to postgres;

-- Bounded native owner proof for coverage reads or protected activation.
-- Direct postgres has no reason to acquire the underlying fence table ACL.
create function world_v2.inspect_continuous_publication_fence(p_world text,p_family text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $f$
declare n text; names text[];
begin
 if p_world is null or p_world!~'^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'
  or p_family is null or p_family not in ('INDUSTRY','SOCIAL') or p_lock is null then return false;end if;
 if p_lock and (current_setting('transaction_read_only')<>'off' or current_setting('transaction_isolation') not in ('read committed','repeatable read','serializable')) then return false;end if;
 names:=case p_family when 'INDUSTRY' then array['runtime_admission_publication_revocation','postwar_industry_first_day_source_revocation','postwar_industry_original_revocation']
 when 'SOCIAL' then array['runtime_admission_publication_revocation','social_operating_match_publisher_revocation','social_operating_source_revocation'] end;
 foreach n in array names loop
  if not exists(select 1 from pg_trigger x where x.tgrelid=to_regclass('world_v2.'||n) and x.tgname='a00_postwar_revocation_fence'
    and x.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()') and x.tgenabled='O' and not x.tgisinternal)
  then return false;end if;
 end loop;
 perform set_config('econmind.revocation_fence_world',p_world,true);
 -- The original revocation trigger increments this mutable revision. An
 -- old RR snapshot reaching FOR SHARE after revocation must raise 40001.
 if p_lock then perform 1 from world_v2.postwar_source_revocation_fence x where x.world_id=p_world for share;
 else perform 1 from world_v2.postwar_source_revocation_fence x where x.world_id=p_world;end if;
 return found;
exception when undefined_table or insufficient_privilege then return false;
end $f$;
revoke all on function world_v2.inspect_continuous_publication_fence(text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function world_v2.inspect_continuous_publication_fence(text,text,boolean) to postgres;
