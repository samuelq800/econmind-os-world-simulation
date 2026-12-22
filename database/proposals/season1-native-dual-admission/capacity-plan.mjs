/** Source-only release plan generator. No production credentials, fetch, DB,
 * or execution. Run each exact generated transaction only in the protected
 * release. On unknown COMMIT reconcile via independent readback, no blind retry.
 */
const world='WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const fingerprint='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const seedSha='fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4';
export const countries=Object.freeze(Array.from({length:70},(_,i)=>'COUNTRY_'+String(i+1).padStart(2,'0')));
const checkRef=(ref)=>{if(!/^ADMISSION_[A-F0-9]{64}$/.test(ref))throw Error('EXACT_REAL_ADMISSION_REFERENCE_REQUIRED');};
export function capacityTransaction(country,ref){
 if(!countries.includes(country))throw Error('COUNTRY_OUTSIDE_EXACT_70');checkRef(ref);
 return `begin isolation level repeatable read;
 set local search_path=pg_catalog,pg_temp;
 do $guard$ begin
 if session_user<>'postgres' or current_user<>'postgres' or current_setting('role')<>'none'
 or to_regprocedure('world_v2.publish_finance_budget_capacity(text,text,text,text,text)') is null
 then raise exception 'SEASON1_PROTECTED_PUBLISHER_REQUIRED';end if;
 perform 1 from world_v2.world_head where world_id='${world}' and world_version=0 and event_sequence=0 for share;
 if not found or exists(select from world_v2.command_submission) or exists(select from world_v2.authoritative_event)
 or exists(select from world_v2.runtime_read_seat) or exists(select from world_v2.world_writer_lease)
 then raise exception 'SEASON1_PREOPEN_H0_REQUIRED';end if;
 perform 1 from world_v2.runtime_admission_publication_permit p
 join world_v2.runtime_opening_admission a on a.admission_ref='ADMISSION_'||upper(p.authorization_sha256)
 where p.world_id='${world}' and a.world_id=p.world_id and a.seed_id=p.seed_id and a.seed_fingerprint=p.seed_fingerprint
 and a.model_version=p.model_version and a.replay_binding=p.replay_binding and a.admitted_at_real>=p.valid_from and a.admitted_at_real<p.valid_until
 and p.seed_fingerprint='${fingerprint}' and a.admission_ref='${ref}'
 and p.authorization_kind=a.authorization_kind and p.authorization_kind='DUAL_ADMIN_NATIVE'
 and not exists(select from world_v2.runtime_admission_publication_revocation r where r.authorization_id=p.authorization_id)
 for share of p;
 if not found then raise exception 'SEASON1_REAL_ADMISSION_REQUIRED';end if;
 end $guard$;
 set local role world_v2_finance_budget_source_publisher;
 select world_v2.publish_finance_budget_capacity('${world}','${country}','${fingerprint}','${ref}','${seedSha}') as native_source_sha256;
 reset role;
 do $readback$ begin
 if not exists(select from world_v2.finance_budget_capacity_original
 where world_id='${world}' and country_id='${country}' and seed_fingerprint='${fingerprint}'
 and admission_ref='${ref}' and canonical_seed_sha256='${seedSha}' and source_sha256=encode(sha256(convert_to(source_text,'UTF8')),'hex'))
 then raise exception 'SEASON1_NATIVE_CAPACITY_READBACK_MISSING';end if;end $readback$;
 commit;`;
}
export function capacityReadback(ref){
 checkRef(ref);
 return `begin isolation level repeatable read read only;
 set local search_path=pg_catalog,pg_temp;
 select jsonb_build_object('admissionRef','${ref}','canonicalSeedSha256','${seedSha}',
 'countryCount',count(*),'rawSourceHashes',jsonb_object_agg(country_id,source_sha256 ORDER BY country_id),
 'exactRoster',array_agg(country_id ORDER BY country_id)=array(select 'COUNTRY_'||lpad(i::text,2,'0') from generate_series(1,70)i),
 'exactBindings',bool_and(seed_fingerprint='${fingerprint}' AND admission_ref='${ref}' AND canonical_seed_sha256='${seedSha}'
 AND source_sha256=encode(sha256(convert_to(source_text,'UTF8')),'hex')),
 'revoked',exists(select from world_v2.finance_budget_capacity_revocation r join world_v2.finance_budget_capacity_original c using(capacity_ref)where c.world_id='${world}'),
 'admissionActive',exists(select from world_v2.runtime_opening_admission a join world_v2.runtime_admission_publication_permit p
 on a.admission_ref='ADMISSION_'||upper(p.authorization_sha256)
 where a.world_id='${world}' and a.admission_ref='${ref}' and p.world_id=a.world_id and p.seed_fingerprint=a.seed_fingerprint
 and p.seed_id=a.seed_id and p.model_version=a.model_version and p.replay_binding=a.replay_binding
 and a.admitted_at_real>=p.valid_from and a.admitted_at_real<p.valid_until and a.authorization_kind=p.authorization_kind
 and not exists(select from world_v2.runtime_admission_publication_revocation r where r.authorization_id=p.authorization_id))) as evidence
 from world_v2.finance_budget_capacity_original where world_id='${world}';
 rollback;`;
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){
 const [kind,ref,country]=process.argv.slice(2);
 if(kind==='country')console.log(capacityTransaction(country,ref));
 else if(kind==='readback')console.log(capacityReadback(ref));
 else throw Error('REQUIRES_EXACT_ADMISSION_AND_EXPLICIT_MODE');
}
