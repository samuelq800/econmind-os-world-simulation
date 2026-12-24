\set ON_ERROR_STOP on
CREATE SCHEMA preopen_recovery_fixture;
SET search_path=preopen_recovery_fixture,pg_catalog;
CREATE TABLE head(world text PRIMARY KEY, version bigint NOT NULL, events bigint NOT NULL);
CREATE TABLE approval(native_id bigint PRIMARY KEY, world text NOT NULL, holder text NOT NULL, writer_session text NOT NULL, valid_until timestamptz NOT NULL CHECK(isfinite(valid_until)));
CREATE TABLE epoch(world text NOT NULL, n bigint NOT NULL CHECK(n>0), native_id bigint NOT NULL UNIQUE REFERENCES approval(native_id), holder text NOT NULL, writer_session text NOT NULL, issued timestamptz NOT NULL, expires timestamptz NOT NULL, PRIMARY KEY(world,n), CHECK(issued<expires));
CREATE TABLE fact(world text NOT NULL,n bigint NOT NULL,ordinal bigint NOT NULL CHECK(ordinal>0),holder text NOT NULL,renewed timestamptz NOT NULL,expiry timestamptz NOT NULL,PRIMARY KEY(world,n,ordinal),FOREIGN KEY(world,n) REFERENCES epoch(world,n),CHECK(renewed<expiry));
CREATE FUNCTION deny_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable'; END $$;
CREATE TRIGGER immutable_epoch BEFORE UPDATE OR DELETE OR TRUNCATE ON epoch FOR EACH STATEMENT EXECUTE FUNCTION deny_history();
CREATE TRIGGER immutable_fact BEFORE UPDATE OR DELETE OR TRUNCATE ON fact FOR EACH STATEMENT EXECUTE FUNCTION deny_history();
CREATE FUNCTION issue(p_world text,p_native bigint,p_holder text,p_session text,p_now timestamptz,p_ttl interval) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE a approval; prior epoch; f fact; next_n bigint; h head;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_world,0));
 SELECT * INTO STRICT h FROM head WHERE world=p_world FOR UPDATE;
 IF h.version<>0 OR h.events<>0 THEN RAISE EXCEPTION 'not hold'; END IF;
 SELECT * INTO STRICT a FROM approval WHERE native_id=p_native AND world=p_world AND holder=p_holder AND writer_session=p_session;
 IF p_ttl<=interval '0' OR p_now+p_ttl>a.valid_until OR EXISTS(SELECT FROM epoch WHERE native_id=p_native) THEN RAISE EXCEPTION 'permit invalid'; END IF;
 SELECT * INTO prior FROM epoch WHERE world=p_world ORDER BY n DESC LIMIT 1;
 IF FOUND THEN
   SELECT * INTO STRICT f FROM fact WHERE world=p_world AND n=prior.n ORDER BY ordinal DESC LIMIT 1;
   IF p_now<f.expiry THEN RAISE EXCEPTION 'prior active'; END IF;
   IF p_session=prior.writer_session THEN RAISE EXCEPTION 'new writer required'; END IF;
   next_n:=prior.n+1;
 ELSE next_n:=1; END IF;
 INSERT INTO epoch VALUES(p_world,next_n,p_native,p_holder,p_session,p_now,a.valid_until);
 INSERT INTO fact VALUES(p_world,next_n,1,p_holder,p_now,p_now+p_ttl);
 RETURN next_n;
END $$;
CREATE FUNCTION renew(p_world text,p_n bigint,p_session text,p_next bigint,p_now timestamptz,p_ttl interval) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e epoch; f fact; h head;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_world,0));
 SELECT * INTO STRICT h FROM head WHERE world=p_world FOR UPDATE;
 SELECT * INTO STRICT e FROM epoch WHERE world=p_world ORDER BY n DESC LIMIT 1;
 SELECT * INTO STRICT f FROM fact WHERE world=p_world AND n=e.n ORDER BY ordinal DESC LIMIT 1;
 IF h.version<>0 OR h.events<>0 OR e.n<>p_n OR e.writer_session<>p_session OR f.ordinal+1<>p_next OR p_now>=f.expiry OR p_now<=f.renewed OR p_now+p_ttl<=f.expiry OR p_now+p_ttl>e.expires THEN RAISE EXCEPTION 'stale or invalid predecessor'; END IF;
 INSERT INTO fact VALUES(p_world,e.n,p_next,e.holder,p_now,p_now+p_ttl);
