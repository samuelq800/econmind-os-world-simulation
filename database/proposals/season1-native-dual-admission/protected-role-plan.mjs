/** Exactly typed temporary role edges in the reviewed protected transaction.
 * Existing production postgres has admin option but NO inherit/SET; grantor
 * supabase_admin. Do not alter that original edge. Add only postgres-granted
 * transaction-local edge; restore exact original on commit, rollback restores
 * everything on failure. No passwords, accounts, role creation, or network.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { capacityTransaction } from './capacity-plan.mjs';
const roles = Object.freeze({
  admission: ['world_v2_admission_owner', true, true],
  financeOwner: ['world_v2_finance_budget_source_owner', true, true],
  financePublisher: ['world_v2_finance_budget_source_publisher', false, true],
});
function edges(spec) {
  const names = spec.map(([role]) => "'" + role + "'").join(',');
  return `do $edges$ begin
 if current_user<>'postgres' or session_user<>'postgres' or current_setting('role')<>'none'
 or (select count(*) from pg_auth_members m join pg_roles r on r.oid=m.roleid
 join pg_roles u on u.oid=m.member join pg_roles g on g.oid=m.grantor
 where r.rolname in (${names}) and u.rolname='postgres')<>${spec.length}
 or (select count(*) from pg_auth_members m join pg_roles r on r.oid=m.roleid
 join pg_roles u on u.oid=m.member join pg_roles g on g.oid=m.grantor
 where r.rolname in (${names}) and u.rolname='postgres' and g.rolname='supabase_admin'
 and m.admin_option and not m.inherit_option and not m.set_option)<>${spec.length}
 then raise exception 'SEASON1_PROTECTED_ROLE_EDGE_DRIFT';end if;end $edges$;`;
}
function strip(sql) {
  const m = sql.match(
    /^(?:\s*--[^\n]*\n)*\s*begin(?: isolation level (?:repeatable read|read committed))?\s*;([\s\S]*)\bcommit\s*;\s*$/i,
  );
  if (!m) throw Error('EXACT_SINGLE_REVIEWED_TRANSACTION_REQUIRED');
  return m[1];
}
function wrap(body, spec, isolation = '') {
  return (
    `BEGIN${isolation};\n${edges(spec)}\n` +
    spec
      .map(
        ([role, inherit, set]) =>
          `GRANT ${role} TO postgres WITH ADMIN FALSE, INHERIT ${inherit}, SET ${set} GRANTED BY postgres;`,
      )
      .join('\n') +
    '\n' +
    body +
    '\n' +
    spec
      .map(([role]) => `REVOKE ${role} FROM postgres GRANTED BY postgres;`)
      .join('\n') +
    '\n' +
    edges(spec) +
    '\nCOMMIT;'
  );
}
export function admissionInstall(sql) {
  return wrap(strip(sql), [roles.admission]);
}
export function admissionPublish() {
  return wrap('SELECT world_v2.publish_season1_native_dual_admission();', [
    roles.admission,
  ]);
}
export function financeInstall(sql, reviewSql, capsuleSql) {
  return wrap(strip(sql) + '\n' + strip(reviewSql) + '\n' + strip(capsuleSql), [
    roles.financeOwner,
  ]);
}
export function financeCountry(country, ref, capsule) {
  return wrap(
    strip(capacityTransaction(country, ref, capsule)),
    [roles.financeOwner, roles.financePublisher],
    ' ISOLATION LEVEL READ COMMITTED',
  );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ref, country, capsuleFile] = process.argv.slice(2);
  const here = new URL('.', import.meta.url);
  if (mode === 'admission-install')
    console.log(
      admissionInstall(readFileSync(new URL('install.sql', here), 'utf8')),
    );
  else if (mode === 'admission-publish') console.log(admissionPublish());
  else if (mode === 'finance-install')
    console.log(
      financeInstall(
        readFileSync(
          new URL('../finance-budget-capacity-source.sql', here),
          'utf8',
        ),
        readFileSync(new URL('capacity-review.sql', here), 'utf8'),
        readFileSync(new URL('capacity-capsule.sql', here), 'utf8'),
      ),
    );
  else if (mode === 'finance-country')
    console.log(
      financeCountry(
        country,
        ref,
        JSON.parse(readFileSync(capsuleFile, 'utf8'))[country],
      ),
    );
  else throw Error('EXPLICIT_PROTECTED_RELEASE_MODE_REQUIRED');
}
