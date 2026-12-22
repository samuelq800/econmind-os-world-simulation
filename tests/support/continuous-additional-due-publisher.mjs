import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseCanonicalCommand } from '@econmind/core';
import { createRegisteredAdditionalDuePublisher } from '../../apps/world-api/src/runtime/registered-continuous-additional-due-publisher.ts';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const sourceFp = 'sha256:' + 'a'.repeat(64);
const common = {
  schemaVersion: 'command-v1',
  worldId: 'WORLD_FIXTURE',
  countryId: 'COUNTRY_01',
  officeId: null,
  actorId: 'ACTOR_FIXTURE',
  authSubject: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  expectedWorldVersion: '1',
  correlationId: 'CORRELATION_1',
  simTime: '1000',
  submittedAtReal: '2026-12-22T00:00:00.000Z',
};
const social = parseCanonicalCommand(
  {
    ...common,
    commandId: 'COMMAND_SOCIAL_MATCH_A',
    idempotencyKey: 'COMMAND_SOCIAL_MATCH_A',
    commandType: 'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1',
    payload: {
      planCommandId: 'PLAN_1',
      planFingerprint: sourceFp,
      ruleVersion: 'SOCIAL_JOB_MATCH_RULE_V1',
      dueDayIndex: '0',
    },
  },
  sha,
);
const wage = parseCanonicalCommand(
  {
    ...common,
    commandId: 'COMMAND_INDUSTRY_WAGE_A',
    idempotencyKey: 'INDUSTRY_WAGE_A',
    commandType: 'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1',
    payload: {
      workEventId: 'EVENT_WORK_1',
      workEventFingerprint: sourceFp,
      policyVersion: 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',
    },
  },
  sha,
);
let scope = '';
let v = null;
let calls = 0;
const mk = () =>
  createRegisteredAdditionalDuePublisher({
    worldId: 'WORLD_FIXTURE',
    registrationRef: 'REG_FIXTURE',
    database: {
      query: async (sql, args) => {
        assert.match(sql, /read_continuous_additional_due_source/);
        assert.deepEqual(args, [
          'WORLD_FIXTURE',
          'REG_FIXTURE',
          '1',
          'f'.repeat(64),
        ]);
        return { rows: [{ s: v }] };
      },
    },
    publishSocialMatch: async (s) => {
      calls++;
      scope = s.planCommandId;
      return social;
    },
    publishIndustryWage: async (s) => {
      calls++;
      scope = s.runId;
      return { command: wage };
    },
  });
const head = { revision: '1', factSha256: 'f'.repeat(64), simTime: '1000' };
const port = mk();
await port(head);
assert.equal(calls, 0);
v = {
  kind: 'SOCIAL_MATCH',
  dueSimTime: '1000',
  source: {
    countryId: 'COUNTRY_01',
    planCommandId: 'PLAN_1',
    planFingerprint: sourceFp,
    expectedCommandId: social.commandId,
  },
};
await port(head);
assert.equal(scope, 'PLAN_1');
v = {
  kind: 'INDUSTRY_WAGE',
  dueSimTime: '1000',
  source: {
    countryId: 'COUNTRY_01',
    facilityId: 'FACILITY_1',
    runId: 'RUN_1',
    workEventId: 'EVENT_WORK_1',
    workEventFingerprint: sourceFp,
    expectedCommandId: wage.commandId,
  },
};
await port(head);
assert.equal(scope, 'RUN_1');
assert.equal(calls, 2);
v = { ...v, source: { ...v.source, expectedCommandId: 'COMMAND_WRONG' } };
await assert.rejects(port(head), /PUBLICATION_SCOPE/);
v = null;
await assert.rejects(port(head), /RECOVERY_REQUIRED/);
console.log('TEST_ONLY_REAL_CORE_ADDITIONAL_DOMAIN_PUBLISHER_CONTRACT_PASS');
