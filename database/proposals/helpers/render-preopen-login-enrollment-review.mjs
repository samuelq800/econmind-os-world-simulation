/** Exact fixed-role source review; not an enrollment or credential delivery.
 * Generate only ephemeral fixture credentials here unless a separate protected
 * operator explicitly authorizes actual enrollment. No secret logging. */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
export const roles = Object.freeze([
  'world_v2_preopen_release',
  'world_v2_preopen_writer',
  'world_v2_preopen_fact',
  'world_v2_preopen_state',
  'world_v2_preopen_query',
]);
const queryRole = roles[4],
  group = 'world_v2_postwar_projection_reader',
  owner = 'world_v2_preopen_owner';
const signatures = [
  [
    'world_v2.register_preopen(text,text)',
    'world_v2.revoke_preopen(text,text,text)',
  ],
  [
    'world_v2.extend_preopen_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz)',
  ],
  ['world_v2.read_preopen_fact(text)'],
  ['world_v2.read_preopen_current(text)'],
  [
    'world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text)',
    'world_v2.postwar_projection_reader_allowed()',
    'world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text)',
    'world_v2.read_postwar_office_projection_seats(text)',
  ],
];
const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
const list = (x) => x.map(quote).join(',');
const sqlArray = (x) => 'ARRAY[' + list(x) + ']::text[]';
const readOnly = roles.slice(2);
const need = (ok, c) => {
  if (!ok) throw Error('PREOPEN_LOGIN_ENROLLMENT_REVIEW_' + c);
};
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'PREOPEN_LOGIN_ENROLLMENT_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const h0 = `EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0) AND NOT EXISTS(SELECT FROM world_v2.preopen_ticket) AND NOT EXISTS(SELECT FROM world_v2.preopen_registration) AND NOT EXISTS(SELECT FROM world_v2.preopen_lease_fact) AND NOT EXISTS(SELECT FROM world_v2.world_writer_lease) AND NOT EXISTS(SELECT FROM world_v2.command_submission) AND NOT EXISTS(SELECT FROM world_v2.authoritative_event) AND NOT EXISTS(SELECT FROM world_v2.runtime_read_seat)`;
function guard(expectLogin) {
  return `DO $scope$ DECLARE r record;actual text[];ro oid;BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none' OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper) OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper) THEN RAISE EXCEPTION 'PREOPEN_LOGIN_EXACT_NATIVE_INSTALLER_REQUIRED';END IF;
 IF NOT (${h0}) THEN RAISE EXCEPTION 'PREOPEN_LOGIN_H0_REQUIRED';END IF;
 FOR r IN SELECT * FROM (VALUES
 ${roles.map((r, i) => '(' + quote(r) + ',' + (r === queryRole ? 'true' : 'false') + ',' + (readOnly.includes(r) ? 'true' : 'false') + ',' + sqlArray(signatures[i].sort()) + ')').join(',\n')}
 )v(n,inherits,read_only,expected) LOOP
 ro:=to_regrole(r.n);
 IF ro IS NULL OR NOT EXISTS(SELECT FROM pg_roles p WHERE p.oid=ro AND p.rolcanlogin=${expectLogin} AND p.rolinherit=r.inherits AND NOT(p.rolsuper OR p.rolbypassrls OR p.rolcreaterole OR p.rolcreatedb OR p.rolreplication))
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid=ro)<>1
 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid=ro AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR has_schema_privilege(ro,'world_v2','CREATE') OR NOT has_schema_privilege(ro,'world_v2','USAGE')
 OR (SELECT count(*) FROM pg_auth_members WHERE member=ro)<>(CASE WHEN r.n='${queryRole}' THEN 1 ELSE 0 END)
 OR (r.n='${queryRole}' AND (NOT EXISTS(SELECT FROM pg_auth_members WHERE member=ro AND roleid='${group}'::regrole AND grantor='postgres'::regrole AND NOT admin_option AND inherit_option AND NOT set_option) OR pg_has_role(ro,'${group}','SET') OR NOT pg_has_role(ro,'${group}','USAGE')))
 OR EXISTS(SELECT FROM pg_db_role_setting WHERE setrole=ro AND (setdatabase<>0 OR NOT r.read_only OR setconfig<>ARRAY['default_transaction_read_only=on']))
 OR (r.read_only AND NOT EXISTS(SELECT FROM pg_db_role_setting WHERE setrole=ro AND setdatabase=0 AND setconfig=ARRAY['default_transaction_read_only=on']))
 OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='world_v2' AND c.relkind IN('r','p','v','m','f') AND (has_table_privilege(ro,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(ro,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 THEN RAISE EXCEPTION 'PREOPEN_LOGIN_ROLE_SCOPE_MISMATCH: %',r.n;END IF;
 SELECT coalesce(array_agg((p.oid::regprocedure::text) ORDER BY p.oid::regprocedure::text COLLATE "C"),ARRAY[]::text[]) INTO actual
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='world_v2' AND p.prosecdef AND has_function_privilege(ro,p.oid,'EXECUTE');
 IF actual IS DISTINCT FROM (SELECT array_agg(to_regprocedure(x)::text ORDER BY to_regprocedure(x)::text COLLATE "C") FROM unnest(r.expected)x) OR EXISTS(SELECT FROM pg_proc p WHERE p.oid IN(SELECT to_regprocedure(x) FROM unnest(r.expected)x)
 AND (p.proowner<>CASE WHEN r.n='${queryRole}' THEN 'world_v2_postwar_projection_owner'::regrole ELSE '${owner}'::regrole END OR EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))) THEN RAISE EXCEPTION 'PREOPEN_LOGIN_EXACT_FUNCTION_SCOPE: %',r.n;END IF;
 END LOOP;END $scope$;\n`;
}
// PostgreSQL SCRAM verifier for high-entropy ASCII passwords. The password
// remains in caller memory; no actual verifier or password is printed.
export function generatePreopenFixtureCredentials() {
  return Object.fromEntries(
    roles.map((role) => {
      const password = randomBytes(32).toString('base64url'),
        salt = randomBytes(16);
      const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
      const client = createHmac('sha256', salted).update('Client Key').digest();
      const stored = createHash('sha256').update(client).digest('base64');
      const server = createHmac('sha256', salted)
        .update('Server Key')
        .digest('base64');
      return [
        role,
        {
          password,
          verifier:
            'SCRAM-SHA-256$4096:' +
            salt.toString('base64') +
            '$' +
            stored +
            ':' +
            server,
        },
      ];
    }),
  );
}
export function renderPreopenLoginEnrollmentReview(verifiers) {
  need(
    verifiers &&
      Object.keys(verifiers).sort().join(',') === [...roles].sort().join(','),
    'FIXED_ROLE_SET',
  );
  const valid =
    /^SCRAM-SHA-256\$4096:([A-Za-z0-9+/]{22}==)\$([A-Za-z0-9+/]{43}=):([A-Za-z0-9+/]{43}=)$/u;
  const salts = new Set(),
    keys = new Set();
  for (const r of roles) {
    const m = typeof verifiers[r] === 'string' && verifiers[r].match(valid);
    need(
      m &&
        Buffer.from(m[1], 'base64').length === 16 &&
        Buffer.from(m[2], 'base64').length === 32 &&
        Buffer.from(m[3], 'base64').length === 32,
      'SCRAM_VERIFIER_FORMAT',
    );
    salts.add(m[1]);
    keys.add(m[2]);
    keys.add(m[3]);
  }
  need(salts.size === 5 && keys.size === 10, 'DISTINCT_CREDENTIALS');
  const sql =
    'BEGIN ISOLATION LEVEL READ COMMITTED;\n' +
    sentinel +
    'SET LOCAL search_path=pg_catalog,pg_temp;\nLOCK TABLE world_v2.world_head IN SHARE ROW EXCLUSIVE MODE;\n' +
    guard(false) +
    roles
      .map(
        (r) =>
          'ALTER ROLE ' + r + ' LOGIN PASSWORD ' + quote(verifiers[r]) + ';',
      )
      .join('\n') +
    '\n' +
    guard(true) +
    'COMMIT;';
  need(
    Buffer.byteLength(sql) < 50000 &&
      !/\bGRANT\b|CREATE ROLE|CREATE USER/i.test(sql),
    'LOGIN_ONLY_NO_GRANTS',
  );
  // Deliberately abort-first. An independent protected native approval and
  // secure credential delivery are not conferred by rendering SQL or SHA.
  return { classification: 'REVIEW_ONLY_NOT_EXECUTABLE', sql, sha256: H(sql) };
}
