with expected(signature,sha256,grantee) as (values ('world_v2.register_preopen_epoch(text,text)','376a01bd285760f3e575b35c1bce03922e7b8b2ca43b310acf7226161b94d8a6','world_v2_preopen_release'),('world_v2.revoke_preopen_epoch(text,text,text)','abb955ba966ec7183c5d91e605254cf0495f94b7f822ee5671b244d3b7982e59','world_v2_preopen_release'),('world_v2.extend_preopen_epoch_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz,bigint)','aed3149061dfede02ec78a82a674d03bd368122b51b333f54bf8bacfd34fe04d','world_v2_preopen_writer'),('world_v2.read_preopen_epoch_fact(text)','02ea46e507f1904d1855c810583b9d4182a09c52b3880f3c94b642e64e8c266e','world_v2_preopen_fact'),('world_v2.read_preopen_epoch_current(text)','5e9bb6136d5d9e997040263cd7ee7fd484fdcf185600f3ce638576fe5ca38bc6','world_v2_preopen_state'),('world_v2.review_preopen_epoch_issuer_checkpoint(text,bigint)','f4a518d3e13e6a6dd4c4a394f4d446980c4e18ac37c8be988e31b8968ebca328','postgres'),('world_v2.assert_preopen_epoch_issuer_sources(text,text,text)','b861f84d7e2a1f6e6ec5b48790cdd9b0c72d276a82714de77d2fb5da7ddab41f','postgres'),('world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb)','24fdbd12d81fd09db98d41b2cb27eb9bfc6c3a92990d9d51c4f03daea0f96133','postgres'),('world_v2.inspect_continuous_preopen_epoch_predecessor(text,text,bigint,boolean)','1924e7e6f4a5513cb8e2eb49d97d12a2566b314a07c72c543ae882122b4f6cee','postgres'),('world_v2.consume_continuous_preopen_epoch_predecessor(text,text,bigint,text,text)','0df87d469e1c8d9c0a87c32cfa0feeca1fa59eacc678c7f60ab14b0a164340df','postgres'))
select
 (select count(*)=10 and bool_and(p.prosecdef and p.proowner=to_regrole('world_v2_preopen_epoch_owner')
    and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=e.sha256
    and has_function_privilege(to_regrole(e.grantee),p.oid,'EXECUTE')
    and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where a.grantee not in (p.proowner,to_regrole(e.grantee)) or (a.grantee=to_regrole(e.grantee) and a.is_grantable)))
  from expected e join pg_proc p on p.oid=to_regprocedure(e.signature)) as exact_functions,
 exists(select from pg_roles r where r.rolname='world_v2_preopen_epoch_owner'
  and not(r.rolcanlogin or r.rolinherit or r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls)
  and not exists(select from pg_auth_members m where m.roleid=r.oid or m.member=r.oid)) as isolated_owner,
 (select count(*)=1 from pg_trigger t where t.tgrelid=to_regclass('world_v2.preopen_ticket') and t.tgname='preopen_ticket_v2_cutover_no_insert'
  and t.tgenabled='O' and t.tgtype=6 and not t.tgisinternal
  and t.tgfoid=to_regprocedure('world_v2.reject_authoritative_history_mutation()')) as exact_v1_cutover,
 not exists(select from world_v2.preopen_ticket) and not exists(select from world_v2.preopen_epoch_ticket) as no_ticket,
 not exists(select from world_v2.world_writer_lease) as no_lease,
 (select count(*)=1 and bool_and(world_version=0 and event_sequence=0) from world_v2.world_head
  where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1') as h0