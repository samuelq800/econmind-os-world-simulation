// Review-only source renderer. Does not connect, install, or issue a grant.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function renderCentralBankOmoChunked(source, helper) {
  const sha = createHash('sha256').update(source).digest('hex');
  if (
    sha !== '2df239e731e3686524dcb60764906b6e4900266bf5d8d5d326fbf2a8c994a764'
  )
    throw Error('CB_OMO_EXACT_REVIEWED_CUSTODY_SOURCE_REQUIRED');
  const opening = 'begin;\nset local search_path=pg_catalog,pg_temp;\n';
  const end = '\ncommit;\n';
  if (helper.split(opening).length !== 2 || !helper.endsWith(end))
    throw Error('CB_OMO_HEADER_SINGLE_TRANSACTION_SPLICE_REQUIRED');
  const body = helper.slice(
    helper.indexOf(opening) + opening.length,
    -end.length,
  );
  const anchor = 'create function world_v2.publish_central_bank_omo_originals(';
  const expression =
    "encode(sha256(convert_to(s.canonical_payload,'UTF8')),'hex')";
  if (
    source.split(anchor).length !== 2 ||
    source.split(expression).length !== 3
  )
    throw Error('CB_OMO_EXACT_TWO_HEADER_CALLS_REQUIRED');
  // Preserve existing INLINE semantics. CHUNKED resolves only the exact
  // protected A manifest. All original admissions, publisher/reader identity,
  // immutable source/quote checks and bounds remain in the original bodies.
  const replacement =
    'case when s.canonical_payload is null then world_v2.cb_omo_exact_chunked_opening_sha(s.world_id,s.seed_fingerprint) else ' +
    expression +
    ' end ';
  return source
    .replaceAll(expression, () => replacement)
    .replace(anchor, () => body + '\n' + anchor);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const source = readFileSync(
    new URL('../central-bank-omo-custody.sql', import.meta.url),
    'utf8',
  );
  const helper = readFileSync(
    new URL('../central-bank-omo-chunked-opening-header.sql', import.meta.url),
    'utf8',
  );
  process.stdout.write(renderCentralBankOmoChunked(source, helper));
}
