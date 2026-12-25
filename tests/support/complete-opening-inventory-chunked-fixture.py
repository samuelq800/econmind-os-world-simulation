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
CREATE TABLE world_v2.runtime_admission_publication_permit(authorization_id text PRIMARY KEY,authorization_sha256 text,world_id text);
CREATE TABLE world_v2.runtime_admission_publication_revocation(authorization_id text PRIMARY KEY);
CREATE TABLE world_v2.opening_seed_payload_manifest(world_id text PRIMARY KEY,seed_fingerprint text,canonical_sha256 text,replay_sha256 text,chunk_count int,expected_chunks jsonb);
CREATE TABLE world_v2.opening_seed_payload_chunk(world_id text,ordinal int,chunk_sha256 text,PRIMARY KEY(world_id,ordinal));
CREATE TABLE world_v2.postwar_office_projection_document(document_ref text PRIMARY KEY, world_id text,country_id text,office_id text,dataset text,projection_version text,seed_fingerprint text,canonical_seed_sha256 text,admission_ref text,world_version bigint,event_sequence bigint,document_sha256 text,total_rows int,page_count int,UNIQUE(document_ref,world_id));
CREATE TABLE world_v2.postwar_office_projection_page(document_ref text,page_index int,row_offset int,row_count int,rows_text text,page_sha256 text,PRIMARY KEY(document_ref,page_index));
CREATE TABLE world_v2.postwar_office_projection_revocation(document_ref text PRIMARY KEY,world_id text);
CREATE FUNCTION world_v2.reject_authoritative_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture immutable'; END $$;
CREATE FUNCTION world_v2.guard_verified_chunked_projection_document() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FIXTURE_LEGACY_GUARD'; END $$;
-- Exact #333 hardened source rendered into this isolated fixture only.
-- Candidate V1 only. Install AFTER all selected source/admission custody
-- proposals. No economic/source bytes, LOGIN, membership or production install.
-- A mutable derived fence tuple makes append-only revocation visible to old RR
-- readers as SQLSTATE 40001 instead of relying on a parent row lock to refresh
-- their snapshot. A later-installed revocation domain without its exact trigger
-- fails closed until this candidate is explicitly extended/reviewed.
BEGIN;
do $$begin
 if not exists(select 1 from pg_roles where rolname='world_v2_revocation_fence_owner')then create role world_v2_revocation_fence_owner nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;end if;
 if exists(select 1 from pg_roles where rolname='world_v2_revocation_fence_owner'and(rolcanlogin or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))then raise exception 'REVOCATION_FENCE_UNSAFE_OWNER'using errcode='42501';end if;
end;$$;
grant usage,create on schema world_v2 to world_v2_revocation_fence_owner;
create table world_v2.postwar_source_revocation_fence(
 world_id text primary key references world_v2.world_head(world_id),
 revision bigint not null default 0 check(revision>=0)
);
alter table world_v2.postwar_source_revocation_fence owner to world_v2_revocation_fence_owner;
alter table world_v2.postwar_source_revocation_fence enable row level security;
alter table world_v2.postwar_source_revocation_fence force row level security;
revoke all on world_v2.postwar_source_revocation_fence from public;
create policy revocation_fence_owner_scope on world_v2.postwar_source_revocation_fence to world_v2_revocation_fence_owner using(current_user='world_v2_revocation_fence_owner'and world_id=current_setting('econmind.revocation_fence_world',true))with check(current_user='world_v2_revocation_fence_owner'and world_id=current_setting('econmind.revocation_fence_world',true));
-- Backfill is a reviewed installation operation, not a runtime repair/default.
insert into world_v2.postwar_source_revocation_fence(world_id)select world_id from world_v2.world_head;
create function world_v2.initialize_postwar_revocation_fence()returns trigger language plpgsql security definer set search_path=pg_catalog as $$begin
 perform set_config('econmind.revocation_fence_world',new.world_id,true);
 insert into world_v2.postwar_source_revocation_fence(world_id)values(new.world_id);
 return new;
