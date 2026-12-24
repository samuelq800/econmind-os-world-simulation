\set ON_ERROR_STOP on
CREATE SCHEMA world_v2;
CREATE TABLE world_v2.world_head(world_id text PRIMARY KEY, world_version bigint NOT NULL, event_sequence bigint NOT NULL);
create table world_v2.world_writer_lease (
  world_id text primary key references world_v2.world_head (world_id),
  holder_id text not null
    check (holder_id ~ '^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$'),
  fencing_token bigint not null check (fencing_token > 0),
  acquired_at_real timestamptz not null,
  renewed_at_real timestamptz not null,
  lease_expires_at_real timestamptz not null,
  check (acquired_at_real <= renewed_at_real),
  check (renewed_at_real < lease_expires_at_real)
);

comment on table world_v2.world_writer_lease is
  'V09.1 operational per-World lease and monotonically increasing fencing state; it is not SimTime or replay history';

create function world_v2.validate_world_writer_lease_transition()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.fencing_token <> 1 then
      raise exception 'initial World writer lease must begin at fencing token 1'
        using errcode = '23514';
    end if;
    if new.acquired_at_real <> new.renewed_at_real then
      raise exception 'initial World writer lease must have equal acquired and renewed timestamps'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if new.world_id is distinct from old.world_id then
    raise exception 'World writer lease identity is immutable'
      using errcode = '55000';
  end if;

  if new.fencing_token = old.fencing_token then
    if new.holder_id is distinct from old.holder_id
       or new.acquired_at_real is distinct from old.acquired_at_real then
      raise exception 'lease renewal cannot replace the current holder or acquisition'
        using errcode = '55000';
    end if;
    if new.renewed_at_real < old.renewed_at_real
       or new.lease_expires_at_real <= old.lease_expires_at_real then
      raise exception 'lease renewal must advance time and extend expiry monotonically'
        using errcode = '55000';
    end if;
    return new;
  end if;

  if new.fencing_token = old.fencing_token + 1 then
    if new.acquired_at_real < old.lease_expires_at_real
       or new.renewed_at_real <> new.acquired_at_real then
      raise exception 'lease takeover requires expiry and a new acquisition timestamp'
        using errcode = '55000';
    end if;
    return new;
  end if;

  raise exception 'World writer fencing token must be unchanged for renewal or increase by one for takeover'
    using errcode = '55000';
end;
$$;

create trigger world_writer_lease_transition_is_guarded
before insert or update on world_v2.world_writer_lease
for each row execute function world_v2.validate_world_writer_lease_transition();

comment on trigger world_writer_lease_transition_is_guarded on world_v2.world_writer_lease is
  'Rejects token reuse, token regression and non-expired takeover; V09.2 must still call the transaction guard below';

create function world_v2.acquire_world_writer_lease(
  p_world_id text,
  p_holder_id text,
  p_observed_at_real timestamptz,
  p_lease_duration_milliseconds bigint
)
returns table (
  world_id text,
  holder_id text,
  fencing_token bigint,
  acquired_at_real timestamptz,
  renewed_at_real timestamptz,
  lease_expires_at_real timestamptz,
  acquisition_kind text
)
language plpgsql
as $$
declare
  candidate_expires_at_real timestamptz;
  locked_lease world_v2.world_writer_lease%rowtype;
