#!/usr/bin/env python3
"""Extend the exact #337 disposable fixture, no production connections or credentials."""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SENTINEL = "DO $review_only$ BEGIN RAISE EXCEPTION 'HISTORICAL_INVENTORY_REVIEW_ONLY_UNBOUND'; END $review_only$;"

def reject(sql, error):
    return f"""DO $reject$ BEGIN
 BEGIN EXECUTE $candidate$
{sql}
$candidate$;
 RAISE EXCEPTION 'UNEXPECTED_HISTORICAL_INSTALL';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'{error}' THEN RAISE; END IF;
 END;
END $reject$;
"""

def main():
    p = argparse.ArgumentParser(allow_abbrev=False)
    p.add_argument('--base-fixture', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    a = p.parse_args()
    source = (ROOT / 'database/proposals/postwar-complete-inventory-historical-reader-v2.sql').read_text(encoding='utf-8')
    assert source.count(SENTINEL) == 1
    guard = source[source.index('DO $guard$'):source.index('END $guard$;') + len('END $guard$;')]
    blocked = reject(guard, 'HISTORICAL_INVENTORY_PRIVATE_HELPER_ACL_OR_ROLE_GRAPH')
    negative = (
        reject(SENTINEL, 'HISTORICAL_INVENTORY_REVIEW_ONLY_UNBOUND')
        + "BEGIN;\nGRANT EXECUTE ON FUNCTION world_v2.read_complete_inventory_v2(text,text,text) TO fixture_reader;\n"
        + blocked
        + "REVOKE EXECUTE ON FUNCTION world_v2.read_complete_inventory_v2(text,text,text) FROM fixture_reader;\n"
        + "GRANT world_v2_postwar_projection_owner TO fixture_reader WITH INHERIT FALSE, SET TRUE;\n"
        + blocked
        + "REVOKE world_v2_postwar_projection_owner FROM fixture_reader;\n"
        + "CREATE ROLE fixture_historical_bridge NOLOGIN;\n"
        + "GRANT world_v2_postwar_projection_owner TO fixture_historical_bridge WITH INHERIT TRUE, SET FALSE;\n"
        + "GRANT fixture_historical_bridge TO fixture_reader WITH INHERIT TRUE, SET FALSE;\n"
        + blocked
        + "ROLLBACK;\n"
    )
    check = """
-- A synthetic H3 head is not a production season start. The rows still originate H0.
UPDATE world_v2.world_head SET world_version=3,event_sequence=3;
SET SESSION AUTHORIZATION fixture_reader;
BEGIN READ ONLY;
DO $check$
DECLARE exp record; r record; page record; o text; v text; n int:=0; total int:=0;
BEGIN
 FOR exp IN SELECT * FROM fixture_read_expected ORDER BY country LOOP
  PERFORM set_config('request.jwt.claim.sub',exp.country,true);
  FOREACH o IN ARRAY ARRAY['INDUSTRY','TRADE'] LOOP
   SELECT * INTO STRICT r FROM world_v2.read_postwar_inventory_provenance_v2_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',0,100,NULL);
   IF r.status<>'PAGE' OR r.scope_json->>'countryId'<>exp.country OR r.rows_text::jsonb IS DISTINCT FROM exp.full_rows
    OR (r.page_json->>'total')::int<>exp.n OR r.source_json->>'pageHash'<>exp.sha
    OR r.source_json->>'worldVersion'<>'0' OR r.source_json->>'eventSequence'<>'0'
    OR r.source_json->>'dataNature'<>'DERIVED_RAW_FROM_ADMITTED_H0_NOT_AUTHORITY'
    OR r.source_json#>>'{sourcePointer,sourceRole}'<>'MULTIPLE_DIRECT_ROW_SOURCES'
    OR jsonb_array_length(r.source_json#>'{sourcePointer,inventorySources}')<>2
    THEN RAISE EXCEPTION 'HISTORICAL_EXACT_SOURCE_MISMATCH'; END IF;
   v:=r.source_json->>'sourceVersion';
   SELECT * INTO STRICT page FROM world_v2.read_postwar_inventory_provenance_v2_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',1,2,v);
   IF page.rows_text::jsonb IS DISTINCT FROM (SELECT coalesce(jsonb_agg(j ORDER BY ord),'[]'::jsonb) FROM jsonb_array_elements(exp.full_rows) WITH ORDINALITY a(j,ord) WHERE ord BETWEEN 2 AND 3)
    OR page.source_json->>'sourceVersion'<>v THEN RAISE EXCEPTION 'HISTORICAL_PAGINATION_MISMATCH'; END IF;
   SELECT * INTO STRICT page FROM world_v2.read_postwar_inventory_provenance_v2_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',0,100,'sha256:'||repeat('0',64));
   IF page.status<>'STALE' OR page.rows_text<>'[]' THEN RAISE EXCEPTION 'HISTORICAL_STALE_VERSION'; END IF;
   SELECT * INTO STRICT page FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',0,100,NULL);
   IF page.status<>'STALE' OR page.rows_text<>'[]' THEN RAISE EXCEPTION 'EXISTING_H0_GATE_CHANGED'; END IF;
   n:=n+1;total:=total+exp.n;
  END LOOP;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','no-fixture-seat',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_inventory_provenance_v2_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);
 IF r.status<>'DENIED' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'HISTORICAL_NO_SEAT'; END IF;
 IF n<>140 OR total<>1726 THEN RAISE EXCEPTION 'HISTORICAL_ROSTER'; END IF;
END $check$;
COMMIT;
RESET SESSION AUTHORIZATION;
BEGIN;
INSERT INTO world_v2.postwar_office_projection_revocation VALUES('COUNTRY_01TRADE','WORLD_POSTWAR_GCU_OPENING_20261029_V1');
SET SESSION AUTHORIZATION fixture_reader;
DO $check$ DECLARE r record; BEGIN
 PERFORM set_config('request.jwt.claim.sub','COUNTRY_01',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_inventory_provenance_v2_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);
 IF r.status<>'UNAVAILABLE' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'HISTORICAL_PEER_REVOKED'; END IF;
END $check$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
SELECT 'HISTORICAL_READER_NATIVE_PASS 140/140 1726 rows H3 synthetic head H0 origin; H0 unchanged; stale, peer revocation, ACL drift denied';
"""
    after = reject(guard, 'HISTORICAL_INVENTORY_FRESH_PATH_REQUIRED')
    with a.output.open('xb') as f:
        f.write(a.base_fixture.read_bytes())
        f.write(('\n'+negative+source.replace(SENTINEL, '-- fixture only: sentinel omitted')+'\n'+after+check).encode('utf-8'))

if __name__ == '__main__':
    main()