end;$$;
alter function world_v2.initialize_postwar_revocation_fence()owner to world_v2_revocation_fence_owner;
revoke all on function world_v2.initialize_postwar_revocation_fence()from public;
create trigger postwar_new_world_revocation_fence after insert on world_v2.world_head for each row execute function world_v2.initialize_postwar_revocation_fence();
-- Trigger arguments below are fixed by this DDL, never a query/request input.
create function world_v2.advance_postwar_revocation_fence()returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare w text;r text;n bigint;begin
 if tg_table_schema<>'world_v2'or tg_nargs<>3 then raise exception 'REVOCATION_FENCE_FIXED_TRIGGER_REQUIRED'using errcode='42501';end if;
 if tg_op='UPDATE'and(to_jsonb(new)->>'world_id')is distinct from(to_jsonb(old)->>'world_id')then raise exception 'REVOCATION_FENCE_WORLD_IDENTITY_IMMUTABLE'using errcode='22023';end if;
 if tg_argv[0]='DIRECT'then w:=coalesce(to_jsonb(new),to_jsonb(old))->>'world_id';else
  r:=to_jsonb(new)->>tg_argv[2];
  if r is null then raise exception 'REVOCATION_FENCE_PARENT_REF_REQUIRED'using errcode='23514';end if;
  perform set_config('econmind.revocation_fence_ref',r,true);
  execute format('select world_id from world_v2.%I where %I=$1',tg_argv[0],tg_argv[1])into strict w using r;
 end if;
 if w is null then raise exception 'REVOCATION_FENCE_WORLD_REQUIRED'using errcode='23514';end if;
 perform set_config('econmind.revocation_fence_world',w,true);
 update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=w;
 get diagnostics n=row_count;
 if n<>1 then raise exception 'REVOCATION_FENCE_REGISTERED_WORLD_REQUIRED'using errcode='55000';end if;
 if tg_op='DELETE'then return old;end if;return new;
end;$$;
alter function world_v2.advance_postwar_revocation_fence()owner to world_v2_revocation_fence_owner;
revoke all on function world_v2.advance_postwar_revocation_fence()from public;
-- Fixed source/admission/control/recovery dependencies. Direct-world child FKs
-- retain their original exact parent validation; this trigger adds concurrency
-- ordering only and cannot make an invalid revocation valid.
do $$declare s record;begin
 for s in select * from(values
 ('runtime_admission_publication_revocation','runtime_admission_publication_permit','authorization_id','authorization_id'),
 ('social_operating_source_revocation','social_operating_source_registration','registration_ref','registration_ref'),
 ('social_operating_match_publisher_revocation','social_operating_match_publisher','grant_ref','grant_ref'),
 ('finance_budget_policy_revocation','finance_budget_policy_original','policy_ref','policy_ref'),
 ('finance_budget_capacity_revocation','finance_budget_capacity_original','capacity_ref','capacity_ref'),
 ('captain_operating_source_revocation','captain_operating_source_adoption','adoption_ref','adoption_ref'),
 ('central_bank_omo_revocation','central_bank_omo_adoption','adoption_ref','adoption_ref'),
 ('postwar_narrow_trade_rights_revocation','postwar_narrow_trade_rights_admission','admission_ref','admission_ref'),
 ('postwar_day_one_fx_source_revocation','DIRECT','',''),
 ('postwar_day_one_fx_quote_revocation','DIRECT','',''),
 ('postwar_beneficial_rent_revocation','DIRECT','',''),
 ('postwar_beneficial_rent_publication_revocation','DIRECT','',''),
 ('postwar_industry_original_revocation','DIRECT','',''),
 ('postwar_industry_first_day_source_revocation','DIRECT','',''),
 ('world_command_execution_revocation','DIRECT','',''),
 ('world_actor_binding_revocation','DIRECT','',''),
 ('world_actor_reader_scope_revocation','DIRECT','',''),
 ('postwar_office_projection_revocation','DIRECT','',''),
 ('postwar_paged_current_revocation','DIRECT','','')
 )as v(child,parent,parent_ref,child_ref)loop
  if to_regclass('world_v2.'||s.child)is null then continue;end if;
  if s.parent<>'DIRECT'then
   if to_regclass('world_v2.'||s.parent)is null then raise exception 'REVOCATION_FENCE_PARENT_TABLE_REQUIRED:%',s.parent using errcode='55000';end if;
   execute format('grant select(world_id,%I)on world_v2.%I to world_v2_revocation_fence_owner',s.parent_ref,s.parent);
   execute format('create policy revocation_fence_parent_ref on world_v2.%I for select to world_v2_revocation_fence_owner using(current_user=''world_v2_revocation_fence_owner''and %I=current_setting(''econmind.revocation_fence_ref'',true))',s.parent,s.parent_ref);
   execute format('create policy revocation_fence_parent_ref_fence on world_v2.%I as restrictive for select to world_v2_revocation_fence_owner using(current_user=''world_v2_revocation_fence_owner''and %I=current_setting(''econmind.revocation_fence_ref'',true))',s.parent,s.parent_ref);
  end if;
  execute format('create trigger a00_postwar_revocation_fence before insert on world_v2.%I for each row execute function world_v2.advance_postwar_revocation_fence(%L,%L,%L)',s.child,s.parent,s.parent_ref,s.child_ref);
 end loop;