begin
  if p_world_id is null
     or p_world_id !~ '^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$' then
    raise exception 'World writer lease requires a canonical World ID'
      using errcode = '23514';
  end if;
  if p_holder_id is null
     or p_holder_id !~ '^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$' then
    raise exception 'World writer lease requires a canonical Worker ID'
      using errcode = '23514';
  end if;
  if p_observed_at_real is null or p_lease_duration_milliseconds is null
     or p_lease_duration_milliseconds <= 0 then
    raise exception 'World writer lease requires explicit positive operational duration'
      using errcode = '23514';
  end if;

  candidate_expires_at_real :=
    p_observed_at_real + p_lease_duration_milliseconds * interval '1 millisecond';

  insert into world_v2.world_writer_lease (
    world_id,
    holder_id,
    fencing_token,
    acquired_at_real,
    renewed_at_real,
    lease_expires_at_real
  ) values (
    p_world_id,
    p_holder_id,
    1,
    p_observed_at_real,
    p_observed_at_real,
    candidate_expires_at_real
  )
  on conflict on constraint world_writer_lease_pkey do nothing
  returning * into locked_lease;

  if found then
    return query
      select
        locked_lease.world_id,
        locked_lease.holder_id,
        locked_lease.fencing_token,
        locked_lease.acquired_at_real,
        locked_lease.renewed_at_real,
        locked_lease.lease_expires_at_real,
        'ACQUIRED'::text;
    return;
  end if;

  select *
    into locked_lease
    from world_v2.world_writer_lease
    where world_writer_lease.world_id = p_world_id
    for update;

  if not found then
    raise exception 'World writer lease vanished during acquisition'
      using errcode = '55000';
  end if;

  if locked_lease.holder_id = p_holder_id
     and locked_lease.lease_expires_at_real > p_observed_at_real then
    if candidate_expires_at_real <= locked_lease.lease_expires_at_real then
      raise exception 'lease renewal must extend the active expiry monotonically'
        using errcode = '23514';
    end if;
    if p_observed_at_real < locked_lease.renewed_at_real then
      raise exception 'lease renewal cannot move operational time backward'
        using errcode = '23514';
    end if;
    update world_v2.world_writer_lease
      set renewed_at_real = p_observed_at_real,
          lease_expires_at_real = candidate_expires_at_real
      where world_writer_lease.world_id = p_world_id
      returning * into locked_lease;
    return query
      select
        locked_lease.world_id,
        locked_lease.holder_id,
        locked_lease.fencing_token,
        locked_lease.acquired_at_real,
        locked_lease.renewed_at_real,
        locked_lease.lease_expires_at_real,
        'RENEWED'::text;
    return;
  end if;

  if locked_lease.lease_expires_at_real > p_observed_at_real then
    raise exception 'WORLD_WRITER_LEASE_HELD'
      using errcode = '55000';
  end if;
  if locked_lease.fencing_token = 9223372036854775807 then
    raise exception 'World writer fencing token is exhausted'
      using errcode = '22003';
  end if;

  update world_v2.world_writer_lease
    set holder_id = p_holder_id,
        fencing_token = locked_lease.fencing_token + 1,
        acquired_at_real = p_observed_at_real,
        renewed_at_real = p_observed_at_real,
        lease_expires_at_real = candidate_expires_at_real
    where world_writer_lease.world_id = p_world_id
    returning * into locked_lease;
  return query
    select
      locked_lease.world_id,
      locked_lease.holder_id,
      locked_lease.fencing_token,
      locked_lease.acquired_at_real,
      locked_lease.renewed_at_real,
      locked_lease.lease_expires_at_real,
      'TAKEN_OVER'::text;
end;
$$;

comment on function world_v2.acquire_world_writer_lease(text, text, timestamptz, bigint) is
  'Atomically acquires, renews or takes over the operational lease using explicit wall time; no SimTime or economic fact is changed';

create function world_v2.assert_world_writer_commit_guard(
  p_world_id text,
  p_holder_id text,
  p_fencing_token bigint,
  p_expected_world_version bigint,
  p_observed_at_real timestamptz
)
returns table (
  world_version bigint,
  event_sequence bigint
)
language plpgsql
as $$
declare
  locked_lease world_v2.world_writer_lease%rowtype;
  locked_head world_v2.world_head%rowtype;
