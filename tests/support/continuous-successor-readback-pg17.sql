-- Run only in the empty CI cluster, before the ordinary owner fixture.
BEGIN;
DO $$BEGIN
 IF current_setting('cluster_name') <> 'econmind_continuous_disposable'
    OR current_setting('server_version_num')::integer / 10000 <> 17
    OR to_regnamespace('world_v2') IS NOT NULL OR to_regnamespace('private') IS NOT NULL
 THEN RAISE EXCEPTION 'EMPTY_DISPOSABLE_PG17_REQUIRED'; END IF;
END$$;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA private;
CREATE SCHEMA world_v2;
CREATE TABLE private.season1_continuous_ticket(
 world_id text PRIMARY KEY,registration_ref text,due_adapter_sha256 text,
 worker_pid integer,worker_backend_start timestamptz,worker_oid oid,worker_role name,
 server_start timestamptz,valid_from timestamptz,valid_until timestamptz
);
CREATE TABLE private.season1_continuous_domain_family(
 world_id text,family_id text,registration_ref text,due_adapter_sha256 text,verifier_sha256 text
);
CREATE FUNCTION world_v2.assert_continuous_social_match_registration(text,text,text,boolean)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN RAISE EXCEPTION 'MUST_NOT_CALL'; END$$;
REVOKE ALL ON FUNCTION world_v2.assert_continuous_social_match_registration(text,text,text,boolean) FROM PUBLIC;
CREATE FUNCTION world_v2.process_continuous_due_head(text,text,bigint,text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN RAISE EXCEPTION 'MUST_NOT_CALL'; END$$;
CREATE FUNCTION world_v2.observe_continuous_host_pulse(text,text,bigint)
 RETURNS text LANGUAGE sql SECURITY DEFINER AS $$SELECT 'wrong type'::text$$;
CREATE TEMP VIEW audit_result AS
-- INSERT_READBACK_HERE
DO $$BEGIN
 IF (SELECT count(*) FROM audit_result)<>12
    OR (SELECT count(*) FROM audit_result WHERE definition_check='MISSING')<>9
    OR (SELECT count(*) FROM audit_result WHERE binding_check='NO_VISIBLE_FAMILY')<>6
    OR (SELECT count(*) FROM audit_result WHERE binding_check='NO_VISIBLE_TICKET')<>4
    OR (SELECT definition_check FROM audit_result WHERE component='DUE') IS DISTINCT FROM 'UNEXPECTED_CLIENT_EXECUTE'
    OR (SELECT definition_check FROM audit_result WHERE component='PULSE') IS DISTINCT FROM 'OWNER_OR_SIGNATURE_MISMATCH'
    OR (SELECT definition_check FROM audit_result WHERE component='SOCIAL_MATCH') IS DISTINCT FROM 'CATALOG_ONLY'
 THEN RAISE EXCEPTION 'INITIAL_DIAGNOSTICS_FAILED'; END IF;
END$$;
INSERT INTO private.season1_continuous_ticket(world_id,registration_ref,due_adapter_sha256)
 VALUES('WORLD_POSTWAR_GCU_OPENING_20261029_V1','FIXTURE','ADAPTER');
INSERT INTO private.season1_continuous_domain_family
 SELECT world_id,'SOCIAL_MATCH',registration_ref,due_adapter_sha256,'stale'
 FROM private.season1_continuous_ticket;
DO $$BEGIN
 IF (SELECT count(*) FROM audit_result WHERE binding_check='WORKER_NOT_CURRENT')<>4
    OR (SELECT binding_check FROM audit_result WHERE component='SOCIAL_MATCH') IS DISTINCT FROM 'PIN_MISMATCH'
 THEN RAISE EXCEPTION 'STALE_BINDING_NOT_DETECTED'; END IF;
END$$;
ROLLBACK;
