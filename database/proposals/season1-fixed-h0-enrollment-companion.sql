-- Fixed template. Valid only when composed and separately approved with the H0 transaction.
do $enrollment$
declare
  observed_target text;
  observed_ledger text;
begin
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_array(
        system_identifier::text, pg_catalog.current_database(),
        (select oid::text from pg_catalog.pg_database where datname = pg_catalog.current_database())
      )::text, 'UTF8')), 'hex')
    into observed_target
    from pg_catalog.pg_control_system()
    where not pg_catalog.pg_is_in_recovery() and pg_catalog.inet_server_addr() is not null;
  if session_user <> 'postgres' or current_user <> session_user
     or pg_catalog.current_setting('role') <> 'none'
     or (select oid from pg_catalog.pg_roles where rolname = session_user) is distinct from @REGISTRAR_OID@::oid
     or observed_target is distinct from '@TARGET_SHA@'
     or pg_catalog.current_database() <> 'postgres'
     or pg_catalog.clock_timestamp() >= '@EXPIRES_AT@'::timestamptz
  then raise exception 'SEASON1_H0_COMPANION_TARGET_OR_REGISTRAR_DENIED'; end if;

  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.replace(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
      migration_id, artifact_sha256, source_repo_commit, release_order
    ) order by release_order)::text, ' ', ''), 'UTF8')), 'hex')
    into observed_ledger from world_v2.schema_release;
  if observed_ledger is distinct from '@LEDGER_SHA@'
  then raise exception 'SEASON1_H0_COMPANION_BASELINE_DENIED'; end if;

  if (select count(*) from pg_catalog.pg_roles as r
      where ((r.rolname = 'world_v2_season1_h0_writer' and r.oid = @WRITER_OID@::oid)
          or (r.rolname = 'world_v2_season1_h0_reader' and r.oid = @READER_OID@::oid))
        and r.rolcanlogin
        and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole
          or r.rolcreatedb or r.rolreplication or r.rolinherit)
        and not exists (select from pg_catalog.pg_auth_members m
          where m.roleid = r.oid or m.member = r.oid)
        and pg_catalog.has_schema_privilege(r.oid, 'world_v2', 'USAGE')
        and not pg_catalog.has_schema_privilege(r.oid, 'world_v2', 'CREATE')
        and not exists (
          select from (values ('world_v2.schema_release'), ('world_v2.opening_seed'),
            ('world_v2.world_head'), ('world_v2.command_submission'),
            ('world_v2.authoritative_event'), ('world_v2.world_writer_lease'),
            ('world_v2.season1_h0_ticket')) as sensitive(relation)
          where pg_catalog.has_any_column_privilege(r.oid, sensitive.relation, 'SELECT, INSERT, UPDATE, REFERENCES')
             or pg_catalog.has_table_privilege(r.oid, sensitive.relation, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
        )) <> 2
  then raise exception 'SEASON1_H0_COMPANION_RUNTIME_ROLE_DENIED'; end if;
end
$enrollment$;

-- The original transaction still has the top-level SET edge to the fixed owner.
set local role world_v2_season1_h0_owner;
do $execute_scope$
begin
  if current_user <> 'world_v2_season1_h0_owner'
     or pg_catalog.clock_timestamp() >= '@EXPIRES_AT@'::timestamptz
  then raise exception 'SEASON1_H0_COMPANION_WRITE_EXPIRED_OR_WRONG_OWNER'; end if;
  execute pg_catalog.format('grant execute on function world_v2.initialize_season1_h0(text,text,text) to %I',
    'world_v2_season1_h0_writer');
  execute pg_catalog.format('grant execute on function world_v2.audit_season1_h0(text,text) to %I',
    'world_v2_season1_h0_reader');
end
$execute_scope$;
reset role;

do $scope_acl$
declare
  owner_oid oid := 'world_v2_season1_h0_owner'::pg_catalog.regrole;
begin
  if (select count(*)
    from (values
      ('world_v2.initialize_season1_h0(text,text,text)', @WRITER_OID@::oid),
      ('world_v2.audit_season1_h0(text,text)', @READER_OID@::oid),
      ('world_v2.season1_h0_state(text,text,boolean)', null::oid)
    ) as expected(signature, grantee_oid)
    join pg_catalog.pg_proc p on p.oid = pg_catalog.to_regprocedure(expected.signature)
    where p.proowner = owner_oid
      and (select count(*) = case when expected.grantee_oid is null then 1 else 2 end
        and count(*) filter (where acl.grantee = owner_oid) = 1
        and count(*) filter (where acl.grantee = expected.grantee_oid) =
          case when expected.grantee_oid is null then 0 else 1 end
        and bool_and(acl.grantor = owner_oid and acl.privilege_type = 'EXECUTE'
          and (acl.grantee = owner_oid or (acl.grantee = expected.grantee_oid and not acl.is_grantable)))
      from pg_catalog.aclexplode(p.proacl) acl)
  ) <> 3 then raise exception 'SEASON1_H0_COMPANION_EXECUTE_ACL_DENIED'; end if;
end
$scope_acl$;
