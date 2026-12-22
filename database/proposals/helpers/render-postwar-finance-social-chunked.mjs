// Review-only deterministic rendition. No SQL execution, new source or data.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export function renderPostwarFinanceSocialChunked(source, helper) {
  if (
    createHash('sha256').update(source).digest('hex') !==
    '97d4b23bb3c805c080f22b9f676cfc24c24f0f55e18aa9d6ee8a0f2c308b1d55'
  )
    throw Error('FINANCE_SOCIAL_EXACT_REVIEWED_SOURCE_REQUIRED');
  const opening = 'begin;\nset local search_path=pg_catalog,pg_temp;\n',
    end = '\ncommit;\n';
  if (helper.split(opening).length !== 2 || !helper.endsWith(end))
    throw Error('FINANCE_SOCIAL_SINGLE_HEADER_SPLICE_REQUIRED');
  const body = helper.slice(
    helper.indexOf(opening) + opening.length,
    -end.length,
  );
  const anchor =
    'create function world_v2.verify_postwar_finance_social_publication(';
  const expr =
    "encode(sha256(convert_to(canonical_payload,'UTF8')),'hex')as raw_sha";
  const guard = "s.raw_sha<>d->>'canonicalSeedSha256'";
  if (
    source.split(anchor).length !== 2 ||
    source.split(expr).length !== 2 ||
    source.split(guard).length !== 2
  )
    throw Error('FINANCE_SOCIAL_EXACT_OLD_HEADER_REQUIRED');
  const replacement =
    "case when canonical_payload is null then world_v2.finance_social_exact_chunked_opening_sha(world_id,seed_fingerprint) else encode(sha256(convert_to(canonical_payload,'UTF8')),'hex') end as raw_sha";
  return source
    .replace(expr, () => replacement)
    .replace(
      guard,
      () => "s.raw_sha is distinct from d->>'canonicalSeedSha256'",
    )
    .replace(anchor, () => body + '\n' + anchor);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const source = readFileSync(
    new URL(
      '../postwar-finance-social-source-publication.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const helper = readFileSync(
    new URL(
      '../postwar-finance-social-chunked-opening-header.sql',
      import.meta.url,
    ),
    'utf8',
  );
  process.stdout.write(renderPostwarFinanceSocialChunked(source, helper));
}
