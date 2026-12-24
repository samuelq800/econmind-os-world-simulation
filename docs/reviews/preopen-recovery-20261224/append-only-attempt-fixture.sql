-- Disposable synthetic evidence only: not a production installation, role, permit, or issuer.
-- Time and approval values are synthetic here. A real native issuer must validate actual
-- protected approval, target, host, session, current source and database clock.
create schema attempt_fixture;
create table attempt_fixture.approval(
 native_id bigint primary key, world text not null, epoch bigint not null,
 ref text unique not null, writer text not null, issue_from timestamptz not null,
 issue_until timestamptz not null, authority_until timestamptz not null,
 digest text unique not null, check(issue_from<issue_until and issue_until<=authority_until)
);
create table attempt_fixture.attempt(
 world text not null, epoch bigint not null check(epoch>0), n bigint not null check(n>0),
 native_id bigint unique not null references attempt_fixture.approval(native_id),
 ref text unique not null, writer text not null, issue_from timestamptz not null,
 issue_until timestamptz not null, authority_until timestamptz not null, digest text unique not null,
 primary key(world,epoch,n), unique(world,epoch,native_id), check(issue_from<issue_until and issue_until<=authority_until)
);
create table attempt_fixture.registration(
 world text not null,epoch bigint not null, native_id bigint unique not null, ref text unique not null,
 writer text not null, lease_expiry timestamptz not null,
 primary key(world,epoch),foreign key(world,epoch,native_id) references attempt_fixture.attempt(world,epoch,native_id)
);
create function attempt_fixture.deny() returns trigger language plpgsql as $$begin raise exception 'immutable' using errcode='55000';end$$;
create trigger attempt_immutable before update or delete or truncate on attempt_fixture.attempt for each statement execute function attempt_fixture.deny();
create trigger reg_immutable before update or delete or truncate on attempt_fixture.registration for each statement execute function attempt_fixture.deny();
create function attempt_fixture.issue(p_native bigint,p_at timestamptz) returns bigint language plpgsql as $$
declare a attempt_fixture.approval; prior attempt_fixture.registration; n bigint;
begin
 select * into strict a from attempt_fixture.approval where native_id=p_native;
 perform pg_advisory_xact_lock(hashtextextended(a.world,91));
 select * into prior from attempt_fixture.registration where world=a.world order by epoch desc limit 1;
 if a.epoch<>coalesce(prior.epoch,0)+1 or (prior.world is not null and prior.lease_expiry>p_at)
    or p_at<a.issue_from or p_at>=a.issue_until then raise exception 'not eligible'; end if;
 if exists(select from attempt_fixture.attempt where native_id=p_native or digest=a.digest) then raise exception 'approval replay'; end if;
 if exists(select from attempt_fixture.attempt where world=a.world and epoch=a.epoch and issue_until>p_at) then raise exception 'active attempt'; end if;
 select coalesce(max(t.n),0)+1 into n from attempt_fixture.attempt t where t.world=a.world and t.epoch=a.epoch;
 insert into attempt_fixture.attempt values(a.world,a.epoch,n,a.native_id,a.ref,a.writer,a.issue_from,a.issue_until,a.authority_until,a.digest);
 return n;
end $$;
create function attempt_fixture.register(p_native bigint,p_writer text,p_at timestamptz,p_ttl interval) returns bigint language plpgsql as $$
declare a attempt_fixture.attempt; prior attempt_fixture.registration; latest bigint;
begin
 select * into strict a from attempt_fixture.attempt where native_id=p_native;
 perform pg_advisory_xact_lock(hashtextextended(a.world,91));
 select * into prior from attempt_fixture.registration where world=a.world order by epoch desc limit 1;
 select max(n) into latest from attempt_fixture.attempt where world=a.world and epoch=a.epoch;
 if a.n<>latest or a.writer<>p_writer or a.epoch<>coalesce(prior.epoch,0)+1 or
    (prior.world is not null and prior.lease_expiry>p_at) or
    p_at<a.issue_from or p_at>=a.issue_until or p_ttl<=interval '0' or p_at+p_ttl>a.authority_until
 then raise exception 'register denied';end if;
 insert into attempt_fixture.registration values(a.world,a.epoch,a.native_id,a.ref,a.writer,p_at+p_ttl);
 return a.epoch;
end $$;
insert into attempt_fixture.approval values
(11,'FIX',1,'REG_1A','W1','2026-01-01 00:00Z','2026-01-01 00:01Z','2026-01-01 01:00Z','A'),
(12,'FIX',1,'REG_1B','W2','2026-01-01 00:00Z','2026-01-01 00:03Z','2026-01-01 01:00Z','B'),
(13,'FIX',2,'REG_2A','W3','2026-01-01 00:02Z','2026-01-01 00:05Z','2026-01-01 01:00Z','C'),
(14,'FIX',2,'REG_2B','W4','2026-01-01 00:04Z','2026-01-01 00:08Z','2026-01-01 01:00Z','D');
do $$ begin
 if attempt_fixture.issue(11,'2026-01-01 00:00:00Z')<>1 then raise exception 'first attempt';end if;
 begin perform attempt_fixture.issue(12,'2026-01-01 00:00:30Z');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'active attempt' then raise;end if;end;
 if attempt_fixture.issue(12,'2026-01-01 00:01:01Z')<>2 then raise exception 'same epoch retry not append';end if;
 begin perform attempt_fixture.register(11,'W1','2026-01-01 00:01:02Z','30s');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'register denied' then raise;end if;end;
 if attempt_fixture.register(12,'W2','2026-01-01 00:01:05Z','60s')<>1 then raise exception 'registration epoch moved';end if;
 begin perform attempt_fixture.register(12,'W2','2026-01-01 00:01:06Z','60s');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'register denied' then raise;end if;end;
 begin perform attempt_fixture.issue(13,'2026-01-01 00:02:00Z');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'not eligible' then raise;end if;end;
 if attempt_fixture.issue(13,'2026-01-01 00:02:06Z')<>1 then raise exception 'next epoch attempt';end if;
 if attempt_fixture.issue(14,'2026-01-01 00:05:01Z')<>2 then raise exception 'next epoch retry';end if;
 begin perform attempt_fixture.register(13,'W3','2026-01-01 00:05:02Z','30s');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'register denied' then raise;end if;end;
 if attempt_fixture.register(14,'W4','2026-01-01 00:05:05Z','30s')<>2 then raise exception 'epoch2';end if;
 begin update attempt_fixture.attempt set issue_until=issue_until+interval '1s';raise exception 'unexpected';exception when sqlstate '55000' then if sqlerrm<>'immutable' then raise;end if;end;
 if (select count(*) from attempt_fixture.attempt)<>4 or (select count(*) from attempt_fixture.registration)<>2 then raise exception 'history';end if;
end $$;
select 'SYNTHETIC_APPEND_ONLY_ATTEMPTS_PASS' as marker,(select count(*)::int from attempt_fixture.attempt) as attempts,(select count(*)::int from attempt_fixture.registration) as registrations;