begin
  if p_world_id is null
     or p_holder_id is null
     or p_fencing_token is null
     or p_fencing_token <= 0
     or p_expected_world_version is null
     or p_expected_world_version < 0
     or p_observed_at_real is null then
    raise exception 'World writer commit guard requires complete canonical inputs'
      using errcode = '23514';
  end if;

  select *
    into locked_lease
    from world_v2.world_writer_lease
    where world_writer_lease.world_id = p_world_id
    for update;
  if not found then
    raise exception 'WORLD_WRITER_LEASE_MISSING'
      using errcode = '55000';
  end if;
  if locked_lease.lease_expires_at_real <= p_observed_at_real then
    raise exception 'WORLD_WRITER_LEASE_EXPIRED'
      using errcode = '55000';
  end if;
  if locked_lease.holder_id <> p_holder_id
     or locked_lease.fencing_token <> p_fencing_token then
    raise exception 'WORLD_WRITER_FENCE_STALE'
      using errcode = '55000';
  end if;

  select *
    into locked_head
    from world_v2.world_head
    where world_head.world_id = p_world_id
    for update;
  if not found then
    raise exception 'WORLD_HEAD_MISSING'
      using errcode = '23503';
  end if;
  if locked_head.world_version <> p_expected_world_version then
    raise exception 'WORLD_VERSION_MISMATCH'
      using errcode = '55000';
  end if;

  return query select locked_head.world_version, locked_head.event_sequence;
end;
$$;

comment on function world_v2.assert_world_writer_commit_guard(text, text, bigint, bigint, timestamptz) is
  'Locks lease then World head and rejects stale holder, fence, expiry or WorldVersion before V09.2 atomic economic commit';
CREATE SCHEMA epoch_fixture;
CREATE TABLE epoch_fixture.permit(world_id text, epoch bigint CHECK(epoch>0), native_id bigint UNIQUE NOT NULL, registration_ref text UNIQUE NOT NULL, holder_id text NOT NULL, writer_session text NOT NULL, issue_until timestamptz NOT NULL, authority_until timestamptz NOT NULL, PRIMARY KEY(world_id,epoch), CHECK(issue_until<=authority_until));
CREATE TABLE epoch_fixture.registration(world_id text, epoch bigint, native_id bigint UNIQUE NOT NULL, registration_ref text UNIQUE NOT NULL, holder_id text NOT NULL, writer_session text NOT NULL, PRIMARY KEY(world_id,epoch), FOREIGN KEY(world_id,epoch) REFERENCES epoch_fixture.permit(world_id,epoch));
CREATE TABLE epoch_fixture.fact(world_id text, epoch bigint, ordinal bigint CHECK(ordinal>0), registration_ref text NOT NULL, holder_id text NOT NULL, fencing_token bigint NOT NULL CHECK(fencing_token=epoch), acquired timestamptz NOT NULL, renewed timestamptz NOT NULL, expiry timestamptz NOT NULL, PRIMARY KEY(world_id,epoch,ordinal), FOREIGN KEY(world_id,epoch) REFERENCES epoch_fixture.registration(world_id,epoch), CHECK((ordinal=1)=(acquired=renewed) AND acquired<=renewed AND renewed<expiry));
CREATE FUNCTION epoch_fixture.deny_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable'; END $$;
CREATE TRIGGER permit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON epoch_fixture.permit FOR EACH STATEMENT EXECUTE FUNCTION epoch_fixture.deny_history();
CREATE TRIGGER registration_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON epoch_fixture.registration FOR EACH STATEMENT EXECUTE FUNCTION epoch_fixture.deny_history();
CREATE TRIGGER fact_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON epoch_fixture.fact FOR EACH STATEMENT EXECUTE FUNCTION epoch_fixture.deny_history();