end;$$;
-- Current seat/capability changes also invalidate a source snapshot. Their
-- existing controlled writers retain all authorization checks; no write grant
-- is added. An INSERT that changes coherent current membership is included.
do $$declare n text;begin foreach n in array array['current_commit_authorization','runtime_read_seat','projection_entitlement']loop
 if to_regclass('world_v2.'||n)is not null then
  execute format('create trigger a00_postwar_revocation_fence before insert or update or delete on world_v2.%I for each row execute function world_v2.advance_postwar_revocation_fence(''DIRECT'','''','''')',n);
 end if;
end loop;end;$$;
create function world_v2.lock_postwar_source_revocation_fences(p_world text)returns void language plpgsql security definer set search_path=pg_catalog as $$
declare effective name;allowed boolean:=false;n text;s record;begin
 effective:=case when current_setting('role')='none'then session_user else current_setting('role')::name end;
 if p_world is null or p_world!~'^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'then raise exception 'REVOCATION_FENCE_EXACT_WORLD_REQUIRED'using errcode='22023';end if;
 if exists(select 1 from pg_roles where rolname=effective and(rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))or pg_has_role(effective,'world_v2_revocation_fence_owner','MEMBER')then raise exception 'REVOCATION_FENCE_FIXED_READER_REQUIRED'using errcode='42501';end if;
 foreach n in array array['world_v2_social_source_reader','world_v2_finance_budget_source_reader','world_v2_day_one_fx_source_reader','world_v2_captain_source_reader','world_v2_cb_omo_source_reader','world_v2_postwar_narrow_trade_source','world_v2_industry_source_reader','world_v2_postwar_projection_publisher','world_v2_social_source_publisher','world_v2_industry_source_publisher']loop
  if to_regrole(n)is not null and pg_has_role(effective,n,'MEMBER')then allowed:=true;end if;
 end loop;
 if not allowed then raise exception 'REVOCATION_FENCE_FIXED_READER_REQUIRED'using errcode='42501';end if;
 if current_setting('transaction_isolation')not in('repeatable read','serializable')or current_setting('transaction_read_only')<>'off'then raise exception 'REVOCATION_FENCE_HELD_WRITE_RR_REQUIRED'using errcode='25001';end if;

 -- All existing domains must retain the exact unconditional row trigger.
 for s in select v.*,7 as expected_type from(values
 ('runtime_admission_publication_revocation','runtime_admission_publication_permit','authorization_id','authorization_id'),
 ('social_operating_source_revocation','social_operating_source_registration','registration_ref','registration_ref'),
 ('social_operating_match_publisher_revocation','social_operating_match_publisher','grant_ref','grant_ref'),
 ('finance_budget_policy_revocation','finance_budget_policy_original','policy_ref','policy_ref'),
 ('finance_budget_capacity_revocation','finance_budget_capacity_original','capacity_ref','capacity_ref'),
 ('captain_operating_source_revocation','captain_operating_source_adoption','adoption_ref','adoption_ref'),
 ('central_bank_omo_revocation','central_bank_omo_adoption','adoption_ref','adoption_ref'),
 ('postwar_narrow_trade_rights_revocation','postwar_narrow_trade_rights_admission','admission_ref','admission_ref'),
 ('postwar_day_one_fx_source_revocation','DIRECT','',''),
 ('postwar_day_one_fx_quote_revocation','DIRECT','',''),
 ('postwar_beneficial_rent_revocation','DIRECT','',''),
 ('postwar_beneficial_rent_publication_revocation','DIRECT','',''),
 ('postwar_industry_original_revocation','DIRECT','',''),
 ('postwar_industry_first_day_source_revocation','DIRECT','',''),
 ('world_command_execution_revocation','DIRECT','',''),
 ('world_actor_binding_revocation','DIRECT','',''),
 ('world_actor_reader_scope_revocation','DIRECT','',''),
 ('postwar_office_projection_revocation','DIRECT','',''),
 ('postwar_paged_current_revocation','DIRECT','','')

 )as v(child,parent,parent_ref,child_ref)
 union all select v.*,'DIRECT','','',31 from unnest(array['current_commit_authorization','runtime_read_seat','projection_entitlement']) v(child)
 loop
  if to_regclass('world_v2.'||s.child)is not null and not exists(
   select 1 from pg_trigger t where t.tgrelid=to_regclass('world_v2.'||s.child)
    and t.tgname='a00_postwar_revocation_fence'
    and t.tgfoid='world_v2.advance_postwar_revocation_fence()'::regprocedure
    and t.tgenabled='O' and not t.tgisinternal and t.tgtype=s.expected_type
    and t.tgnargs=3 and t.tgargs=(convert_to(s.parent,'UTF8')||decode('00','hex')||convert_to(s.parent_ref,'UTF8')||decode('00','hex')||convert_to(s.child_ref,'UTF8')||decode('00','hex'))
    and t.tgqual is null and t.tgattr=''::int2vector and t.tgconstraint=0
    and t.tgoldtable is null and t.tgnewtable is null
  )then raise exception 'REVOCATION_FENCE_TRIGGER_COVERAGE_REQUIRED:%',s.child using errcode='55000';end if;
 end loop;
 if not exists(select 1 from pg_trigger t where t.tgrelid='world_v2.world_head'::regclass
    and t.tgname='postwar_new_world_revocation_fence' and t.tgfoid='world_v2.initialize_postwar_revocation_fence()'::regprocedure
    and t.tgenabled='O' and not t.tgisinternal and t.tgtype=5 and t.tgnargs=0
    and t.tgqual is null and t.tgattr=''::int2vector and t.tgconstraint=0
    and t.tgoldtable is null and t.tgnewtable is null
 )then raise exception 'REVOCATION_FENCE_TRIGGER_COVERAGE_REQUIRED:world_head' using errcode='55000';end if;
 perform set_config('econmind.revocation_fence_world',p_world,true);
 perform 1 from world_v2.postwar_source_revocation_fence where world_id=p_world for share;
 if not found then raise exception 'REVOCATION_FENCE_REGISTERED_WORLD_REQUIRED'using errcode='55000';end if;
