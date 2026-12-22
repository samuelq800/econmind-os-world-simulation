-- Disposable native test only. This schema is deliberately absent from release migrations.
create schema season1_child_review;
create role child_fixture_registry_owner nologin noinherit;
create table season1_child_review.environment_marker (marker_nonce text primary key);
create table season1_child_review.authorization (
  reference text primary key, canonical_authorization text not null,
  signature_base64url text not null, revoked_at timestamptz
);
create table season1_child_review.registration (
  world_id text not null, parent_reference text not null, child_reference text not null,
  lineage_sha256 text not null, scope_sha256 text not null, country_receipts jsonb not null,
  child_authorization_sha256 text not null, source_binding jsonb not null,
  primary key (world_id,child_reference)
);
alter table season1_child_review.authorization owner to child_fixture_registry_owner;
create function season1_child_review.read_authorization(p_reference text)
returns table(canonical_authorization text, signature_base64url text)
language sql security definer set search_path = pg_catalog as $$
  select canonical_authorization, signature_base64url from season1_child_review.authorization
    where reference=p_reference and revoked_at is null for share
$$;
alter function season1_child_review.read_authorization(text) owner to child_fixture_registry_owner;
revoke all on function season1_child_review.read_authorization(text) from public;
grant usage on schema season1_child_review to child_fixture_registry_owner,world_v2_opening_admission_child_test,child_fixture_observer;
grant execute on function season1_child_review.read_authorization(text) to world_v2_opening_admission_child_test;
grant select on season1_child_review.environment_marker to world_v2_opening_admission_child_test;
grant insert,select on season1_child_review.registration to world_v2_opening_admission_child_test;
grant select on season1_child_review.registration to child_fixture_observer;
grant usage on schema world_v2 to world_v2_opening_admission_child_test;
grant execute on function world_v2.read_runtime_admission_publication_authorization(text) to world_v2_opening_admission_child_test;