-- Isolated adapter fixture: actual v09.1 lease/fencing schema above is unmodified;
-- approval and session identity here are synthetic; never deploy this function.
CREATE FUNCTION epoch_fixture.issue(p_world text,p_epoch bigint,p_native bigint,p_ref text,p_session text,p_ttl_ms bigint)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE a epoch_fixture.permit; prev epoch_fixture.registration; f epoch_fixture.fact; l world_v2.world_writer_lease; h world_v2.world_head; result record; at timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_world,42));
 SELECT * INTO l FROM world_v2.world_writer_lease WHERE world_id=p_world FOR UPDATE;
 SELECT * INTO STRICT h FROM world_v2.world_head WHERE world_id=p_world FOR UPDATE;
 SELECT * INTO STRICT a FROM epoch_fixture.permit WHERE world_id=p_world AND epoch=p_epoch AND native_id=p_native AND registration_ref=p_ref AND writer_session=p_session;
 at := date_trunc('milliseconds',clock_timestamp());
 IF h.world_version<>0 OR h.event_sequence<>0 OR at>=a.issue_until OR at+p_ttl_ms*interval '1ms'>a.authority_until OR p_ttl_ms<1000 THEN RAISE EXCEPTION 'not authorized'; END IF;
 SELECT * INTO prev FROM epoch_fixture.registration WHERE world_id=p_world ORDER BY epoch DESC LIMIT 1;
 IF FOUND THEN
   SELECT * INTO STRICT f FROM epoch_fixture.fact WHERE world_id=p_world AND epoch=prev.epoch ORDER BY ordinal DESC LIMIT 1;
   IF p_epoch<>prev.epoch+1 OR p_session=prev.writer_session OR l.fencing_token<>prev.epoch OR l.holder_id<>f.holder_id OR (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real) IS DISTINCT FROM (f.acquired,f.renewed,f.expiry) OR at<l.lease_expires_at_real THEN RAISE EXCEPTION 'prior not expired or stale'; END IF;
 ELSE
   IF p_epoch<>1 OR l.world_id IS NOT NULL THEN RAISE EXCEPTION 'unrecognized lineage'; END IF;
 END IF;
 SELECT * INTO STRICT result FROM world_v2.acquire_world_writer_lease(p_world,a.holder_id,at,p_ttl_ms);
 IF result.fencing_token<>p_epoch OR result.acquisition_kind NOT IN ('ACQUIRED','TAKEN_OVER') THEN RAISE EXCEPTION 'unexpected acquisition'; END IF;
 INSERT INTO epoch_fixture.registration VALUES(p_world,p_epoch,p_native,p_ref,a.holder_id,p_session);
 INSERT INTO epoch_fixture.fact VALUES(p_world,p_epoch,1,p_ref,result.holder_id,result.fencing_token,result.acquired_at_real,result.renewed_at_real,result.lease_expires_at_real);
 RETURN result.fencing_token;
END $$;
CREATE FUNCTION epoch_fixture.renew(p_world text,p_epoch bigint,p_ref text,p_session text,p_next bigint,p_ttl_ms bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE a epoch_fixture.permit; r epoch_fixture.registration; f epoch_fixture.fact; l world_v2.world_writer_lease; result record; h record; at timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_world,42));
 SELECT * INTO STRICT r FROM epoch_fixture.registration WHERE world_id=p_world ORDER BY epoch DESC LIMIT 1;
 SELECT * INTO STRICT a FROM epoch_fixture.permit WHERE world_id=p_world AND epoch=r.epoch;
 IF r.epoch<>p_epoch OR r.registration_ref<>p_ref OR r.writer_session<>p_session THEN RAISE EXCEPTION 'stale epoch'; END IF;
 SELECT * INTO STRICT h FROM world_v2.assert_world_writer_commit_guard(p_world,r.holder_id,p_epoch,0,clock_timestamp());
 SELECT * INTO STRICT l FROM world_v2.world_writer_lease WHERE world_id=p_world;
 SELECT * INTO STRICT f FROM epoch_fixture.fact WHERE world_id=p_world AND epoch=p_epoch ORDER BY ordinal DESC LIMIT 1;
 at := date_trunc('milliseconds',clock_timestamp());
 IF h.event_sequence<>0 OR p_next<>f.ordinal+1 OR at>=l.lease_expires_at_real OR at<=f.renewed OR at+p_ttl_ms*interval '1ms'<=l.lease_expires_at_real OR at+p_ttl_ms*interval '1ms'>a.authority_until OR (l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real) IS DISTINCT FROM (f.acquired,f.renewed,f.expiry) THEN RAISE EXCEPTION 'exact predecessor denied'; END IF;
 SELECT * INTO STRICT result FROM world_v2.acquire_world_writer_lease(p_world,r.holder_id,at,p_ttl_ms);
 IF result.fencing_token<>p_epoch OR result.acquisition_kind<>'RENEWED' THEN RAISE EXCEPTION 'renew mismatch'; END IF;
 INSERT INTO epoch_fixture.fact VALUES(p_world,p_epoch,p_next,p_ref,result.holder_id,result.fencing_token,result.acquired_at_real,result.renewed_at_real,result.lease_expires_at_real);
