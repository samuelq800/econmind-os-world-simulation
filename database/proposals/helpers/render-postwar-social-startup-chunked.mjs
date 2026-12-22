// Review-only renderer for the exact existing Social cold-start header.
// Requires the Finance/Social protected header helper to be installed first.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export function renderPostwarSocialStartupChunked(source) {
  if (
    createHash('sha256').update(source).digest('hex') !==
    '70104dade083ea835f8b65aa62c8da3906f3edd7790aeb742b8c59d739b80f1e'
  )
    throw Error('SOCIAL_EXACT_REVIEWED_STARTUP_HEADER_REQUIRED');
  const old = "encode(sha256(convert_to(s.canonical_payload,'UTF8')),'hex')";
  if (source.split(old).length !== 2)
    throw Error('SOCIAL_EXACT_OLD_STARTUP_DIGEST_REQUIRED');
  return source.replace(
    old,
    () =>
      'case when s.canonical_payload is null then world_v2.finance_social_exact_chunked_opening_sha(s.world_id,s.seed_fingerprint) else ' +
      old +
      ' end',
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(
    renderPostwarSocialStartupChunked(
      readFileSync(
        new URL('../postwar-social-startup-seed-header.sql', import.meta.url),
        'utf8',
      ),
    ),
  );
