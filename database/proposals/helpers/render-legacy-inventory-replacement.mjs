/** Review-only invoker replacement. Exact three original body hashes come
 * from independent catalog/checked source comparison; no new execution grant. */
import { createHash } from "node:crypto";
import { renderLegacyChunkedAdapter } from "./render-legacy-chunked-adapters.mjs";
const sha = (x) => createHash("sha256").update(x).digest("hex");
const need = (ok) => {
  if (!ok) throw Error("LEGACY_INVENTORY_EXACT_SOURCE_REQUIRED");
};
export function renderLegacyInventoryReplacement({
  body,
  reviewedOriginalBodySha256,
  postingBodySha256,
  triggerBodySha256,
}) {
  need(
    [reviewedOriginalBodySha256, postingBodySha256, triggerBodySha256].every(
      (v) => typeof v === "string" && /^[a-f0-9]{64}$/u.test(v),
    ),
  );
  const replacement = renderLegacyChunkedAdapter({
    kind: "inventory",
    body,
    reviewedOriginalBodySha256,
  });
  const tag = "$source_" + sha(replacement).slice(0, 16) + "$";
  need(!replacement.includes(tag));
  return `DO $inventory_legacy$ DECLARE p pg_proc; old_p pg_proc; new_p pg_proc; definition text;
 replacement text:=${tag}${replacement}${tag}; BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('role')<>'none'
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND rolbypassrls AND NOT rolsuper)
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_INSTALLER_REQUIRED'; END IF;
 -- A privileged reader is never created or granted to a runtime user.
 IF EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname NOT LIKE 'pg_%' AND NOT r.rolsuper AND r.rolname<>'postgres'
 AND has_table_privilege(r.oid,'world_v2.inventory_posting','INSERT'))
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_UNREVIEWED_WRITER'; END IF;
 SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure('world_v2.validate_authoritative_posting_payload()');
 IF p.proowner<>'postgres'::regrole OR p.prosecdef OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'${triggerBodySha256}'
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_TRIGGER_DRIFT'; END IF;
 SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure('world_v2.validate_inventory_posting_payload(jsonb,world_v2.inventory_posting)');
 IF p.proowner<>'postgres'::regrole OR p.prosecdef OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'${postingBodySha256}'
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_POSTING_DRIFT'; END IF;
 SELECT * INTO STRICT old_p FROM pg_proc WHERE oid=to_regprocedure('world_v2.validate_inventory_production_payload(jsonb,world_v2.inventory_posting)');
 IF old_p.proowner<>'postgres'::regrole OR old_p.prosecdef OR old_p.proconfig IS NOT NULL
 OR encode(sha256(convert_to(old_p.prosrc,'UTF8')),'hex')<>'${reviewedOriginalBodySha256}'
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_VALIDATOR_DRIFT'; END IF;
 definition:=pg_get_functiondef(old_p.oid);
 IF length(definition)-length(replace(definition,old_p.prosrc,''))<>length(old_p.prosrc)
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_BODY_ANCHOR_REQUIRED'; END IF;
 EXECUTE replace(definition,old_p.prosrc,replacement);
 SELECT * INTO STRICT new_p FROM pg_proc WHERE oid=old_p.oid;
 IF new_p.prosrc IS DISTINCT FROM replacement OR new_p.proowner<>old_p.proowner OR new_p.prosecdef
 OR new_p.proacl IS DISTINCT FROM old_p.proacl OR new_p.proconfig IS DISTINCT FROM old_p.proconfig
 OR new_p.proargtypes<>old_p.proargtypes OR new_p.prorettype<>old_p.prorettype
 OR new_p.provolatile<>old_p.provolatile OR new_p.proparallel<>old_p.proparallel
 THEN RAISE EXCEPTION 'LEGACY_INVENTORY_VALIDATOR_METADATA_DRIFT'; END IF;
 END $inventory_legacy$;
`;
}