END $$;
INSERT INTO world_v2.world_head VALUES('WORLD_FIXTURE',0,0);
INSERT INTO epoch_fixture.permit VALUES
('WORLD_FIXTURE',1,11,'REG1','SEOUL','S1',clock_timestamp()+interval '10s',clock_timestamp()+interval '30s'),
('WORLD_FIXTURE',2,12,'REG2','SEOUL','S2',clock_timestamp()+interval '10s',clock_timestamp()+interval '30s');
DO $$ BEGIN
 IF epoch_fixture.issue('WORLD_FIXTURE',1,11,'REG1','S1',1000)<>1 THEN RAISE EXCEPTION 'first'; END IF;
 PERFORM pg_sleep(0.1);
 PERFORM epoch_fixture.renew('WORLD_FIXTURE',1,'REG1','S1',2,1200);
 BEGIN PERFORM epoch_fixture.issue('WORLD_FIXTURE',2,12,'REG2','S2',1000); RAISE EXCEPTION 'unexpected active takeover'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'prior not expired or stale' THEN RAISE; END IF; END;
 PERFORM pg_sleep(1.3);
 IF epoch_fixture.issue('WORLD_FIXTURE',2,12,'REG2','S2',1200)<>2 THEN RAISE EXCEPTION 'second'; END IF;
 BEGIN PERFORM epoch_fixture.renew('WORLD_FIXTURE',1,'REG1','S1',3,2000); RAISE EXCEPTION 'unexpected stale renew'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'stale epoch' THEN RAISE; END IF; END;
 PERFORM pg_sleep(0.1);
 PERFORM epoch_fixture.renew('WORLD_FIXTURE',2,'REG2','S2',2,1500);
 IF (SELECT fencing_token FROM world_v2.world_writer_lease WHERE world_id='WORLD_FIXTURE')<>2 OR (SELECT count(*) FROM epoch_fixture.fact)<>4 THEN RAISE EXCEPTION 'unexpected final state'; END IF;
 IF NOT EXISTS(SELECT 1 FROM world_v2.world_head WHERE world_id='WORLD_FIXTURE' AND world_version=0 AND event_sequence=0) THEN RAISE EXCEPTION 'unexpected world change'; END IF;
 BEGIN PERFORM world_v2.assert_world_writer_commit_guard('WORLD_FIXTURE','SEOUL',1,0,clock_timestamp()); RAISE EXCEPTION 'unexpected stale guard'; EXCEPTION WHEN SQLSTATE '55000' THEN IF SQLERRM<>'WORLD_WRITER_FENCE_STALE' THEN RAISE; END IF; END;
END $$;
SELECT 'EXACT_V09_1_LEASE_EPOCH_ADAPTER_PASS', (SELECT count(*) FROM epoch_fixture.registration), (SELECT count(*) FROM epoch_fixture.fact), (SELECT fencing_token FROM world_v2.world_writer_lease);

