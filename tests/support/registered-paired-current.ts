import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  type createRegisteredFinalDriver,
  registeredFinalRecord,
} from './postwar-registered-final-driver.js';

/** Rebuild only derived pages on an owned, registered fixture and read each
 * through its own country's signed HTTP seat. No intake or Clock calls. */
export async function publishAndReadPairedCurrent(
  driver: ReturnType<typeof createRegisteredFinalDriver>,
) {
  const head = await driver.readHead();
  const countryIds = ['COUNTRY_02', 'COUNTRY_10'];
  const publication = registeredFinalRecord(
    await driver.rpc('PUBLISH_CURRENT_COUNTRIES', {
      countryIds,
      expectedHead: head,
    }),
  );
  assert.equal(publication.status, 'PUBLISHED');
  assert.deepEqual(publication.countries, countryIds);
  const pages = [];
  for (const [country, officeId, dataset] of [
    ['COUNTRY_02', 'TRADE', 'inventory-current'],
    ['COUNTRY_10', 'INDUSTRY', 'industry-labour-current'],
  ] as const) {
    const page = await driver.post(
      '/v1/postwar-office-runtime',
      {
        schemaVersion: 'postwar-office-runtime-read-v1',
        requestId: randomUUID(),
        operation: 'READ_CURRENT_OFFICE_OPENING',
        officeId,
        dataset,
        page: { offset: 0, limit: 1 },
      },
      country,
    );
    assert.equal(page.status, 200, country);
    assert.equal(page.body.ok, true, country);
    assert.ok(Array.isArray(page.body.rows), country);
    const source = registeredFinalRecord(page.body.source);
    assert.equal(source.countryId, country);
    assert.equal(source.worldVersion, head.worldVersion);
    assert.equal(source.eventSequence, head.eventSequence);
    pages.push({
      country,
      officeId,
      dataset,
      source,
      rows: page.body.rows.length,
    });
  }
  assert.deepEqual(await driver.readHead(), head);
  return { publication, pages };
}