END $$;
CREATE FUNCTION fence_allowed(p_world text,p_n bigint,p_session text,p_now timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE((SELECT e.n=p_n AND e.writer_session=p_session AND f.expiry>p_now AND e.expires>p_now AND h.version=0 AND h.events=0 FROM epoch e JOIN head h USING(world) JOIN LATERAL(SELECT expiry FROM fact WHERE world=e.world AND n=e.n ORDER BY ordinal DESC LIMIT 1)f ON true WHERE e.world=p_world ORDER BY e.n DESC LIMIT 1),false)
$$;
INSERT INTO head VALUES('FIXTURE',0,0);
INSERT INTO approval VALUES(1,'FIXTURE','SEOUL','S1','2026-12-24 00:02Z'),(2,'FIXTURE','SEOUL','S2','2026-12-24 00:04Z'),(3,'FIXTURE','SEOUL','S3','2026-12-24 00:06Z');
DO $$ BEGIN
 IF issue('FIXTURE',1,'SEOUL','S1','2026-12-24 00:00Z','30s')<>1 THEN RAISE EXCEPTION 'bad first epoch'; END IF;
 PERFORM renew('FIXTURE',1,'S1',2,'2026-12-24 00:00:20Z','30s');
 IF NOT fence_allowed('FIXTURE',1,'S1','2026-12-24 00:00:40Z') THEN RAISE EXCEPTION 'first lease not live'; END IF;
 BEGIN PERFORM issue('FIXTURE',2,'SEOUL','S2','2026-12-24 00:00:40Z','30s'); RAISE EXCEPTION 'unexpected takeover'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'prior active' THEN RAISE; END IF; END;
 IF issue('FIXTURE',2,'SEOUL','S2','2026-12-24 00:00:51Z','30s')<>2 THEN RAISE EXCEPTION 'bad successor'; END IF;
 IF fence_allowed('FIXTURE',1,'S1','2026-12-24 00:00:52Z') OR NOT fence_allowed('FIXTURE',2,'S2','2026-12-24 00:00:52Z') THEN RAISE EXCEPTION 'fencing'; END IF;
 BEGIN PERFORM renew('FIXTURE',1,'S1',3,'2026-12-24 00:00:52Z','30s'); RAISE EXCEPTION 'unexpected stale renew'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'stale or invalid predecessor' THEN RAISE; END IF; END;
 PERFORM renew('FIXTURE',2,'S2',2,'2026-12-24 00:01:10Z','30s');
 BEGIN PERFORM issue('FIXTURE',2,'SEOUL','S2','2026-12-24 00:01:41Z','30s'); RAISE EXCEPTION 'unexpected replay'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'permit invalid' THEN RAISE; END IF; END;
 BEGIN UPDATE epoch SET expires=expires+interval '1s' WHERE n=1; RAISE EXCEPTION 'unexpected edit'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'immutable' THEN RAISE; END IF; END;
 BEGIN DELETE FROM fact WHERE n=1; RAISE EXCEPTION 'unexpected delete'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'immutable' THEN RAISE; END IF; END;
 UPDATE head SET version=1 WHERE world='FIXTURE';
 BEGIN PERFORM issue('FIXTURE',3,'SEOUL','S3','2026-12-24 00:01:41Z','30s'); RAISE EXCEPTION 'unexpected poststart'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'not hold' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM epoch)<>2 OR (SELECT count(*) FROM fact)<>4 THEN RAISE EXCEPTION 'history count'; END IF;
END $$;
SELECT 'SYNTHETIC_EPOCH_FIXTURE_PASS',version(),(SELECT count(*) FROM epoch),(SELECT count(*) FROM fact);
