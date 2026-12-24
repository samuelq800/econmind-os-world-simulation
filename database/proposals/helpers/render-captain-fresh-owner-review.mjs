import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const own = 'world_v2_captain_source_owner',
  rd = 'world_v2_captain_source_reader',
  ad = 'world_v2_admission_owner',
  release = 'world_v2_admission_release';
const guard = (r) =>
  `(select count(*) from pg_auth_members where roleid='${r}'::regrole and member='postgres'::regrole)=1 and exists(select from pg_auth_members where roleid='${r}'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not inherit_option and not set_option) and not pg_has_role('postgres','${r}','SET') and not pg_has_role('postgres','${r}','USAGE') and not has_schema_privilege('${r}','world_v2','CREATE')`;
const roleSafe = (r) =>
  `exists(select from pg_roles where rolname='${r}' and not(rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))`;
const baseline = `do $captain_fresh$ begin if session_user<>'postgres' or current_user<>'postgres' or current_setting('role')<>'none' or not exists(select from pg_roles where rolname='postgres' and rolcreaterole and rolbypassrls and not rolsuper) or not exists(select from pg_roles where oid=10 and rolname='supabase_admin' and rolsuper) or exists(select from pg_roles where rolname in('${own}','${rd}')) or not (${roleSafe(ad)} and ${roleSafe(release)} and ${guard(ad)}) or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relkind='r' and c.relname in ('runtime_admission_publication_permit','runtime_admission_publication_revocation') and c.relowner='${ad}'::regrole and not c.relrowsecurity and not c.relforcerowsecurity)<>2 or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relkind='r' and c.relname in ('world_writer_lease','current_commit_authorization','opening_seed','runtime_read_seat','runtime_opening_admission','world_head','command_submission','command_receipt','authoritative_event') and c.relowner='postgres'::regrole)<>9 then raise exception 'CAPTAIN_FRESH_EXACT_BASELINE' using errcode='42501';end if;end $captain_fresh$;
set local createrole_self_grant='';
create role ${own} nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
create role ${rd} nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;\n`;
const restore = `do $captain_restore$ begin if not (${roleSafe(own)} and ${roleSafe(rd)} and ${guard(own)} and ${guard(rd)} and ${guard(ad)}) then raise exception 'CAPTAIN_SCOPE_RESTORE';end if;end $captain_restore$;\n`;
const strip = (s) => {
  const m = s.match(/^(?:\s*--[^\n]*\n)*\s*begin;([\s\S]*)\bcommit;\s*$/i);
  if (!m) throw Error('CAPTAIN_EXACT_TRANSACTION');
  return m[1];
};
const one = (s, a, b) => {
  if (s.split(a).length !== 2) throw Error('CAPTAIN_EXACT_ANCHOR');
  return s.replace(a, () => b);
};
export function renderCaptainFreshReview(custody, publication) {
  if (
    sha(custody) !==
      '80764e1fa83387a53966a530f573d500aa6b309ef84d0e93329a44a52db33b52' ||
    sha(publication) !==
      '95a23461cc7a70352ca3f0fffec20484e45d464e6ce0e20fb038de6abafd8094'
  )
    throw Error('CAPTAIN_EXACT_SOURCE');
  let p = strip(publication);
  const combined = `grant select on world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to ${own};`,
    update = `grant update(authorization_id)on world_v2.runtime_admission_publication_permit to ${own};`;
  p = one(
    p,
    combined,
    `grant select on world_v2.runtime_opening_admission to ${own};\ngrant ${ad} to postgres with admin false,inherit false,set true granted by postgres;\nset local role ${ad};\ngrant select on world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to ${own};\n${update}\nreset role;\nrevoke ${ad} from postgres granted by postgres;`,
  );
  p = one(p, '\n' + update + '\ncreate policy', '\ncreate policy');
  const loop = p.match(
    /do \$\$declare t text;begin foreach t in array array\['runtime_opening_admission','runtime_admission_publication_permit'\]loop[\s\S]*?end loop;end;\$\$;/,
  )?.[0];
  if (!loop) throw Error('CAPTAIN_EXACT_POLICY_LOOP');
  const first = loop.replace(
      "'runtime_opening_admission','runtime_admission_publication_permit'",
      "'runtime_opening_admission'",
    ),
    second = loop.replace(
      "'runtime_opening_admission','runtime_admission_publication_permit'",
      "'runtime_admission_publication_permit'",
    );
  p = one(
    p,
    loop,
    `${first}\ngrant ${ad} to postgres with admin false,inherit false,set true granted by postgres;\nset local role ${ad};\n${second}\nreset role;\nrevoke ${ad} from postgres granted by postgres;`,
  );
  return (
    `BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'REVIEW_ONLY_UNBOUND_CAPTAIN';END $review_only$;\n` +
    baseline +
    restore +
    `grant ${own} to postgres with admin false,inherit true,set true granted by postgres;\n` +
    strip(custody) +
    p +
    `\nrevoke ${own} from postgres granted by postgres;\n` +
    restore +
    'COMMIT;'
  );
}
