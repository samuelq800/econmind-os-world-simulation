-- REVIEW ONLY. Install as the existing postgres owner of the reviewed
-- CHUNKED compact manifests. No raw payload, table SELECT or runtime grant.
begin;
do $g$ begin
 if session_user<>'postgres' or current_user<>'postgres' or current_setting('role')<>'none'
 then raise exception 'CHUNKED_LEGACY_INDEX_OWNER_REQUIRED';end if;
end $g$;
create function world_v2.read_opening_finance_identity_v2(p_world text,p_country text,p_fingerprint text)
returns table(government_entity_id text,currency text)
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $f$
declare d world_v2.opening_seed_derivative_manifest; actual jsonb;
begin
 select x.* into strict d from world_v2.opening_seed_derivative_manifest x
 join world_v2.opening_seed_payload_manifest m on m.world_id=x.world_id and m.canonical_sha256=x.canonical_sha256
 join world_v2.opening_seed s on s.world_id=m.world_id and s.seed_fingerprint=m.seed_fingerprint
 where x.world_id=p_world and x.kind='FINANCE_COUNTRY_IDENTITY' and s.payload_storage='CHUNKED' and s.seed_fingerprint=p_fingerprint;
 select jsonb_agg(jsonb_build_array(i.country_id,i.government_entity_id,i.currency) order by i.country_id collate "C") into actual
 from world_v2.opening_finance_identity_index i where i.world_id=p_world;
 if actual is distinct from d.expected_rows or jsonb_array_length(actual) is distinct from d.record_count
  or d.derivative_sha256 is distinct from encode(sha256(convert_to(d.derivative_payload,'UTF8')),'hex')
  then raise exception 'CHUNKED_FINANCE_IDENTITY_EXACT_INDEX_REQUIRED' using errcode='55000';end if;
 return query select i.government_entity_id,i.currency from world_v2.opening_finance_identity_index i where i.world_id=p_world and i.country_id=p_country;
end $f$;
create function world_v2.read_opening_social_roster_v2(p_world text,p_fingerprint text)
returns table(country_id text,source_id text,source_payload_hash text)
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $f$
declare d world_v2.opening_seed_derivative_manifest; actual jsonb; sources bigint; source_hashes bigint;
begin
 select x.* into strict d from world_v2.opening_seed_derivative_manifest x
 join world_v2.opening_seed_payload_manifest m on m.world_id=x.world_id and m.canonical_sha256=x.canonical_sha256
 join world_v2.opening_seed s on s.world_id=m.world_id and s.seed_fingerprint=m.seed_fingerprint
 where x.world_id=p_world and x.kind='SOCIAL_REGISTRATION' and s.payload_storage='CHUNKED' and s.seed_fingerprint=p_fingerprint;
 select jsonb_agg(jsonb_build_array(i.country_id,i.source_id,i.source_payload_hash) order by i.country_id collate "C"),
 count(distinct i.source_id),count(distinct i.source_payload_hash) into actual,sources,source_hashes
 from world_v2.opening_social_registration_index i where i.world_id=p_world;
 if actual is distinct from d.expected_rows or jsonb_array_length(actual) is distinct from d.record_count
  or sources<>1 or source_hashes<>1 or d.derivative_sha256 is distinct from encode(sha256(convert_to(d.derivative_payload,'UTF8')),'hex')
  then raise exception 'CHUNKED_SOCIAL_ROSTER_EXACT_INDEX_REQUIRED' using errcode='55000';end if;
 return query select i.country_id,i.source_id,i.source_payload_hash from world_v2.opening_social_registration_index i where i.world_id=p_world order by i.country_id collate "C";
end $f$;
revoke all on function world_v2.read_opening_finance_identity_v2(text,text,text),world_v2.read_opening_social_roster_v2(text,text)
 from public,anon,authenticated,service_role;
grant execute on function world_v2.read_opening_finance_identity_v2(text,text,text) to world_v2_finance_budget_source_owner;
grant execute on function world_v2.read_opening_social_roster_v2(text,text) to world_v2_social_source_owner;
commit;
