import assert from 'node:assert/strict';
import path from 'node:path';
import { createRegisteredOfficeBrowserStages } from '../../tools/office-connection/registered-office-browser-stages.mjs';
import type { RegisteredOfficeBrowserStageInput } from '../../tools/office-connection/registered-office-browser-stages.mjs';
import {
  registeredFinalRecord as row,
  type createRegisteredFinalDriver,
} from './postwar-registered-final-driver.js';

export const ledgerSql = `select jsonb_build_object('head',(select jsonb_build_object('worldVersion',world_version::text,'eventSequence',event_sequence::text)from world_v2.world_head where world_id=$1),'commands',(select jsonb_agg(jsonb_build_array(command_id,command_fingerprint)order by command_id)from world_v2.command_submission where world_id=$1),'receipts',(select jsonb_agg(jsonb_build_array(command_id,world_version_after::text,outcome)order by command_id)from world_v2.command_receipt where world_id=$1),'events',(select jsonb_agg(jsonb_build_object('id',event_id,'fingerprint',event_fingerprint,'raw',canonical_payload)order by event_sequence)from world_v2.authoritative_event where world_id=$1),'financial',(select coalesce(jsonb_agg(jsonb_build_object('id',batch_id,'fingerprint',batch_fingerprint,'raw',canonical_payload)order by batch_id),'[]'::jsonb)from world_v2.financial_posting_batch where world_id=$1),'inventory',(select jsonb_agg(jsonb_build_object('id',posting_id,'fingerprint',posting_fingerprint,'raw',canonical_payload)order by posting_id)from world_v2.inventory_posting where world_id=$1))facts`;

export async function verifyDeliveredC10InBrowser({
  d,
  out,
  head,
  subjects,
  configuration,
  signToken,
}: {
  d: ReturnType<typeof createRegisteredFinalDriver>;
  out: string;
  head: { worldVersion: string; eventSequence: string };
  subjects: Record<string, string>;
  configuration: RegisteredOfficeBrowserStageInput['readConfiguration'];
  signToken: (country: string) => string;
}) {
  const deliver = d.originals.find(
    (o) =>
      o.request.commandType === 'INDUSTRY_FIRST_DAY_LOGISTICS_EXECUTE_V1' &&
      row(row(o.request.payload).operation).action === 'DELIVER',
  );
  assert(deliver);
  const authSubject = subjects.COUNTRY_10;
  assert(authSubject, 'C10_REGISTERED_BROWSER_SUBJECT_REQUIRED');
  const stages = await createRegisteredOfficeBrowserStages({
    applicationOrigin: 'https://pages-test.example',
    actualOrigin: d.origin(),
    evidenceDir: path.join(out, 'c10-browser'),
    readConfiguration: configuration,
    countryId: 'COUNTRY_10',
    countryDisplayId: '10',
    expectedRoles: ['industry'],
    authSubject,
    getAccessToken: () => 'Bearer ' + signToken('COUNTRY_10'),
  });
  try {
    const page = await stages.open('industry');
    await page.reloadRestore(deliver, { recover: false });
    return await page.recoverFinal({
      expectedHead: head,
      requireCurrent: true,
    });
  } finally {
    await stages.close();
  }
}
