\set ON_ERROR_STOP on
-- Isolated fixture only. Four real SCRAM sessions with fixture-only passwords.
\connect postgres supabase_admin
alter role world_v2_preopen_release login password 'fixture-only-not-production';
alter role world_v2_preopen_writer login password 'fixture-only-not-production';
alter role world_v2_preopen_fact login password 'fixture-only-not-production';
alter role world_v2_preopen_state login password 'fixture-only-not-production';
do $probe$
declare role_name text; tab text; rpc text;
begin
 foreach role_name in array array['world_v2_preopen_release','world_v2_preopen_writer','world_v2_preopen_fact','world_v2_preopen_state'] loop
  foreach tab in array array['preopen_epoch_ticket','preopen_epoch_registration','preopen_epoch_revocation','preopen_epoch_lease_fact','world_writer_lease'] loop
   if has_table_privilege(role_name,'world_v2.'||tab,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'raw ACL exposure %, %',role_name,tab; end if;
  end loop;
  if pg_has_role(role_name,'world_v2_preopen_epoch_owner','MEMBER') then raise exception 'owner membership'; end if;
 end loop;
end $probe$;
\connect "host=127.0.0.1 dbname=postgres user=world_v2_preopen_release password=fixture-only-not-production"
do $probe$
begin
 if system_user <> 'scram-sha-256:world_v2_preopen_release' then raise exception 'not SCRAM'; end if;
 begin perform world_v2.register_preopen_epoch('WORLD_POSTWAR_GCU_OPENING_20261029_V1','MISSING'); raise exception 'missing ticket accepted'; exception when no_data_found then null; end;
 begin perform world_v2.read_preopen_epoch_fact('x'); raise exception 'cross-role accepted'; exception when insufficient_privilege then null; end;
end $probe$;
\connect "host=127.0.0.1 dbname=postgres user=world_v2_preopen_writer password=fixture-only-not-production"
do $probe$
begin
 if system_user <> 'scram-sha-256:world_v2_preopen_writer' then raise exception 'not SCRAM'; end if;
 begin perform world_v2.register_preopen_epoch('x','x'); raise exception 'cross-role accepted'; exception when insufficient_privilege then null; end;
 begin perform world_v2.read_preopen_epoch_current('x'); raise exception 'cross-role accepted'; exception when insufficient_privilege then null; end;
end $probe$;
\connect "host=127.0.0.1 dbname=postgres user=world_v2_preopen_fact password=fixture-only-not-production"
do $probe$
begin
 if system_user <> 'scram-sha-256:world_v2_preopen_fact' then raise exception 'not SCRAM'; end if;
 begin perform world_v2.read_preopen_epoch_fact('x'); raise exception 'non-readonly accepted'; exception when insufficient_privilege then null; end;
 begin perform world_v2.read_preopen_epoch_current('x'); raise exception 'cross-role accepted'; exception when insufficient_privilege then null; end;
end $probe$;
begin read only;
select count(*) as no_facts from world_v2.read_preopen_epoch_fact('WORLD_POSTWAR_GCU_OPENING_20261029_V1');
commit;
\connect "host=127.0.0.1 dbname=postgres user=world_v2_preopen_state password=fixture-only-not-production"
do $probe$
begin
 if system_user <> 'scram-sha-256:world_v2_preopen_state' then raise exception 'not SCRAM'; end if;
 begin perform world_v2.read_preopen_epoch_current('x'); raise exception 'non-readonly accepted'; exception when insufficient_privilege then null; end;
 begin perform world_v2.read_preopen_epoch_fact('x'); raise exception 'cross-role accepted'; exception when insufficient_privilege then null; end;
end $probe$;
begin read only;
select count(*) as no_current from world_v2.read_preopen_epoch_current('WORLD_POSTWAR_GCU_OPENING_20261029_V1');
commit;
select 'SYNTHETIC_FOUR_SCRAM_ROLE_NEGATIVES_PASS';
