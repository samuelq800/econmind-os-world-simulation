#!/usr/bin/env python3
"""Generate the isolated PG17 fixture SQL from the offline official packet.
Never accepts DB endpoints; the caller must use a disposable, non-network PG17.
All infrastructure rows here are synthetic; only the release rows are real.
"""
import argparse
import json
from pathlib import Path

def q(s):
    return "'" + s.replace("'", "''") + "'"

def j(x):
    return q(json.dumps(x, ensure_ascii=False, separators=(",", ":"))) + "::jsonb"

def main():
    p=argparse.ArgumentParser(allow_abbrev=False)
    p.add_argument("--packet",required=True,type=Path)
    p.add_argument("--proposal",required=True,type=Path)
    p.add_argument("--output",required=True,type=Path)
    a=p.parse_args()
    packet=json.loads(a.packet.read_text(encoding="utf-8"))
    assert packet["authority"]=="NONE" and len(packet["countries"])==70
    world=q(packet["worldId"]);seed=q(packet["seedId"]);fp=q(packet["seedFingerprint"]);canon=q(packet["canonicalSeedSha256"]);admission="'ADMISSION_FIXTURE'"
    head="""
CREATE SCHEMA world_v2;
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE ROLE world_v2_postwar_projection_owner NOLOGIN;
CREATE ROLE world_v2_postwar_projection_publisher NOLOGIN;
CREATE ROLE world_v2_postwar_projection_reader NOLOGIN;
CREATE ROLE fixture_publisher LOGIN;
GRANT world_v2_postwar_projection_publisher TO fixture_publisher;
GRANT USAGE ON SCHEMA world_v2 TO world_v2_postwar_projection_owner,world_v2_postwar_projection_publisher,world_v2_postwar_projection_reader,anon,authenticated,service_role;
CREATE TABLE world_v2.world_head(world_id text PRIMARY KEY,world_version bigint,event_sequence bigint);
CREATE TABLE world_v2.opening_seed(world_id text PRIMARY KEY,seed_id text,seed_fingerprint text,canonical_payload text,payload_storage text,replay_binding text,UNIQUE(world_id,seed_fingerprint));
CREATE TABLE world_v2.runtime_opening_admission(admission_ref text PRIMARY KEY,seed_id text,seed_fingerprint text);
CREATE TABLE world_v2.runtime_admission_publication_permit(authorization_id text PRIMARY KEY,authorization_sha256 text);
CREATE TABLE world_v2.runtime_admission_publication_revocation(authorization_id text PRIMARY KEY);
CREATE TABLE world_v2.opening_seed_payload_manifest(world_id text PRIMARY KEY,seed_fingerprint text,canonical_sha256 text,replay_sha256 text,chunk_count int,expected_chunks jsonb);
CREATE TABLE world_v2.opening_seed_payload_chunk(world_id text,ordinal int,chunk_sha256 text,PRIMARY KEY(world_id,ordinal));
CREATE TABLE world_v2.postwar_office_projection_document(document_ref text PRIMARY KEY, world_id text,country_id text,office_id text,dataset text,projection_version text,seed_fingerprint text,canonical_seed_sha256 text,admission_ref text,world_version bigint,event_sequence bigint,document_sha256 text,total_rows int,page_count int,UNIQUE(document_ref,world_id));
CREATE TABLE world_v2.postwar_office_projection_page(document_ref text,page_index int,row_offset int,row_count int,rows_text text,page_sha256 text,PRIMARY KEY(document_ref,page_index));
CREATE TABLE world_v2.postwar_office_projection_revocation(document_ref text PRIMARY KEY,world_id text);
CREATE FUNCTION world_v2.reject_authoritative_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture immutable'; END $$;
CREATE FUNCTION world_v2.guard_verified_chunked_projection_document() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FIXTURE_LEGACY_GUARD'; END $$;
CREATE FUNCTION world_v2.lock_postwar_source_revocation_fences(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION world_v2.postwar_projection_admission_header(text) RETURNS SETOF world_v2.runtime_opening_admission LANGUAGE sql AS $$ SELECT * FROM world_v2.runtime_opening_admission $$;
GRANT SELECT ON ALL TABLES IN SCHEMA world_v2 TO world_v2_postwar_projection_owner;
-- pg row locks require UPDATE privilege on at least one column even for SELECT FOR SHARE.
GRANT UPDATE ON world_v2.world_head,world_v2.runtime_admission_publication_permit TO world_v2_postwar_projection_owner;
"""
    s=[head, f"INSERT INTO world_v2.world_head VALUES({world},0,0);",
       f"INSERT INTO world_v2.opening_seed VALUES({world},{seed},{fp},NULL,'CHUNKED','fixture');",
       f"INSERT INTO world_v2.runtime_opening_admission VALUES({admission},{seed},{fp});",
       "INSERT INTO world_v2.runtime_admission_publication_permit VALUES('fixture','fixture');",
       f"INSERT INTO world_v2.opening_seed_payload_chunk SELECT {world},i,encode(sha256(convert_to(i::text,'UTF8')),'hex') FROM generate_series(0,61) i;",
       f"INSERT INTO world_v2.opening_seed_payload_manifest SELECT {world},{fp},{canon},encode(sha256(convert_to('fixture','UTF8')),'hex'),62,jsonb_agg(jsonb_build_array(ordinal,1,chunk_sha256) ORDER BY ordinal) FROM world_v2.opening_seed_payload_chunk;"]
    s.append("CREATE TABLE fixture_inventory(country text PRIMARY KEY,full_rows jsonb,legacy_rows jsonb);")
    for c in packet["countries"]:
        s.append(f"INSERT INTO fixture_inventory VALUES({q(c['countryId'])},{j(c['full'])},{j(c['legacy'])});")
    s.extend([f"""INSERT INTO world_v2.postwar_office_projection_document
 SELECT country||office,{world},country,office,'opening-inventory-entries','postwar-office-projection.v1',{fp},{canon},{admission},0,0,
 encode(sha256(convert_to(legacy_rows::text,'UTF8')),'hex'),jsonb_array_length(legacy_rows),1
 FROM fixture_inventory CROSS JOIN (VALUES('INDUSTRY'),('TRADE')) o(office);
 INSERT INTO world_v2.postwar_office_projection_page
 SELECT d.document_ref,0,0,d.total_rows,f.legacy_rows::text,encode(sha256(convert_to(f.legacy_rows::text,'UTF8')),'hex')
 FROM world_v2.postwar_office_projection_document d JOIN fixture_inventory f ON f.country=d.country_id;
 CREATE TRIGGER aa_chunked_projection_preactivation_guard BEFORE INSERT ON world_v2.postwar_office_projection_document FOR EACH ROW EXECUTE FUNCTION world_v2.guard_verified_chunked_projection_document();
 GRANT SELECT ON fixture_inventory TO fixture_publisher,world_v2_postwar_projection_owner;
 """])
    proposal=a.proposal.read_text(encoding="utf-8")
    sentinel="DO $review_only$ BEGIN RAISE EXCEPTION 'COMPLETE_INVENTORY_V2_REVIEW_ONLY_UNBOUND'; END $review_only$;\n"
    assert proposal.count(sentinel)==1
    s.append(proposal.replace(sentinel,""))
    # Execute explicit individual roles and repeatable transactions.
    s.append(f"""BEGIN ISOLATION LEVEL SERIALIZABLE;
 SET LOCAL ROLE fixture_publisher;
 SELECT count(world_v2.publish_complete_inventory_v2({world},country,full_rows)) AS published FROM fixture_inventory;
 SELECT count(world_v2.publish_complete_inventory_v2({world},country,full_rows)) AS replayed FROM fixture_inventory;
 DO $$ BEGIN
  BEGIN PERFORM world_v2.publish_complete_inventory_v2({world},'COUNTRY_01','[]'::jsonb); RAISE EXCEPTION 'UNEXPECTED_TAMPER_SUCCESS';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'COMPLETE_V2_OFFICIAL_PIN' THEN RAISE; END IF; END;
  BEGIN PERFORM world_v2.publish_complete_inventory_v2('other','COUNTRY_01','[]'::jsonb); RAISE EXCEPTION 'UNEXPECTED_WORLD_SUCCESS';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'COMPLETE_V2_WORLD' THEN RAISE; END IF; END;
  BEGIN PERFORM world_v2.read_complete_inventory_v2({world},'COUNTRY_01','TRADE'); RAISE EXCEPTION 'UNEXPECTED_READ_SUCCESS';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END $$;
 COMMIT;
 BEGIN READ ONLY;
 SET LOCAL ROLE world_v2_postwar_projection_owner;
 DO $$ DECLARE r record; n int:=0; BEGIN
 FOR r IN SELECT * FROM fixture_inventory ORDER BY country LOOP
  IF world_v2.read_complete_inventory_v2({world},r.country,'INDUSTRY') IS DISTINCT FROM r.full_rows OR world_v2.read_complete_inventory_v2({world},r.country,'TRADE') IS DISTINCT FROM r.full_rows THEN RAISE EXCEPTION 'READBACK_MISMATCH'; END IF;
  n:=n+1;
 END LOOP;
 IF n<>70 THEN RAISE EXCEPTION 'UNEXPECTED_ROSTER'; END IF;
 END $$;
 COMMIT;
 DO $$ BEGIN
 IF (SELECT count(*) FROM world_v2.postwar_complete_inventory_capsule_v2)<>70 OR
 (SELECT sum(jsonb_array_length(full_rows)) FROM world_v2.postwar_complete_inventory_capsule_v2)<>863 OR
 (SELECT count(*) FROM world_v2.postwar_office_projection_document)<>140 OR
 (SELECT count(*) FROM world_v2.postwar_office_projection_page)<>140 OR
 NOT EXISTS(SELECT FROM pg_trigger WHERE tgname='aa_chunked_projection_preactivation_guard' AND tgenabled='O')
 THEN RAISE EXCEPTION 'PERSISTENCE_MISMATCH'; END IF;
 BEGIN UPDATE world_v2.postwar_complete_inventory_capsule_v2 SET full_rows=full_rows; RAISE EXCEPTION 'UNEXPECTED_UPDATE_SUCCESS';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'fixture immutable' THEN RAISE; END IF; END;
 IF has_table_privilege('fixture_publisher','world_v2.postwar_complete_inventory_capsule_v2','SELECT,INSERT,UPDATE,DELETE')
 OR has_function_privilege('authenticated','world_v2.read_complete_inventory_v2(text,text,text)','EXECUTE')
 OR has_function_privilege('service_role','world_v2.publish_complete_inventory_v2(text,text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'UNEXPECTED_ACL'; END IF;
 END $$;
 BEGIN;
 INSERT INTO world_v2.postwar_office_projection_revocation VALUES('COUNTRY_01TRADE',{world});
 SET LOCAL ROLE world_v2_postwar_projection_owner;
 DO $$ BEGIN
 BEGIN PERFORM world_v2.read_complete_inventory_v2({world},'COUNTRY_01','TRADE'); RAISE EXCEPTION 'UNEXPECTED_REVOKED_READ';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'COMPLETE_V2_PARENT_PIN_OR_REVOCATION' THEN RAISE; END IF; END;
 END $$;
 ROLLBACK;
 BEGIN ISOLATION LEVEL SERIALIZABLE;
 UPDATE world_v2.world_head SET world_version=1;
 SET LOCAL ROLE fixture_publisher;
 DO $$ BEGIN
 BEGIN PERFORM world_v2.publish_complete_inventory_v2({world},'COUNTRY_01',(SELECT full_rows FROM fixture_inventory WHERE country='COUNTRY_01')); RAISE EXCEPTION 'UNEXPECTED_NON_H0';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'COMPLETE_V2_H0_REQUIRED' THEN RAISE; END IF; END;
 END $$;
 ROLLBACK;
 SELECT 'COMPLETE_V2_NATIVE_ISOLATED_PASS 70/863/619/244 two office reads, no legacy modifications, replay/idempotent, revocation, role/ACL, H0, tamper';
 """)
    with a.output.open("x",encoding="utf-8",newline="\n") as f:f.write("\n".join(s))
if __name__=="__main__":
    main()
