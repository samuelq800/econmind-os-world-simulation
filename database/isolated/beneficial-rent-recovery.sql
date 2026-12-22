-- Disposable local/CI databases only; never part of the installation manifest.
-- Install after postwar-beneficial-housing-rent-custody.sql. No role creation,
-- role membership changes, or additional access to existing tables.
begin;
set local search_path = pg_catalog;

create table world_v2.test_only_rent_clock_start (
  world_id text primary key references world_v2.world_head(world_id)
    check (world_id ~ '^WORLD_TEST_ONLY_'),
  admission_ref text not null,
  started_at timestamptz not null default clock_timestamp()
);
grant create on schema world_v2 to world_v2_beneficial_rent_source_owner;
alter table world_v2.test_only_rent_clock_start owner to world_v2_beneficial_rent_source_owner;
alter table world_v2.test_only_rent_clock_start enable row level security;
alter table world_v2.test_only_rent_clock_start force row level security;
revoke all on world_v2.test_only_rent_clock_start from public;
create policy rent_recovery_start_read on world_v2.test_only_rent_clock_start
  for select to world_v2_beneficial_rent_source_owner
  using (world_id = current_setting('econmind.beneficial_rent_world', true));
create policy rent_recovery_start_insert on world_v2.test_only_rent_clock_start
  for insert to world_v2_beneficial_rent_source_owner
  with check (world_id = current_setting('econmind.beneficial_rent_world', true));
create trigger rent_clock_immutable before update or delete on world_v2.test_only_rent_clock_start
  for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger rent_clock_no_truncate before truncate on world_v2.test_only_rent_clock_start
  for each statement execute function world_v2.reject_authoritative_history_mutation();

-- The isolated release explicitly starts the test world at Core tick zero.
-- Restarting Node never creates an anchor, renews a permit or changes the rate.
create function world_v2.start_test_only_rent_clock(p_world text)
returns timestamptz language plpgsql security definer set search_path = pg_catalog as $$
declare
  admission world_v2.runtime_opening_admission%rowtype;
  started timestamptz;
begin
  perform world_v2.beneficial_rent_role('world_v2_beneficial_rent_source_publisher');
  if p_world is null or p_world !~ '^WORLD_TEST_ONLY_' then
    raise exception 'BENEFICIAL_RENT_TEST_WORLD_REQUIRED' using errcode='55000';
  end if;
  admission := world_v2.beneficial_rent_admission(p_world);
  if admission.world_id is null then
    raise exception 'BENEFICIAL_RENT_REAL_ADMISSION_REQUIRED' using errcode='55000';
  end if;
  select started_at into started from world_v2.test_only_rent_clock_start
    where world_id=p_world and admission_ref=admission.admission_ref;
  if found then return started; end if;
  if not exists (select 1 from world_v2.world_head where world_id=p_world
                   and world_version=0 and event_sequence=0) then
    raise exception 'BENEFICIAL_RENT_TEST_CLOCK_GENESIS_REQUIRED' using errcode='55000';
  end if;
  insert into world_v2.test_only_rent_clock_start(world_id,admission_ref)
    values (p_world,admission.admission_ref) on conflict (world_id) do nothing;
  select started_at into strict started from world_v2.test_only_rent_clock_start
    where world_id=p_world and admission_ref=admission.admission_ref;
  return started;
end;
$$;

create function world_v2.test_only_rent_elapsed_ms(p_world text)
returns bigint language plpgsql security definer set search_path = pg_catalog as $$
declare elapsed bigint;
begin
  perform world_v2.beneficial_rent_role('world_v2_beneficial_rent_source_reader');
  perform set_config('econmind.beneficial_rent_world',p_world,true);
  select floor(extract(epoch from (clock_timestamp() - started_at))*1000)::bigint
    into strict elapsed from world_v2.test_only_rent_clock_start where world_id=p_world;
  if elapsed < 0 then
    raise exception 'BENEFICIAL_RENT_CLOCK_REGRESSION' using errcode='55000';
  end if;
  return elapsed;
end;
$$;

-- Candidate discovery only. The existing runtime locks and revalidates the
-- immutable source, publication, unpaid lease period, FIFO, and writer fence.
create function world_v2.next_test_only_rent_publication(p_world text,p_worker text,p_after_tick bigint,p_after_command text)
returns table(command_id text,country_id text,lease_id text,period_index text,issued_tick text)
language plpgsql security definer set search_path = pg_catalog as $$
declare admission world_v2.runtime_opening_admission%rowtype;
begin
  perform world_v2.beneficial_rent_role('world_v2_beneficial_rent_source_reader');
  if p_world is null or p_world !~ '^WORLD_TEST_ONLY_' then return; end if;
  admission := world_v2.beneficial_rent_admission(p_world);
  if admission.world_id is null then return; end if;
  return query
    select c.command_id,c.country_id,c.canonical_payload::jsonb->>'leaseId',
           c.canonical_payload::jsonb->>'periodIndex',c.sim_time::text
      from world_v2.postwar_beneficial_rent_publication p
      join world_v2.test_only_rent_clock_start k on k.world_id=p.world_id
       and k.admission_ref=admission.admission_ref
      join world_v2.postwar_beneficial_rent_source s on s.world_id=p.world_id
       and s.registration_ref=p.registration_ref and s.country_id=p.country_id
       and s.admission_ref=admission.admission_ref
      join world_v2.command_submission c on c.world_id=p.world_id and c.command_id=p.command_id
       and c.country_id=p.country_id and c.command_fingerprint=p.command_fingerprint
       and c.sim_time::text=p.clock_sim_time
     where p.world_id=p_world and p.worker_id=p_worker
       and p.clock_binding_ref='TEST_ONLY_RENT_RECOVERY_V1'
       and c.command_type='POSTWAR_BENEFICIAL_HOUSING_RENT_V1' and c.office_id is null
       and statement_timestamp()>=p.valid_from_real and statement_timestamp()<p.valid_until_real
       and not exists (select 1 from world_v2.postwar_beneficial_rent_publication_revocation r
                        where r.world_id=p_world and r.publication_ref=p.publication_ref)
       and not exists (select 1 from world_v2.postwar_beneficial_rent_revocation r
                        where r.world_id=p_world and r.registration_ref=p.registration_ref)
       and not exists (select 1 from world_v2.command_receipt r
                        where r.world_id=p_world and r.command_id=c.command_id)
       and (p_after_tick is null or (c.sim_time,c.command_id)>(p_after_tick,p_after_command))
     order by c.sim_time,c.command_id limit 1;
end;
$$;

alter function world_v2.start_test_only_rent_clock(text) owner to world_v2_beneficial_rent_source_owner;
alter function world_v2.test_only_rent_elapsed_ms(text) owner to world_v2_beneficial_rent_source_owner;
alter function world_v2.next_test_only_rent_publication(text,text,bigint,text) owner to world_v2_beneficial_rent_source_owner;
revoke all on function world_v2.start_test_only_rent_clock(text) from public;
revoke all on function world_v2.test_only_rent_elapsed_ms(text) from public;
revoke all on function world_v2.next_test_only_rent_publication(text,text,bigint,text) from public;
grant execute on function world_v2.start_test_only_rent_clock(text) to world_v2_beneficial_rent_source_publisher;
grant execute on function world_v2.test_only_rent_elapsed_ms(text) to world_v2_beneficial_rent_source_reader;
grant execute on function world_v2.next_test_only_rent_publication(text,text,bigint,text) to world_v2_beneficial_rent_source_reader;
revoke create on schema world_v2 from world_v2_beneficial_rent_source_owner;
commit;
