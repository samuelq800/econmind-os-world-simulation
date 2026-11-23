import { expect, it } from 'vitest';
import { registeredFinalNativePoolMax } from '../../tools/office-connection/registered-final-native-pool.mjs';
const schemaVersion = 'test-only-registered-final-child-host-v1';
it('preserves the historical test pool default and allows explicit bounded parity', () => {
  expect(registeredFinalNativePoolMax({ schemaVersion })).toBe(1);
  expect(registeredFinalNativePoolMax({ schemaVersion, poolMax: 1 })).toBe(1);
  expect(registeredFinalNativePoolMax({ schemaVersion, poolMax: 2 })).toBe(2);
});
it('rejects unbounded, coerced and non-test configuration before opening pools', () => {
  for (const poolMax of [null, 0, -1, 3, 1.5, '2', NaN, Infinity])
    expect(() =>
      registeredFinalNativePoolMax({ schemaVersion, poolMax }),
    ).toThrow('EXPLICIT_REGISTERED_TEST_POOL_BOUND_REQUIRED');
  for (const descriptor of [
    null,
    {},
    { schemaVersion: 'production', poolMax: 2 },
  ])
    expect(() => registeredFinalNativePoolMax(descriptor)).toThrow(
      'EXPLICIT_REGISTERED_TEST_POOL_BOUND_REQUIRED',
    );
});
