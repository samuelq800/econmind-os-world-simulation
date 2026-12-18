-- Source-only. One catalog observation in a transaction with search_path = pg_catalog, pg_temp.
-- Fingerprint all six relations and their protected dependency surface.
with recursive reachable(id) as (
 select oid from pg_roles where rolname in ('world_v2_admission_owner','world_v2_admission_release',
 'world_v2_finance_budget_source_reader','world_v2_social_source_reader',
 'world_v2_finance_budget_source_owner','world_v2_social_source_owner','world_v2_postwar_projection_owner')
 union select m.member from pg_auth_members m join reachable r on r.id=m.roleid
), guarded as (
 select c.* from pg_class c where c.relnamespace='world_v2'::regnamespace and c.relname in
 ('runtime_opening_admission','runtime_read_seat','runtime_admission_publication_permit',
  'runtime_admission_publication_revocation','world_command_execution_registration','world_command_execution_revocation')
), snapshot as (
 select c.relname, jsonb_build_array(
   c.oid,c.relfilenode,c.relname,pg_get_userbyid(c.relowner),c.relkind,c.relpersistence,c.relispartition,c.relrowsecurity,
   c.relforcerowsecurity,c.relacl::text,c.reloptions,c.relreplident,c.relhasrules,c.reloftype,
   (select amname from pg_am where oid=c.relam),
   (select jsonb_agg(jsonb_build_array(a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),
      a.attcollation::regcollation::text,a.attnotnull,a.attidentity,a.attgenerated,a.attisdropped,
      a.attacl::text,pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
    from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
    where a.attrelid=c.oid and a.attnum>0),
   (select jsonb_agg(jsonb_build_array(conname,convalidated,pg_get_constraintdef(oid)) order by conname collate "C")
    from pg_constraint where conrelid=c.oid),
   (select jsonb_agg(jsonb_build_array(pg_get_indexdef(indexrelid),indisvalid,indisready,indislive)
      order by pg_get_indexdef(indexrelid) collate "C") from pg_index where indrelid=c.oid),
   (select jsonb_agg(jsonb_build_array(tgname,tgenabled,pg_get_triggerdef(oid)) order by tgname collate "C")
    from pg_trigger where tgrelid=c.oid and not tgisinternal),
   (select jsonb_agg(jsonb_build_array(policyname,permissive,cmd,roles,qual,with_check)
     order by policyname collate "C") from pg_policies where schemaname='world_v2' and tablename=c.relname)
 ) as definition from guarded c
), evidence as (
 select jsonb_build_array(
   current_setting('server_version_num'),
   (select jsonb_agg(jsonb_build_array(m.roleid,m.member,m.grantor,m.admin_option,m.set_option,m.inherit_option,
       r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcanlogin,r.rolinherit,r.rolcreatedb,r.rolreplication)
       order by m.roleid,m.member,m.grantor)
    from pg_auth_members m join pg_roles r on r.oid=m.member where m.roleid in (select id from reachable)),
   (select jsonb_agg(definition order by relname) from snapshot),
   (select jsonb_agg(jsonb_build_array(p.proname,pg_get_userbyid(p.proowner),p.proacl::text,
     pg_get_functiondef(p.oid)) order by p.proname,pg_get_function_identity_arguments(p.oid))
    from pg_proc p where p.pronamespace='world_v2'::regnamespace
     and (p.proname ~ '(admission|execution_registration|world_command_execution|runtime_read_seat)'
          or p.oid in (select tgfoid from pg_trigger where tgrelid in (select oid from guarded) and not tgisinternal))),
   (select jsonb_agg(jsonb_build_array(rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,
      rolreplication,rolbypassrls,rolconfig,
      (select jsonb_agg(jsonb_build_array(pg_get_userbyid(m.roleid),pg_get_userbyid(m.member),
        pg_get_userbyid(m.grantor),m.admin_option,m.inherit_option,m.set_option) order by m.roleid,m.member,m.grantor)
       from pg_auth_members m where r.oid in (m.member,m.roleid))) order by rolname)
    from pg_roles r where rolname in ('world_v2_admission_owner','world_v2_admission_release',
      'world_v2_finance_budget_source_reader','world_v2_social_source_reader',
       'world_v2_finance_budget_source_owner','world_v2_social_source_owner','world_v2_postwar_projection_owner'))
 ) as body
)
select case when current_setting('server_version_num')::int between 170000 and 179999
 and (select count(*)=23 and encode(sha256(convert_to(replace(jsonb_agg(jsonb_build_array(
 migration_id,artifact_sha256,source_repo_commit,release_order) order by release_order)::text,' ',''),'UTF8')),'hex')
 ='530cc4522fe42567d2308f7b514c62c40baf2c076b5171b68d0073cc0af9ed43' from world_v2.schema_release)
 and (select count(*) from guarded)=6
 and not exists(select from guarded g where g.relkind<>'r' or g.relpersistence<>'p' or g.relispartition or g.relhassubclass or g.relhasrules or g.relam<>(select oid from pg_am where amname='heap')
    or pg_relation_size(g.oid) is distinct from 0::bigint)
 and not exists(select from pg_constraint where conrelid in (select oid from guarded) and not convalidated)
 and not exists(select from pg_index where indrelid in (select oid from guarded) and not (indisvalid and indisready and indislive))
 and not exists(select from pg_inherits where inhparent in (select oid from guarded) or inhrelid in (select oid from guarded))
 and not exists(select from pg_trigger where tgrelid in (select oid from guarded) and tgisinternal and tgenabled<>'O')
 and not exists(select from pg_class where relnamespace='world_v2'::regnamespace and
    (relname ~ '^(runtime_|world_command_execution_)' or relname in ('isolated_clock_input','isolated_clock_head')) and relkind not in ('i','I') and oid not in (select oid from guarded))
 and (select count(*)=4 and bool_and(relkind='r' and relpersistence='p' and not relhassubclass and not relispartition)
   from pg_class where relnamespace='world_v2'::regnamespace and
   relname in ('world_writer_lease','command_submission','authoritative_event','current_commit_authorization'))
 and not exists(select from pg_class where relnamespace='world_v2'::regnamespace and
    relname in ('world_writer_lease','command_submission','authoritative_event','current_commit_authorization')
    and pg_relation_size(oid) is distinct from 0::bigint)
 then encode(sha256(convert_to(body::text,'UTF8')),'hex') end as digest from evidence
