// Offline World proposal compiler. No production registration or connection.
// Inputs to this module must originate in separately protected OS enrollment.
import { createHash, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
const hash = (x) => createHash('sha256').update(x).digest('hex');
const requireProof = (ok, code) => {
  if (!ok) throw Error('EXISTING_H0_' + code);
};
function pinned(name, pin) {
  const raw = readFileSync(
    new URL('../database/proposals/' + name, import.meta.url),
    'utf8',
  );
  requireProof(hash(raw) === pin, 'SOURCE');
  return raw;
}
const local = (name, pin) =>
  pinned('season1-existing-h0/' + name + '.sql', pin);
const catalog = local(
  'profile',
  'fc4bb1107ebd8501bc097229deb4b1bb8eb762739e177c58af0d53dbede2e699',
);
export const attachConflicts = local(
  'attach-conflicts',
  'd22fc6549cfa21a3c7a46b72196fd094313667ab3bc26559f78307701767c659',
);
// Retain the original digest when clear. Recheck during observation and H0,
// without imposing a vacancy requirement on the installed receipt readers.
export const profile = `select case when (${attachConflicts}) is null then (${catalog}) end as digest`;
const closed = local(
  'closed-state',
  'f97cf97f9be6cb1593e51cdbcf899f023650059459cde12db43aa1b6f8041cf1',
);
const controls = local(
  'closed',
  '3372cdefcaf89e3dad0b23d61ca3767ec9a3d79050e96ea8d09bdceeb6202e8a',
);
const prefix = local(
  'forward',
  'cb0524f907b796ea9248400652cc345f7765a03b10cf9077e26fa623372b900f',
);
const observer = pinned(
  'season1-h0-observer/install.sql',
  '31f5023aa546a14b90c9d1fb77d918a1f97b2ff8aa86baa92474c794aeae4d71',
);
const h0 = pinned(
  'season1-fixed-h0-initialization.sql',
  'e92e1e00215d0470260fa53b7b460a655ee7503d2f7f72822ce421ebf2dda4e7',
);
const companion = pinned(
  'season1-fixed-h0-enrollment-companion.sql',
  '111e68b61e1f9a9caf43b28f9f14523f632bed0c43f1174d6ec4bb7afb8e29a9',
);
const forward = pinned(
  'season1-490-forward/install.sql',
  '62cae5ba9c5506934737630755c9dc6bf5e378deb8f7d43a039c5f0a4a1521ff',
);
const sha = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/u.test(x);
const once = (sql, token, replacement) => {
  const parts = sql.split(token);
  requireProof(parts.length === 2, 'BOUNDARY');
  return parts.join(replacement);
};
// Same catalog contract at each existing transaction boundary, before DDL.
// The aggregate returns only fixed object names, never arbitrary catalog data.
const preflight = (sql, marker) =>
  once(
    sql,
    marker,
    `do $attach_slots$
declare occupied text := (${attachConflicts});
begin
  if occupied is not null then
    raise exception 'SEASON1_ATTACH_CONFLICT %', occupied using errcode='42710';
  end if;
end $attach_slots$;
${marker}`,
  );
const fill = (sql, values) =>
  sql.replace(/@([A-Z_]+)@/gu, (_, k) => {
    requireProof(Object.hasOwn(values, k), 'TOKEN');
    return String(values[k]);
  });
const gap = (sql, test) =>
  once(
    sql.replace(
      /^ +or to_regclass\('world_v2\.(runtime_read_seat|world_command_execution_registration)'\) is not null\n/gmu,
      '',
    ),
    "or to_regclass('world_v2.runtime_opening_admission') is not null",
    'or ' + test,
  );
const veto = '(' + closed + ') is distinct from true';
const validOid = (v) => Number.isInteger(v) && v > 0 && v <= 4294967295;
const seedEmpty =
  " or pg_relation_size('world_v2.opening_seed'::regclass) is distinct from 0::bigint";
const heldProfileTest = (blocked) =>
  '(' + profile + ") is distinct from '" + blocked + "' or " + veto;

// Compile only the separately approved installer. The two login OIDs do not
// exist until installation commits and the independent observer reads them.
export function reviewObserverProgram(input) {
  const fields = [
    'before',
    'blocked',
    'target',
    'binding',
    'registrar',
    'expires',
  ];
  requireProof(
    input !== null &&
      typeof input === 'object' &&
      Reflect.ownKeys(input).length === fields.length &&
      fields.every((key) => Object.hasOwn(input, key)),
    'REGISTRATION',
  );
  const { before, blocked, target, binding, registrar, expires } = input;
  requireProof(
    [before, blocked, target, binding].every(sha) &&
      before !== blocked &&
      validOid(registrar) &&
      typeof expires === 'string' &&
      Number.isFinite(Date.parse(expires)) &&
      new Date(expires).toISOString() === expires,
    'REGISTRATION',
  );
  const beforeTest = '(' + profile + ") is distinct from '" + before + "'";
  const marker = 'create function world_v2.observe_season1_h0_enrollment()';
  const [initial, observed] = observer.split(marker);
  const observe = fill(
    gap(initial, beforeTest + seedEmpty) +
      marker +
      gap(
        observed,
        '(case when h0_owner is null then ' +
          beforeTest +
          ' else ' +
          heldProfileTest(blocked) +
          ' end)' +
          seedEmpty,
      ),
    {
      TARGET: target,
      REGISTRAR_OID: registrar,
      OBSERVER_BINDING: binding,
      EXPIRES_AT: expires,
    },
  );
  return preflight(observe, 'do $prerequisite$');
}

export function reviewPrograms(input) {
  const {
    before,
    blocked,
    target,
    binding,
    registrar,
    expires,
    writer,
    reader,
    sourceReader,
    admissionOid,
  } = input;
  requireProof(
    [writer, reader, sourceReader, admissionOid].every(validOid) &&
      new Set([registrar, writer, reader, sourceReader]).size === 4,
    'REGISTRATION',
  );
  const observe = reviewObserverProgram({
    before,
    blocked,
    target,
    binding,
    registrar,
    expires,
  });
  const afterTest = heldProfileTest(blocked);
  const args = {
    TARGET_SHA: target,
    REGISTRAR_OID: registrar,
    WRITER_OID: writer,
    READER_OID: reader,
    EXPIRES_AT: expires,
    LEDGER_SHA:
      '530cc4522fe42567d2308f7b514c62c40baf2c076b5171b68d0073cc0af9ed43',
  };
  const control = fill(controls, { PROFILE: profile, BEFORE: before });
  const install = once(
    gap(
      once(
        h0,
        `grant select on world_v2.schema_release, world_v2.world_head, world_v2.opening_seed,
  world_v2.command_submission, world_v2.authoritative_event, world_v2.world_writer_lease
  to world_v2_season1_h0_owner;`,
        `grant select
  on world_v2.schema_release to world_v2_season1_h0_owner;
grant select(world_id) on world_v2.command_submission,world_v2.authoritative_event,
  world_v2.world_writer_lease to world_v2_season1_h0_owner;
grant select on world_v2.opening_seed,world_v2.world_head to world_v2_season1_h0_owner;`,
      ),
      afterTest,
    ),
    'begin;',
    `begin;
 set local search_path=pg_catalog,pg_temp;
 set local lock_timeout='3s';
 ${control}
 do $control$ begin
 if ${afterTest}${seedEmpty} or exists(select from world_v2.world_head)
 then raise exception 'SEASON1_CONTROL_DENIED'; end if; end $control$;`,
  );
  const mark =
    'revoke create on schema world_v2 from world_v2_season1_h0_owner;';
  const enroll = once(
    once(install, mark, mark + '\n' + fill(companion, args)),
    '  if not empty_target and (',
    `  if empty_target and pg_relation_size('world_v2.opening_seed'::regclass) is distinct from 0::bigint
  then raise exception 'SEASON1_HIDDEN_SEED'; end if;
  if not empty_target and (`,
  );
  // Preserve the OS ownership splice marker and the original permit guard.
  // The OS outer transaction must still supply the target, catalog, receipt,
  // permit, runtime EXECUTE bindings and the 24th release entry.
  const start = forward.indexOf('set local createrole_self_grant');
  const end = forward.indexOf(
    '-- Forward revision of runtime-read-binding-storage.sql',
  );
  const simulation = forward.indexOf(
    '-- Forward revision of season1-opening-simulation-source.sql',
  );
  const transfer = '-- Complete ownership transfers after ACL and RLS DDL.';
  const tail = forward.indexOf(
    'alter table world_v2.season1_simulation_permit owner',
  );
  requireProof(
    start > 0 &&
      end > start &&
      simulation > end &&
      tail > forward.indexOf(transfer) &&
      forward.indexOf(transfer) > simulation,
    'FORWARD',
  );
  // A validated, local CHECK on the same ordinary heap is an exclusion
  // proof for this one World even when other Worlds publish. Forbid child
  // relations. The installation and import gates still demand global quiet.
  const held = `select exists(
    select from pg_class c join pg_constraint k on k.conrelid=c.oid
    where c.oid=${admissionOid}::oid
      and c.oid='world_v2.runtime_opening_admission'::regclass
      and c.relkind='r' and c.relpersistence='p'
      and not c.relispartition and not c.relhassubclass
      and not exists(select from pg_inherits where inhparent=c.oid or inhrelid=c.oid)
      and k.conname='season1_block_admission_until_review'
      and k.contype='c' and k.convalidated and k.conislocal
      and pg_get_expr(k.conbin,k.conrelid) = '(world_id <> ''WORLD_POSTWAR_GCU_OPENING_20261029_V1''::text)'
  )`;
  let body = forward.slice(simulation, forward.indexOf(transfer));
  body = once(
    body,
    "exists (select 1 from world_v2.runtime_opening_admission where world_id = a->>'worldId')",
    veto,
  );
  body = once(
    body,
    'if a is null or observed_target is null',
    'if not (' + held + ') or a is null or observed_target is null',
  );
  body = once(
    body,
    'exists (select 1 from world_v2.runtime_opening_admission r where r.world_id = p_world)',
    'not (' + held + ')',
  );
  // The receipt definer calls source internally. Check the original login
  // and its effective EXECUTE rights, never the nested definer's current_user.
  // The signed permit keeps the H0 receipt reader. The reviewed attachment
  // separately binds the normal source consumer by OID on this exact target.
  const readScope = `select r.oid from pg_roles r
    where r.oid in (${reader}::oid,${sourceReader}::oid)
      and (r.rolname = 'world_v2_season1_h0_reader') = (r.oid = ${reader}::oid)
      and r.rolcanlogin and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole
        or r.rolcreatedb or r.rolreplication or r.rolinherit)
      and not exists(select from pg_auth_members m where r.oid in (m.member,m.roleid))
      and has_schema_privilege(r.oid,'world_v2','USAGE')
      and not has_schema_privilege(r.oid,'world_v2','CREATE')
      and has_function_privilege(r.oid,'world_v2.read_season1_simulation_source(text)','EXECUTE') = (r.oid = ${sourceReader}::oid)
      and has_function_privilege(r.oid,'world_v2.read_season1_simulation_receipt(text)','EXECUTE') = (r.oid = ${reader}::oid)
      and not has_function_privilege(r.oid,'world_v2.read_season1_simulation_source(text)','EXECUTE WITH GRANT OPTION')
      and not has_function_privilege(r.oid,'world_v2.read_season1_simulation_receipt(text)','EXECUTE WITH GRANT OPTION')
      and not has_function_privilege(r.oid,'world_v2.read_season1_simulation_permit(text)','EXECUTE')
      and not has_function_privilege(r.oid,'world_v2.import_season1_simulation_source(text,text,text)','EXECUTE')
      and not exists(select from pg_class c where c.relnamespace='world_v2'::regnamespace
        and c.relkind in ('r','p','v','m','f') and (
          has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')
          or has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES')
          or ((r.oid=${reader}::oid or c.relname in ('opening_seed_simulation_source','season1_simulation_permit'))
            and has_any_column_privilege(r.oid,c.oid,'SELECT'))))`;
  const separated = `(select count(*) from (${readScope}) scoped) = 2`;
  // Refuse a misbound or unusable receipt path before the import can write.
  body = once(
    body,
    "coalesce(a->>'readerRole', '') in ('', a->>'publisherRole')",
    `a->>'readerRole' is distinct from 'world_v2_season1_h0_reader'
     or a->>'readerRole' = a->>'publisherRole' or not ${separated}`,
  );
  body = once(
    body,
    "world_v2.season1_simulation_caller_allowed(a->>'readerRole') is distinct from true",
    `a->>'readerRole' is distinct from 'world_v2_season1_h0_reader'
     or session_user::text = a->>'publisherRole'
     or not exists (${readScope}
       and world_v2.season1_simulation_caller_allowed(r.rolname::text))`,
  );
  const attach =
    `lock table only world_v2.runtime_opening_admission in share row exclusive mode;
 do $existing$ begin
 if ${afterTest} or not (${held}) or current_user<>session_user or current_user<>'postgres'
 or not exists(select from pg_roles where rolname=session_user and oid=${registrar} and not rolsuper)
 or world_v2.season1_h0_target_sha256() is distinct from '${target}'
 or clock_timestamp()>='${expires}'::timestamptz
 then raise exception 'SEASON1_FORWARD_DENIED'; end if; end $existing$;
 ` +
    forward.slice(start, end) +
    prefix +
    body +
    transfer +
    '\n' +
    forward.slice(tail) +
    `
do $readers$ begin
      if not ${separated} then
        raise exception 'SEASON1_SEPARATE_READERS_REQUIRED' using errcode='42501';
      end if;
    end $readers$;`;
  return Object.freeze({
    observe,
    enroll: preflight(enroll, 'do $closed$'),
    attach: preflight(attach, 'do $existing$'),
  });
}
// Additional, domain-separated review gate. Never accepts the old signed SQL.
// Supports no dynamic role, SQL, signer or operation from a dispatch payload.
export function approvalBytes(operation, program, scope) {
  const {
    run,
    attempt,
    actor,
    trigger,
    approver,
    approvedRun,
    job,
    check,
    os,
    world,
    approval,
    ticket,
    witness,
    target,
  } = scope;
  requireProof(
    ['observe', 'enroll', 'attach', 'initialize', 'import'].includes(
      operation,
    ) &&
      [run, job, check].every((x) => Number.isSafeInteger(x) && x > 0) &&
      attempt === 1 &&
      actor === 134145263 &&
      trigger === actor &&
      approver === 258837680 &&
      approvedRun === run &&
      [approval, ticket, witness, target].every(sha) &&
      [os, world].every(
        (x) => typeof x === 'string' && /^[0-9a-f]{40}$/u.test(x),
      ),
    'RUN',
  );
  return Buffer.from(
    'EconMindWorld/season1-existing-h0/v1\n' +
      JSON.stringify([
        operation,
        hash(program),
        hash(readFileSync(new URL(import.meta.url))),
        run,
        attempt,
        actor,
        trigger,
        approver,
        approvedRun,
        job,
        check,
        os,
        world,
        approval,
        ticket,
        witness,
        target,
      ]),
  );
}
export function verifyApproval(operation, program, scope, trust, signatures) {
  const bytes = approvalBytes(operation, program, scope);
  const keys = ['native', 'issuer', 'witness'].map((role) => {
    const key = trust[role];
    requireProof(
      key?.type === 'public' &&
        key.asymmetricKeyType === 'ed25519' &&
        verify(null, bytes, key, signatures[role]),
      'SIGNATURE',
    );
    return hash(key.export({ type: 'spki', format: 'der' }));
  });
  requireProof(new Set(keys).size === keys.length, 'INDEPENDENCE');
  return hash(bytes);
}
