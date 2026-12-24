/** Source-only SQL template materializer. Inputs must come from the
 * independently reviewed exact repository/protected release evidence.
 * This function does not authorize, dispatch, connect to, or modify a database.
 */
export function renderOfficeProjectionAdapter(template, pins) {
  if (typeof template !== 'string' || !pins || typeof pins !== 'object')
    throw Error('OFFICE_PROJECTION_RENDER_INPUT_REQUIRED');
  const expected = {
    publisherBodySha256: ['__REVIEWED_PROJECTION_PUBLISHER_BODY_SHA256__', 3],
    derivativeGuardBodySha256: ['__REVIEWED_DERIVATIVE_GUARD_BODY_SHA256__', 1],
    legacyGuardBodySha256: ['__REVIEWED_LEGACY_GUARD_BODY_SHA256__', 1],
  };
  if (
    Object.keys(pins).sort().join('|') !==
    Object.keys(expected).sort().join('|')
  )
    throw Error('OFFICE_PROJECTION_EXACT_BODY_PINS_REQUIRED');
  let result = template;
  for (const [key, [token, count]] of Object.entries(expected)) {
    const pin = pins[key];
    if (
      typeof pin !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(pin) ||
      result.split(token).length !== count + 1
    )
      throw Error('OFFICE_PROJECTION_EXACT_BODY_PIN_OR_TEMPLATE_INVALID');
    result = result.split(token).join(pin);
  }
  if (/__REVIEWED_[A-Z0-9_]+__/u.test(result))
    throw Error('OFFICE_PROJECTION_UNMATERIALIZED_PIN');
  return result;
}
