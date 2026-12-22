import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function prepareRegistrationBatch(source, approvedDigest, positions) {
  const digest = createHash('sha256').update(source).digest('hex');
  if (digest !== approvedDigest)
    throw new Error('APPROVED_PLAN_DIGEST_MISMATCH');

  const plan = JSON.parse(source);
  if (
    plan.schema !== 'SEASON1_COUNTRY_ALLOCATION_PLAN_V1' ||
    !Array.isArray(plan.first) ||
    !Array.isArray(plan.second)
  ) {
    throw new Error('INVALID_ALLOCATION_PLAN');
  }
  if (positions.length === 0) return source;
  const count = plan.first.length + plan.second.length;
  const selected = new Set(positions);
  if (
    selected.size !== positions.length ||
    positions.some((i) => !Number.isSafeInteger(i) || i < 1 || i > count)
  ) {
    throw new Error('INVALID_CANARY_ROW_POSITION');
  }

  const first = plan.first.filter((_, i) => selected.has(i + 1));
  const second = plan.second.filter((_, i) =>
    selected.has(plan.first.length + i + 1),
  );
  return Buffer.from(JSON.stringify({ ...plan, first, second }) + '\n');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [input, digest, output, ...rows] = process.argv.slice(2);
  if (
    !input ||
    !digest ||
    !output ||
    rows.some((v) => !/^[1-9][0-9]*$/.test(v))
  ) {
    throw new Error(
      'Usage: prepare-season1-registration-batch.mjs APPROVED_FILE APPROVED_SHA256 NEW_FILE [ROW_NUMBER ...]',
    );
  }
  const data = prepareRegistrationBatch(
    await readFile(input),
    digest,
    rows.map(Number),
  );
  await writeFile(output, data, { flag: 'wx', mode: 0o600 });
  console.log(
    'Prepared private registration input sha256=' +
      createHash('sha256').update(data).digest('hex'),
  );
}
