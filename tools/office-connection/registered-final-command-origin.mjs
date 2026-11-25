// Command writes in this isolated fixture have one separately pinned player origin.
export function registeredFinalCommandOrigin(configuration, pinnedOrigin) {
  const origin = pinnedOrigin ?? 'https://pages-test.example';
  const parsed = new URL(origin);
  if (
    parsed.protocol !== 'https:' ||
    parsed.origin !== origin ||
    !configuration.routeOptions.allowedOrigins.includes(origin)
  ) {
    throw Error('EXACT_REGISTERED_PLAYER_COMMAND_ORIGIN_REQUIRED');
  }
  return origin;
}
