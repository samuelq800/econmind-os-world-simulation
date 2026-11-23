import assert from 'node:assert/strict';

/** Original receipt lookup only: unrelated command families need not contain
 * an operation. A malformed logistics request or ambiguous BOOK stays fatal. */
export function findRetainedLogisticsBook<
  T extends { request: { commandType: string; payload: unknown } },
>(originals: readonly T[]): T {
  const books = originals.filter((original) => {
    if (
      original.request.commandType !== 'INDUSTRY_FIRST_DAY_LOGISTICS_EXECUTE_V1'
    )
      return false;
    const payload = original.request.payload;
    assert(
      payload !== null &&
        typeof payload === 'object' &&
        !Array.isArray(payload),
    );
    const operation = (payload as Record<string, unknown>).operation;
    assert(
      operation !== null &&
        typeof operation === 'object' &&
        !Array.isArray(operation),
    );
    return (operation as Record<string, unknown>).action === 'BOOK';
  });
  assert.equal(books.length, 1, 'EXACTLY_ONE_RETAINED_BOOK_REQUIRED');
  return books[0]!;
}