end;$$;
alter function world_v2.lock_postwar_source_revocation_fences(text)owner to world_v2_revocation_fence_owner;
revoke all on function world_v2.lock_postwar_source_revocation_fences(text)from public;
do $$declare n text;begin foreach n in array array['world_v2_social_source_reader','world_v2_finance_budget_source_reader','world_v2_day_one_fx_source_reader','world_v2_captain_source_reader','world_v2_cb_omo_source_reader','world_v2_postwar_narrow_trade_source','world_v2_industry_source_reader','world_v2_postwar_projection_publisher','world_v2_social_source_publisher','world_v2_industry_source_publisher']loop
 if to_regrole(n)is not null then execute format('grant execute on function world_v2.lock_postwar_source_revocation_fences(text)to %I',n);end if;
end loop;end;$$;
do $$declare n text;begin foreach n in array array['world_v2_postwar_projection_owner','world_v2_social_source_owner','world_v2_industry_source_owner']loop if to_regrole(n)is not null then execute format('grant execute on function world_v2.lock_postwar_source_revocation_fences(text)to %I',n);end if;end loop;end;$$;
revoke create on schema world_v2 from world_v2_revocation_fence_owner;
COMMIT;

CREATE FUNCTION world_v2.postwar_projection_admission_header(text) RETURNS SETOF world_v2.runtime_opening_admission LANGUAGE sql AS $$ SELECT * FROM world_v2.runtime_opening_admission $$;
GRANT SELECT ON ALL TABLES IN SCHEMA world_v2 TO world_v2_postwar_projection_owner;
-- pg row locks require UPDATE privilege on at least one column even for SELECT FOR SHARE.
GRANT UPDATE ON world_v2.world_head,world_v2.runtime_admission_publication_permit TO world_v2_postwar_projection_owner;
"""
    s=[head, f"INSERT INTO world_v2.world_head VALUES({world},0,0);",
       f"INSERT INTO world_v2.opening_seed VALUES({world},{seed},{fp},NULL,'CHUNKED','fixture');",
       f"INSERT INTO world_v2.runtime_opening_admission VALUES({admission},{seed},{fp});",
       f"INSERT INTO world_v2.runtime_admission_publication_permit VALUES('fixture','fixture',{world});",
       f"INSERT INTO world_v2.opening_seed_payload_chunk SELECT {world},i,encode(sha256(convert_to(i::text,'UTF8')),'hex') FROM generate_series(0,61) i;",
       f"INSERT INTO world_v2.opening_seed_payload_manifest SELECT {world},{fp},{canon},encode(sha256(convert_to('fixture','UTF8')),'hex'),62,jsonb_agg(jsonb_build_array(ordinal,1,chunk_sha256) ORDER BY ordinal) FROM world_v2.opening_seed_payload_chunk;"]
    s.append(f"""DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM world_v2.postwar_source_revocation_fence WHERE world_id={world} AND revision=0) THEN RAISE EXCEPTION 'FENCE_INITIALIZATION_MISSING'; END IF;
 IF (SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid='world_v2.lock_postwar_source_revocation_fences(text)'::regprocedure)<>'7f2bbc3f64171012d39c1401fa708d24199924fa942725413482efaae0a13d5b' THEN RAISE EXCEPTION 'FENCE_BODY_DRIFT'; END IF;
 END $$;""")
    # Wrong event mask, arguments and initialization are independent negative
    # cases. Each DDL change is rolled back; no guard is disabled in positives.
    mutations=[
      ("DROP TRIGGER a00_postwar_revocation_fence ON world_v2.postwar_office_projection_revocation; CREATE TRIGGER a00_postwar_revocation_fence BEFORE INSERT OR UPDATE OR DELETE ON world_v2.postwar_office_projection_revocation FOR EACH ROW EXECUTE FUNCTION world_v2.advance_postwar_revocation_fence('DIRECT','','');","postwar_office_projection_revocation"),
      ("DROP TRIGGER a00_postwar_revocation_fence ON world_v2.runtime_admission_publication_revocation; CREATE TRIGGER a00_postwar_revocation_fence BEFORE INSERT ON world_v2.runtime_admission_publication_revocation FOR EACH ROW EXECUTE FUNCTION world_v2.advance_postwar_revocation_fence('DIRECT','','');","runtime_admission_publication_revocation"),
      ("DROP TRIGGER postwar_new_world_revocation_fence ON world_v2.world_head;","world_head"),
    ]
    for mutation,domain in mutations:
        s.append(f"""BEGIN ISOLATION LEVEL SERIALIZABLE;
 {mutation}
 SET LOCAL SESSION AUTHORIZATION fixture_publisher;
 DO $$ BEGIN
 BEGIN PERFORM world_v2.lock_postwar_source_revocation_fences({world}); RAISE EXCEPTION 'UNEXPECTED_FENCE_SUCCESS';
 EXCEPTION WHEN SQLSTATE '55000' THEN IF SQLERRM<>'REVOCATION_FENCE_TRIGGER_COVERAGE_REQUIRED:{domain}' THEN RAISE; END IF; END;
 END $$;
 RESET SESSION AUTHORIZATION;
 ROLLBACK;""")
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
 BEGIN;
 SET LOCAL ROLE world_v2_postwar_projection_owner;
 DO $$ BEGIN
 BEGIN TRUNCATE world_v2.postwar_complete_inventory_capsule_v2; RAISE EXCEPTION 'UNEXPECTED_TRUNCATE';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'fixture immutable' THEN RAISE; END IF; END;
 END $$;
 ROLLBACK;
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
 DO $$ DECLARE before_revision bigint; BEGIN
 SELECT revision INTO STRICT before_revision FROM world_v2.postwar_source_revocation_fence WHERE world_id={world};
 INSERT INTO world_v2.postwar_office_projection_revocation VALUES('COUNTRY_01TRADE',{world});
 IF NOT EXISTS(SELECT FROM world_v2.postwar_source_revocation_fence WHERE world_id={world} AND revision=before_revision+1) THEN RAISE EXCEPTION 'FENCE_REVOCATION_NOT_ADVANCED'; END IF;
 END $$;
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
