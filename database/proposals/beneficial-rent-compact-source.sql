-- Source-only review proposal for the existing CHUNKED opening representation.
-- A protected release must independently derive and verify the official
-- compact manifest. This file confers no source publisher or runtime authority.
begin;
create table world_v2.opening_beneficial_rent_manifest (
 world_id text primary key references world_v2.opening_seed_payload_manifest(world_id),
 seed_id text not null, canonical_sha256 text not null check(canonical_sha256~'^[a-f0-9]{64}$'),
 receipt_pack_sha256 text not null check(receipt_pack_sha256~'^[a-f0-9]{64}$'),
 manifest_payload text not null check(octet_length(manifest_payload)>0 and octet_length(manifest_payload)<=2097152),
 manifest_sha256 text not null check(manifest_sha256=encode(sha256(convert_to(manifest_payload,'UTF8')),'hex')),
 country_rows_sha256 text not null check(country_rows_sha256~'^[a-f0-9]{64}$'),
 lease_rows_sha256 text not null check(lease_rows_sha256~'^[a-f0-9]{64}$'),
 country_count integer not null check(country_count between 1 and 10000),
 lease_count integer not null check(lease_count between 1 and 100000)
);
create table world_v2.opening_beneficial_rent_country_index (
 world_id text not null references world_v2.opening_beneficial_rent_manifest,
 country_id text not null,source_id text not null,source_payload_hash text not null check(source_payload_hash~'^sha256:[a-f0-9]{64}$'),
 reclassification_batch_id text not null,receipt_fingerprint text not null check(receipt_fingerprint~'^sha256:[a-f0-9]{64}$'),
 receipt_sha256 text not null check(receipt_sha256~'^[a-f0-9]{64}$'),
 primary key(world_id,country_id),unique(world_id,source_id),unique(world_id,country_id,receipt_fingerprint)
);
create table world_v2.opening_beneficial_rent_lease_index (
 world_id text not null,country_id text not null,lease_id text not null,
 start_tick bigint not null check(start_tick>=0),end_tick bigint not null,
 period_ticks bigint not null check(period_ticks>0),
 receipt_fingerprint text not null,
 primary key(world_id,country_id,lease_id),
 foreign key(world_id,country_id,receipt_fingerprint) references world_v2.opening_beneficial_rent_country_index(world_id,country_id,receipt_fingerprint),
 check(end_tick>start_tick and mod(end_tick-start_tick,period_ticks)=0)
);
alter table world_v2.opening_beneficial_rent_manifest enable row level security;
alter table world_v2.opening_beneficial_rent_manifest force row level security;
alter table world_v2.opening_beneficial_rent_country_index enable row level security;
alter table world_v2.opening_beneficial_rent_country_index force row level security;
alter table world_v2.opening_beneficial_rent_lease_index enable row level security;
alter table world_v2.opening_beneficial_rent_lease_index force row level security;
revoke all on world_v2.opening_beneficial_rent_manifest,world_v2.opening_beneficial_rent_country_index,world_v2.opening_beneficial_rent_lease_index from public,anon,authenticated,service_role;

create function world_v2.guard_opening_beneficial_rent_manifest()
returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $fn$
declare v jsonb;
begin
 v:=new.manifest_payload::jsonb;
 if not exists(select 1 from world_v2.opening_seed_payload_manifest m join world_v2.opening_seed s on s.world_id=m.world_id
  where m.world_id=new.world_id and m.canonical_sha256=new.canonical_sha256 and s.seed_id=new.seed_id
   and s.payload_storage='CHUNKED' and s.canonical_payload is null)
  or jsonb_typeof(v) is distinct from 'object'
  or v->>'schemaVersion' is distinct from 'opening-beneficial-rent-compact-index-v1'
  or v->>'worldId' is distinct from new.world_id or v->>'seedId' is distinct from new.seed_id
  or v->>'canonicalSha256' is distinct from new.canonical_sha256 or v->>'receiptSha256' is distinct from new.receipt_pack_sha256
  or world_v2.canonical_json(v) is distinct from new.manifest_payload
  or jsonb_typeof(v->'countryRows') is distinct from 'array' or jsonb_typeof(v->'leaseRows') is distinct from 'array'
  or jsonb_array_length(v->'countryRows')<>new.country_count or jsonb_array_length(v->'leaseRows')<>new.lease_count
  or encode(sha256(convert_to(world_v2.canonical_json(v->'countryRows'),'UTF8')),'hex')<>new.country_rows_sha256
  or encode(sha256(convert_to(world_v2.canonical_json(v->'leaseRows'),'UTF8')),'hex')<>new.lease_rows_sha256
  or exists(select 1 from jsonb_array_elements(v->'countryRows') x where jsonb_typeof(x) is distinct from 'array' or jsonb_array_length(x)<>6)
  or exists(select 1 from jsonb_array_elements(v->'leaseRows') x where jsonb_typeof(x) is distinct from 'array' or jsonb_array_length(x)<>6)
  or (select count(distinct x->>0) from jsonb_array_elements(v->'countryRows') x)<>new.country_count
  or (select count(distinct jsonb_build_array(x->>0,x->>1)) from jsonb_array_elements(v->'leaseRows') x)<>new.lease_count
  then raise exception 'BENEFICIAL_RENT_MANIFEST_SCOPE_INVALID';end if;
 return new;
