/** Local readiness uses the same monotonic start as the resident observation.
 * A slow response cannot add its transport time to either freshness bound. */
export function preopenObservationDeadline(
  startedAt: number,
  checkInMs: number,
  remainingMs: number,
): number {
  return startedAt + Math.min(checkInMs, remainingMs);
}
