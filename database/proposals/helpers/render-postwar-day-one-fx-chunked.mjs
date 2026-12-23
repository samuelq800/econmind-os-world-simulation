// Review-only source renderer. No database access or publication.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function renderPostwarDayOneFxChunked(source, helper) {
  if (
    createHash('sha256').update(source).digest('hex') !==
    '5c68ef0bfe2992529a46d83fb0bed2fdbc5d708af339fdb711cee5d3699f83ff'
  )
    throw Error('FX_EXACT_REVIEWED_CUSTODY_SOURCE_REQUIRED');
  const opening = 'begin;\nset local search_path=pg_catalog,pg_temp;\n',
    end = '\ncommit;\n';
  if (helper.split(opening).length !== 2 || !helper.endsWith(end))
    throw Error('FX_HEADER_SINGLE_TRANSACTION_SPLICE_REQUIRED');
  const body = helper.slice(
    helper.indexOf(opening) + opening.length,
    -end.length,
  );
  const anchor =
    'create function world_v2.publish_postwar_day_one_fx_originals(';
  const original =
    " if d->'retainedSources' is distinct from (select jsonb_object_agg(x->>'sourceId',x->>'payloadHash')from jsonb_array_elements(s.canonical_payload::jsonb->'sources')x)then raise exception 'FX_ACTUAL_COMPLETE_RETAINED_SOURCES_REQUIRED'using errcode='23514';end if;\n" +
    " if encode(sha256(convert_to(s.canonical_payload,'UTF8')),'hex')is distinct from d->>'canonicalSeedSha256'then raise exception 'FX_ACTUAL_CANONICAL_SEED_SHA_REQUIRED'using errcode='23514';end if;";
  if (source.split(anchor).length !== 2 || source.split(original).length !== 2)
    throw Error('FX_EXACT_TWO_SOURCE_CHECKS_REQUIRED');
  const replacement =
    " if s.canonical_payload is null then\n  perform world_v2.assert_postwar_day_one_fx_chunked_opening(a.world_id,a.seed_fingerprint,d->>'canonicalSeedSha256',d->'retainedSources');\n else\n" +
    original +
    '\n end if;';
  return source
    .replace(original, () => replacement)
    .replace(anchor, () => body + '\n' + anchor);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const source = readFileSync(
    new URL('../postwar-day-one-fx-custody.sql', import.meta.url),
    'utf8',
  );
  const helper = readFileSync(
    new URL('../postwar-day-one-fx-chunked-source-proof.sql', import.meta.url),
    'utf8',
  );
  process.stdout.write(renderPostwarDayOneFxChunked(source, helper));
}