end $fn$;
revoke all on function world_v2.guard_opening_beneficial_rent_manifest() from public;
create trigger beneficial_rent_manifest_insert_scope before insert on world_v2.opening_beneficial_rent_manifest for each row execute function world_v2.guard_opening_beneficial_rent_manifest();

create function world_v2.guard_opening_beneficial_rent_country()
returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $fn$
begin
 if not exists(select 1 from world_v2.opening_beneficial_rent_manifest m,
 lateral jsonb_array_elements(m.manifest_payload::jsonb->'countryRows') x
 where m.world_id=new.world_id and x=jsonb_build_array(new.country_id,new.source_id,new.source_payload_hash,new.reclassification_batch_id,new.receipt_fingerprint,new.receipt_sha256))
 then raise exception 'BENEFICIAL_RENT_COUNTRY_ORIGINAL_MISMATCH';end if;
 return new;
end $fn$;
revoke all on function world_v2.guard_opening_beneficial_rent_country() from public;
create trigger beneficial_rent_country_insert_scope before insert on world_v2.opening_beneficial_rent_country_index for each row execute function world_v2.guard_opening_beneficial_rent_country();

create function world_v2.guard_opening_beneficial_rent_lease()
returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $fn$
begin
 if not exists(select 1 from world_v2.opening_beneficial_rent_manifest m,
 lateral jsonb_array_elements(m.manifest_payload::jsonb->'leaseRows') x
 where m.world_id=new.world_id and x=jsonb_build_array(new.country_id,new.lease_id,new.start_tick::text,new.end_tick::text,new.period_ticks::text,new.receipt_fingerprint))
 then raise exception 'BENEFICIAL_RENT_LEASE_ORIGINAL_MISMATCH';end if;
 return new;
end $fn$;
revoke all on function world_v2.guard_opening_beneficial_rent_lease() from public;
create trigger beneficial_rent_lease_insert_scope before insert on world_v2.opening_beneficial_rent_lease_index for each row execute function world_v2.guard_opening_beneficial_rent_lease();

create trigger beneficial_rent_manifest_immutable before update or delete or truncate on world_v2.opening_beneficial_rent_manifest for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger beneficial_rent_country_immutable before update or delete or truncate on world_v2.opening_beneficial_rent_country_index for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger beneficial_rent_lease_immutable before update or delete or truncate on world_v2.opening_beneficial_rent_lease_index for each statement execute function world_v2.reject_authoritative_history_mutation();
-- Innermost protected release readback. Every typed row was checked against
-- its exact manifest tuple at insertion; count equality plus unique keys
-- rejects partial indexes. The caller must bind independently derived pins.
create function world_v2.opening_beneficial_rent_compact_complete(p_world text,p_manifest_sha256 text)
returns boolean language sql stable set search_path=pg_catalog,pg_temp as $fn$
 select exists(select 1 from world_v2.opening_beneficial_rent_manifest m
 join world_v2.opening_seed_payload_manifest o on o.world_id=m.world_id and o.canonical_sha256=m.canonical_sha256
 where m.world_id=p_world and m.manifest_sha256=p_manifest_sha256
 and (select count(*) from world_v2.opening_beneficial_rent_country_index c where c.world_id=m.world_id)=m.country_count
 and (select count(*) from world_v2.opening_beneficial_rent_lease_index l where l.world_id=m.world_id)=m.lease_count);
$fn$;
revoke all on function world_v2.opening_beneficial_rent_compact_complete(text,text) from public,anon,authenticated,service_role;

-- Protected release must verify exact row counts / equivalence to the manifest
-- and receipt pack before admitting any separate scoped reader or issuer.
-- No GRANT, data insertion or production activation.
commit;
