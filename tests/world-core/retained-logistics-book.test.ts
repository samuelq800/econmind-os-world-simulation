import { describe, expect, it } from 'vitest';
import { findRetainedLogisticsBook } from '../support/retained-logistics-book.js';

const original = (commandType: string, payload: unknown) => ({
  request: { commandType, payload },
});
const logistics = (action: string) =>
  original('INDUSTRY_FIRST_DAY_LOGISTICS_EXECUTE_V1', {
    operation: { action },
  });

describe('retained BOOK recovery lookup', () => {
  it('finds the exact original after Social and run requests without operations', () => {
    const book = logistics('BOOK');
    const originals = [
      original('CORE_SOCIAL_LABOUR_PROGRAMME_CREATE_V1', {}),
      original('CORE_INDUSTRY_RUN_SCHEDULE_V1', { runId: 'RUN' }),
      book,
      logistics('SHIP'),
      logistics('SERVICE_WORK'),
      logistics('PAY'),
      logistics('DELIVER'),
    ];
    const before = JSON.stringify(originals);
    expect(findRetainedLogisticsBook(originals)).toBe(book);
    expect(JSON.stringify(originals)).toBe(before);
  });
  it('does not mistake a different family BOOK-like payload for logistics', () => {
    const book = logistics('BOOK');
    expect(
      findRetainedLogisticsBook([
        original('OTHER_FAMILY', { operation: { action: 'BOOK' } }),
        book,
      ]),
    ).toBe(book);
  });
  it('rejects a missing original instead of manufacturing a new request', () => {
    expect(() => findRetainedLogisticsBook([logistics('SHIP')])).toThrow(
      'EXACTLY_ONE_RETAINED_BOOK_REQUIRED',
    );
  });
  it('rejects ambiguous originals', () => {
    expect(() =>
      findRetainedLogisticsBook([logistics('BOOK'), logistics('BOOK')]),
    ).toThrow('EXACTLY_ONE_RETAINED_BOOK_REQUIRED');
  });
  it('keeps malformed logistics evidence fatal', () => {
    expect(() =>
      findRetainedLogisticsBook([
        original('INDUSTRY_FIRST_DAY_LOGISTICS_EXECUTE_V1', {}),
        logistics('BOOK'),
      ]),
    ).toThrow();
  });
});
