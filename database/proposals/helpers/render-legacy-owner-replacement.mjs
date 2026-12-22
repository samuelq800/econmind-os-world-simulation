/** Review-only atomic installation for the existing Finance/Social owners.
 * No production pins, data, credentials or native dispatch. Existing legacy
 * preactivation triggers are intentionally untouched. */
import { createHash } from "node:crypto";
import { renderLegacyChunkedAdapter } from "./render-legacy-chunked-adapters.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const specs = [
  [
    "finance-policy",
    "world_v2_finance_budget_source_owner",
    "publish_finance_budget_policy(text,text,text,text,text,text)",
  ],
  [
    "social-single",
    "world_v2_social_source_owner",
    "register_social_operating_source(text,text)",
  ],
  [
    "social-world",
    "world_v2_social_source_owner",
    "register_social_operating_source_world(text)",
  ],
];
const dollar = (value) => {
  const tag = "$source_" + sha(value).slice(0, 16) + "$";
  if (value.includes(tag)) throw Error("LEGACY_OWNER_SOURCE_TAG_COLLISION");
  return tag + value + tag;
};
function roleGuard(owner) {
  return `(SELECT count(*) FROM pg_auth_members WHERE roleid='${owner}'::regrole AND member='postgres'::regrole)=1
 AND EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='${owner}'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 AND NOT pg_has_role('postgres','${owner}','SET') AND NOT pg_has_role('postgres','${owner}','USAGE')
 AND NOT has_schema_privilege('${owner}','world_v2','CREATE')`;
}
export function renderLegacyOwnerReplacement(inputs) {
  if (
    Object.keys(inputs).sort().join(",") !==
    specs
      .map(([k]) => k)
      .sort()
      .join(",")
  )
    throw Error("LEGACY_OWNER_EXACT_SET_REQUIRED");
  const out = [
    `DO $legacy_install$ BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
 THEN RAISE EXCEPTION 'LEGACY_OWNER_INSTALLER_REQUIRED';END IF;
END $legacy_install$;`,
  ];
  for (const owner of new Set(specs.map(([, o]) => o))) {
    out.push(`DO $legacy_graph$ BEGIN IF NOT (${roleGuard(owner)})
 THEN RAISE EXCEPTION 'LEGACY_OWNER_GRAPH_REQUIRED'; END IF; END $legacy_graph$;`);
    out.push(`GRANT ${owner} TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO ${owner};
SET LOCAL ROLE ${owner};`);
    for (const [kind, o, signature] of specs.filter(([, s]) => s === owner)) {
      const { body, reviewedOriginalBodySha256 } = inputs[kind];
      const replacement = renderLegacyChunkedAdapter({
        kind,
        body,
        reviewedOriginalBodySha256,
      });
      out.push(`DO $replace_legacy$ DECLARE before_p pg_proc; after_p pg_proc; def text; old_body text; replacement text:=${dollar(replacement)}; BEGIN
 SELECT * INTO STRICT before_p FROM pg_proc WHERE oid=to_regprocedure('world_v2.${signature}');
 IF current_user<>'${o}' OR before_p.proowner<>current_user::regrole OR NOT before_p.prosecdef
 OR before_p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
 OR encode(sha256(convert_to(before_p.prosrc,'UTF8')),'hex')<>'${reviewedOriginalBodySha256}'
 THEN RAISE EXCEPTION 'LEGACY_OWNER_EXACT_BODY_REQUIRED'; END IF;
 old_body:=before_p.prosrc;
 def:=pg_get_functiondef(before_p.oid);
 IF length(def)-length(replace(def,old_body,''))<>length(old_body)
 THEN RAISE EXCEPTION 'LEGACY_OWNER_DEFINITION_ANCHOR_REQUIRED'; END IF;
 EXECUTE replace(def,old_body,replacement);
 SELECT * INTO STRICT after_p FROM pg_proc WHERE oid=before_p.oid;
 IF after_p.prosrc IS DISTINCT FROM replacement OR after_p.proowner<>before_p.proowner
 OR after_p.proacl IS DISTINCT FROM before_p.proacl
 OR after_p.proconfig IS DISTINCT FROM before_p.proconfig OR after_p.prosecdef<>before_p.prosecdef
 OR after_p.provolatile<>before_p.provolatile OR after_p.proparallel<>before_p.proparallel
 OR after_p.prorettype<>before_p.prorettype OR after_p.proargtypes<>before_p.proargtypes
 THEN RAISE EXCEPTION 'LEGACY_OWNER_REPLACEMENT_DRIFT'; END IF;
 END $replace_legacy$;`);
    }
    out.push(`RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM ${owner};
REVOKE ${owner} FROM postgres GRANTED BY postgres;
DO $legacy_restore$ BEGIN IF NOT (${roleGuard(owner)})
 THEN RAISE EXCEPTION 'LEGACY_OWNER_GRAPH_NOT_RESTORED'; END IF; END $legacy_restore$;`);
  }
  return out.join("\n") + "\n";
}
