-- Insert into the reviewed original rent custody install while its owner
-- has its temporary CREATE/SET rights. Existing table ACL/RLS stays intact.
-- Only the private postgres-owned formal wrapper receives the narrow functions.
do $guard$ begin
 if current_user<>'world_v2_beneficial_rent_source_owner' or session_user<>'postgres'
 then raise exception 'RENT_FORMAL_SOURCE_OWNER_INSTALL_REQUIRED';end if;
end $guard$;
create function world_v2.inspect_continuous_rent_source_publication(p_world text,p_country text,p_command text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare s world_v2.postwar_beneficial_rent_source;p world_v2.postwar_beneficial_rent_publication;
begin
 perform set_config('econmind.beneficial_rent_world',p_world,true);
 select * into s from world_v2.postwar_beneficial_rent_source x where x.world_id=p_world and x.country_id=p_country;
 if not found or exists(select 1 from world_v2.postwar_beneficial_rent_revocation x where x.world_id=p_world and x.registration_ref=s.registration_ref)
 then return null;end if;
 select * into p from world_v2.postwar_beneficial_rent_publication x where x.world_id=p_world and x.command_id=p_command and x.country_id=p_country;
 if found and exists(select 1 from world_v2.postwar_beneficial_rent_publication_revocation x where x.world_id=p_world and x.publication_ref=p.publication_ref)
 then raise exception 'RENT_FORMAL_EXISTING_PUBLICATION_REVOKED' using errcode='55000';end if;
 return jsonb_build_object('source',jsonb_build_object('world_id',s.world_id,'country_id',s.country_id,'registration_ref',s.registration_ref,'seed_id',s.seed_id,
  'seed_fingerprint',s.seed_fingerprint,'admission_ref',s.admission_ref,'receipt_fingerprint',s.receipt_fingerprint,'source_id',s.source_id,'source_payload_hash',s.source_payload_hash),
  'publication',case when p.world_id is null then null else to_jsonb(p) end);
end $fn$;
create function world_v2.bind_continuous_rent_publication(p_world text,p_country text,p_command text,p_fingerprint text,p_worker text,p_clock_ref text,p_tick text,p_from timestamptz,p_until timestamptz)
returns void language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare s world_v2.postwar_beneficial_rent_source;c world_v2.command_submission;
begin
 if p_world like 'WORLD_TEST_ONLY_%' or p_clock_ref like 'TEST_ONLY_%' or p_from>=p_until or p_until<=clock_timestamp()
 then raise exception 'RENT_FORMAL_SOURCE_CLOCK_REQUIRED' using errcode='42501';end if;
 perform set_config('econmind.beneficial_rent_world',p_world,true);
 select * into strict s from world_v2.postwar_beneficial_rent_source x where x.world_id=p_world and x.country_id=p_country;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=p_command and x.country_id=p_country;
 if c.command_type is distinct from 'POSTWAR_BENEFICIAL_HOUSING_RENT_V1' or c.office_id is not null or c.command_fingerprint is distinct from p_fingerprint
  or c.sim_time::text is distinct from p_tick or c.canonical_payload::jsonb->>'genesisReceiptFingerprint' is distinct from s.receipt_fingerprint
  or exists(select 1 from world_v2.postwar_beneficial_rent_revocation x where x.world_id=p_world and x.registration_ref=s.registration_ref)
 then raise exception 'RENT_FORMAL_SOURCE_EXACT_COMMAND_REQUIRED' using errcode='55000';end if;
 insert into world_v2.postwar_beneficial_rent_publication(world_id,country_id,publication_ref,registration_ref,command_id,command_fingerprint,worker_id,clock_binding_ref,clock_sim_time,valid_from_real,valid_until_real)
 values(p_world,p_country,'RENT_PUBLICATION_'||upper(encode(sha256(convert_to(p_fingerprint,'UTF8')),'hex')),s.registration_ref,p_command,p_fingerprint,p_worker,p_clock_ref,p_tick,p_from,p_until);
end $fn$;
revoke all on function world_v2.inspect_continuous_rent_source_publication(text,text,text),
 world_v2.bind_continuous_rent_publication(text,text,text,text,text,text,text,timestamptz,timestamptz)
 from public,anon,authenticated,service_role,world_v2_beneficial_rent_source_publisher,world_v2_beneficial_rent_source_reader;
grant execute on function world_v2.inspect_continuous_rent_source_publication(text,text,text),
 world_v2.bind_continuous_rent_publication(text,text,text,text,text,text,text,timestamptz,timestamptz) to postgres;
