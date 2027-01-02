/** TEST_ONLY. Real Core PLAN and MATCH reducers and issued mixed continuations. */
import { describe, expect, it } from 'vitest';
import {
  readFinanceSocialReplayContinuation as view,
  retireFinanceSocialReplayContinuation as retire,
} from '../../packages/core/src/commands/finance-social-replay-continuation.js';
import { readDailyLabourMatches as read } from '../../packages/core/src/time/daily-labour-match-evidence.js';
import { createFinanceSocialContinuationFixture } from './finance-social-continuation-fixture.js';
import {
  mixedSha as sha,
  mixedSocialFrame,
} from './finance-social-fx-replay-fixture.js';

function fixture(split = true, revoked = false) {
  const f = createFinanceSocialContinuationFixture();
  const plan = mixedSocialFrame(f.social, '0', '1');
  const source = revoked
    ? {
        ...f.social,
        facts: {
          ...f.social.facts,
          offer: { ...f.social.facts.offer, state: 'REVOKED' as const },
        },
      }
    : f.social;
  const match = mixedSocialFrame(source, '1', '2', plan);
  const start = f.start({ worldVersion: '2', eventSequence: '2' });
  const cursor = split
    ? f.append(f.append(start, [plan]), [match])
    : f.append(start, [plan, match]);
  const last = view(cursor);
  const [planned, actual] = [plan, match].map((frame) => ({
    commandType: frame.command.commandType,
    commandId: frame.command.commandId,
    countryId: frame.command.countryId,
    simTime: frame.command.simTime.toCanonicalValue(),
    eventIds: frame.transition.eventIds,
    financialBatchIds: [] as string[],
    inventoryPostingIds: [] as string[],
  }));
  const stage = { stageId: 'LABOUR_MARKET', commands: [planned!, actual!] };
  retire(cursor);
  return { f, last, stage, plan, match, planned: planned!, actual: actual! };
}
describe('daily labour observations from complete issued mixed replay', () => {
  it('retains only actual day-zero E03 matches across pages, without producing payroll or service receipts', () => {
    const { last, stage, plan, match } = fixture();
    const one = fixture(false);
    const rows = read(last, '1', [stage], sha);
    expect(rows).toEqual(read(one.last, '1', [one.stage], sha));
    expect(rows).toEqual([
      {
        countryId: plan.command.countryId,
        planCommandId: plan.command.commandId,
        planFingerprint: plan.command.fingerprint,
        commandId: match.command.commandId,
        commandFingerprint: match.command.fingerprint,
        positionId: 'POSITION_COUNTRY_01',
        servicePoolId: 'POOL_COUNTRY_01',
        matched: '1',
        reason: null,
        labourFactId: 'SOCIAL_MATCH_' + plan.command.commandId,
      },
    ]);
    expect(Object.isFrozen(rows[0])).toBe(true);
    expect(read(last, '2', [], sha)).toEqual([]);
    expect(() => read(last, '2', [stage], sha)).toThrow(
      'DAY_ZERO_LABOUR_STAGE',
    );
  });
  it('keeps an actual zero match distinct from a reservation or invented employment', () => {
    const { f, last, stage, plan, planned } = fixture(true, true);
    const rows = read(last, '1', [stage], sha);
    expect(rows).toMatchObject([{ matched: '0', labourFactId: null }]);
    expect(rows[0]!.reason).toBeTruthy();
    const pending = f.append(
      f.start({ worldVersion: '1', eventSequence: '1' }),
      [plan],
    );
    expect(
      read(view(pending), '1', [{ ...stage, commands: [planned] }], sha),
    ).toEqual([]);
    expect(() => read(view(pending), '1', [stage], sha)).toThrow(
      'UNKNOWN_SETTLEMENT',
    );
    retire(pending);
  });
  it('rejects missing, misattributed, repeated and fictitious command evidence', () => {
    const { last, stage, planned, actual } = fixture();
    for (const stageId of ['PUBLIC_SERVICES', 'EXECUTE_SCHEDULED_EVENTS'])
      expect(() => read(last, '1', [{ ...stage, stageId }], sha)).toThrow(
        'DAY_ZERO_LABOUR_STAGE',
      );
    for (const commands of [
      [planned],
      [actual],
      [planned, actual, actual],
      [planned, { ...actual, countryId: 'COUNTRY_02' }],
      [planned, { ...actual, simTime: '1' }],
      [planned, { ...actual, eventIds: [] }],
      [planned, { ...actual, financialBatchIds: ['NO_WAGE'] }],
      [planned, { ...actual, inventoryPostingIds: ['NO_SERVICE'] }],
      [planned, actual, { ...actual, commandId: 'NONEXISTENT' }],
    ])
      expect(() => read(last, '1', [{ ...stage, commands }], sha)).toThrow(
        'DAILY_LABOUR_MATCH_',
      );
  });
  it('requires the actual issued, complete replay instead of a copied or truncated summary', () => {
    const { f, last, stage, plan } = fixture();
    expect(() => read({ ...last }, '1', [stage], sha)).toThrow(
      'genuine issued',
    );
    const partial = f.append(
      f.start({ worldVersion: '2', eventSequence: '2' }),
      [plan],
    );
    expect(() => read(view(partial), '1', [stage], sha)).toThrow(
      'COMPLETE_DAY_REPLAY',
    );
    retire(partial);
  });
});
