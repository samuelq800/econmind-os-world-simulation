/** Explicit isolated descriptor option only. The historical default remains 1;
 * production pool configuration is not read or changed by this helper. */
export function registeredFinalNativePoolMax(descriptor) {
  if (
    descriptor?.schemaVersion !== 'test-only-registered-final-child-host-v1' ||
    (descriptor.poolMax !== undefined &&
      descriptor.poolMax !== 1 &&
      descriptor.poolMax !== 2)
  )
    throw Error('EXPLICIT_REGISTERED_TEST_POOL_BOUND_REQUIRED');
  return descriptor.poolMax ?? 1;
}
