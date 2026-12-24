-- TEST_ONLY. The disposable PG16 harness supplies the roles and a synthetic
-- authority row. No production migration, login grant or startup hook.
begin;
do $$
begin
  if current_database() <> 'preopen_test_only' or
     current_setting('listen_addresses') <> '' or
     current_setting('server_version_num') <> '160015' or
     to_regclass('preopen_test.authority') is null then
    raise exception 'DISPOSABLE_PREOPEN_FIXTURE_REQUIRED';
  end if;
end $$;

-- These locks are held to transaction end. Revocation updates this same row.
-- The custody owner alone has access to the head and the control source.
set local role preopen_test_custody;
create function preopen_test.lock_control(p_world text)
returns preopen_test.authority language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
declare a preopen_test.authority;
begin
  select * into strict a from preopen_test.authority where world_id=p_world for update;
  return a;
end $$;
create function preopen_test.lock_zero_head(p_world text)
returns void language plpgsql security definer
set search_path = pg_catalog, pg_temp as $$
begin
  perform 1 from world_v2.world_head
   where world_id=p_world and world_version=0 and event_sequence=0 for share;
  if not found then raise exception 'PREOPEN_HEAD_REQUIRED' using errcode='55000'; end if;
end $$;
revoke all on function preopen_test.lock_control(text),preopen_test.lock_zero_head(text) from public;
grant execute on function preopen_test.lock_control(text),preopen_test.lock_zero_head(text)
  to preopen_test_operator;

-- One existing, external authorization per World. Step 0 consumes its one-shot
-- registration. A lost response is resolved by independent reads, never a retry.
create table preopen_test.fact (
  world_id text not null, ordinal bigint not null check(ordinal>=0),
  approval text not null, binding bytea not null, holder_id text not null,
  recorded_at timestamptz not null, fencing_token bigint,
  acquired_at_real timestamptz, renewed_at_real timestamptz, lease_expires_at_real timestamptz,
  -- This second constraint prevents combining two steps in one transaction.
  -- Only the World and ordinal identify a receipt across transactions.
  written_in xid8 not null default pg_current_xact_id(),
  primary key(world_id,ordinal), unique(world_id,written_in),
  check(case when ordinal=0 then
    num_nonnulls(fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)=0
  else num_nulls(fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)=0
    and fencing_token=1 and acquired_at_real<=renewed_at_real
    and renewed_at_real<lease_expires_at_real end)
);
create trigger fact_immutable before update or delete on preopen_test.fact
  for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger fact_no_truncate before truncate on preopen_test.fact
  for each statement execute function world_v2.reject_authoritative_history_mutation();
grant select,insert on preopen_test.fact to preopen_test_operator;

set local role preopen_test_operator;
create function preopen_test.transition(p_world text,p_approval text,p_ordinal bigint)
returns void language plpgsql security definer
set search_path = pg_catalog, pg_temp set timezone = 'UTC' set datestyle = 'ISO, YMD' as $$
declare
  a preopen_test.authority;
  prior preopen_test.fact;
  l world_v2.world_writer_lease;
  binding_hash bytea;
  at_real timestamptz;
  until_real timestamptz;
begin
  if current_setting('transaction_isolation') <> 'read committed' or
     p_ordinal is null or p_ordinal<0 or p_world !~ '^WORLD_TEST_ONLY_[A-Z0-9]+$' then
    raise exception 'PREOPEN_INPUT_REQUIRED' using errcode='22023';
  end if;
  a := preopen_test.lock_control(p_world);
  if (a.approval=p_approval and a.mode='PREOPEN' and a.intake='CLOSED' and a.hold
      and a.execution='CONTINUOUS' and a.recovery='CLEAR' and not a.revoked
      and a.verified_rows=490 and a.distinct_keys=490 and a.different_rows=0
      and a.no_prior_lineage and a.witness_digest ~ '^[a-f0-9]{64}$'
      and a.session_pid=pg_backend_pid() and a.server_start=pg_postmaster_start_time()
      and system_user='scram-sha-256:'||session_user
      and exists(select from pg_roles r where r.oid=a.login_oid and r.rolname=a.login_name
        and r.rolname=session_user and r.rolcanlogin and not (r.rolsuper or r.rolinherit or
        r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls)
        and not exists(select from pg_auth_members m where m.member=r.oid))) is not true then
    raise exception 'PREOPEN_CURRENT_AUTHORITY_REQUIRED' using errcode='42501';
  end if;
  -- Keep the existing lease -> head lock order. On first use the authority
  -- lock serializes the empty case. INSERT has no conflict/takeover branch.
  select * into l from world_v2.world_writer_lease where world_id=p_world for update;
  perform preopen_test.lock_zero_head(p_world);
  select * into prior from preopen_test.fact where world_id=p_world order by ordinal desc limit 1;
  binding_hash := sha256(convert_to(to_jsonb(a)::text,'UTF8'));
  at_real := date_trunc('milliseconds',clock_timestamp());
  until_real := at_real + a.ttl_ms * interval '1 millisecond';
  if (a.valid_from<=at_real and until_real<=a.valid_until and until_real>at_real
      and p_ordinal=coalesce(prior.ordinal+1,0)
      and (p_ordinal=0 or (prior.binding=binding_hash and prior.recorded_at<=at_real))
      and (case when p_ordinal<2 then l.world_id is null else
        l.holder_id=a.holder_id and l.fencing_token=1 and l.lease_expires_at_real>at_real
        and until_real>l.lease_expires_at_real and
        (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real)=
        (prior.acquired_at_real,prior.renewed_at_real,prior.lease_expires_at_real) end)) is not true then
    raise exception 'PREOPEN_EXACT_PREDECESSOR_REQUIRED' using errcode='55000';
  end if;
  if p_ordinal=1 then
    insert into world_v2.world_writer_lease
      (world_id,holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real)
      values(p_world,a.holder_id,1,at_real,at_real,until_real) returning * into strict l;
  elsif p_ordinal>1 then
    update world_v2.world_writer_lease set renewed_at_real=at_real, lease_expires_at_real=until_real
      where world_id=p_world and holder_id=a.holder_id and fencing_token=1
        and lease_expires_at_real>clock_timestamp() returning * into strict l;
  end if;
  insert into preopen_test.fact(world_id,ordinal,approval,binding,holder_id,recorded_at,
    fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real) values(p_world,p_ordinal,a.approval,binding_hash,a.holder_id,
    at_real,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real);
end $$;
revoke all on function preopen_test.transition(text,text,bigint) from public;
commit;
