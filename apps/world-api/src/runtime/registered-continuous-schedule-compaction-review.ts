/** Source-only review of the current v1 bounded-archive response.
 * No activation, grants, SQL dispatch, or authority conferred. */
import { createHash } from 'node:crypto';
import {
  canonicalSerialize,
  isCanonicalInputProxy,
  orderScheduledWork,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
} from '@econmind/core';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hex = /^[a-f0-9]{64}$/u;
const int = /^(0|[1-9][0-9]{0,18})$/u;
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const max = 9223372036854775807n;
function fail(reason: string): never {
  throw Error('CONTINUOUS_COMPACTION_REVIEW_' + reason);
}
function object(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    isCanonicalInputProxy(value)
  )
    fail('SHAPE');
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) fail('SHAPE');
  const desc = Object.getOwnPropertyDescriptors(value);
  const actual = Reflect.ownKeys(desc);
  if (
    actual.length !== keys.length ||
    keys.some(
      (k) =>
        !Object.hasOwn(desc, k) ||
        !('value' in desc[k]!) ||
        !desc[k]!.enumerable,
    )
  )
    fail('SHAPE');
  return value as Record<string, unknown>;
}
function denseArray(value: unknown, size: number): unknown[] {
  if (
    isCanonicalInputProxy(value) ||
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length !== size
  )
    fail('ARCHIVE');
  const desc = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(desc).length !== size + 1) fail('ARCHIVE');
  const entries: unknown[] = [];
  for (let i = 0; i < size; i++) {
    const key = String(i),
      d = desc[key];
    if (!d || !Object.hasOwn(desc, key) || !('value' in d) || !d.enumerable)
      fail('ARCHIVE');
    entries.push(d.value);
  }
  return entries;
}
function str(value: unknown, pattern?: RegExp): string {
  if (typeof value !== 'string' || (pattern && !pattern.test(value)))
    fail('FIELD');
  return value;
}
function decimal(value: unknown): string {
  const v = str(value, int);
  if (BigInt(v) > max) fail('RANGE');
  return v;
}
function head(value: unknown) {
  const v = object(value, [
    'startReceiptId',
    'revision',
    'observedAt',
    'simTime',
    'schedulerBytes',
    'schedulerSha256',
    'factSha256',
  ]);
  const h = {
    startReceiptId: str(v.startReceiptId, ref),
    revision: decimal(v.revision),
    observedAt: str(v.observedAt),
    simTime: decimal(v.simTime),
    schedulerBytes: str(v.schedulerBytes),
    schedulerSha256: str(v.schedulerSha256, hex),
    factSha256: str(v.factSha256, hex),
  };
  const utc = Date.parse(h.observedAt);
  if (
    !Number.isFinite(utc) ||
    new Date(utc).toISOString() !== h.observedAt ||
    Buffer.byteLength(h.schedulerBytes) > 262144 ||
    sha(h.schedulerBytes) !== h.schedulerSha256
  )
    fail('HEAD');
  const state = restoreSimulationSchedulerState(h.schedulerBytes);
  if (
    state.seasonStatus !== 'RUNNING' ||
    state.clock.simTime.toCanonicalValue() !== h.simTime
  )
    fail('STATE');
  return { h: Object.freeze(h), state };
}
type ArchiveEntry = Readonly<{
  dueKey: string;
  eventId: string;
  receiptSha256: string;
}>;
/** All strings are previously validated ASCII tokens/hash/UTC. PostgreSQL jsonb
 * emits object keys by byte length/order and a single separator space here.
 * This exact v1 fact tag is checked against actual PG output in tests. */
function factText(
  world: string,
  before: ReturnType<typeof head>['h'],
  after: ReturnType<typeof head>['h'],
  entries: readonly ArchiveEntry[],
): string {
  const quote = (v: string) => JSON.stringify(v);
  const packed =
    '[' +
    entries
      .map(
        (e) =>
          '{' +
          quote('dueKey') +
          ': ' +
          quote(e.dueKey) +
          ', ' +
          quote('eventId') +
          ': ' +
          quote(e.eventId) +
          ', ' +
          quote('receiptSha256') +
          ': ' +
          quote(e.receiptSha256) +
          '}',
      )
      .join(', ') +
    ']';
  return (
    '[' +
    [
      'season1-completed-prefix-archive-v1',
      world,
      before.startReceiptId,
      after.revision,
      before.factSha256,
      before.observedAt,
      before.simTime,
    ]
      .map(quote)
      .join(', ') +
    ', ' +
    packed +
    ', ' +
    quote(after.schedulerSha256) +
    ']'
  );
}
export function verifyCurrentV1CompletedArchive(
  worldId: string,
  previous: unknown,
  result: unknown,
) {
  const world = str(worldId, ref);
  const before = head(previous);
  if (
    typeof result === 'object' &&
    result !== null &&
    !Array.isArray(result) &&
    !isCanonicalInputProxy(result) &&
    Object.keys(result).length === 1
  ) {
    const r = object(result, ['state']);
    if (
      r.state !== 'CURRENT' ||
      before.state.scheduledEvents.filter((x) => x.status === 'COMPLETED')
        .length >= 64
    )
      fail('CURRENT');
    return null;
  }
  const r = object(result, ['state', 'archived', 'checkpoint']);
  if (r.state !== 'COMPACTED') fail('ARCHIVE');
  const rawEntries = denseArray(r.archived, 64);
  const after = head(r.checkpoint);
  const prefix = orderScheduledWork(before.state.scheduledEvents).slice(0, 64);
  if (prefix.length !== 64) fail('PREFIX');
  const ids = new Set<string>(),
    dueKeys = new Set<string>();
  const archive: ArchiveEntry[] = [];
  for (let i = 0; i < 64; i++) {
    const e = prefix[i]!,
      a = object(rawEntries[i], ['dueKey', 'eventId', 'receiptSha256']);
    const row = {
      dueKey: str(a.dueKey, hex),
      eventId: str(a.eventId, ref),
      receiptSha256: str(a.receiptSha256, hex),
    };
    if (
      e.status !== 'COMPLETED' ||
      e.dueSimTime.ticks > before.state.clock.simTime.ticks ||
      row.eventId !== e.scheduledEventId ||
      ids.has(row.eventId) ||
      dueKeys.has(row.dueKey)
    )
      fail('PREFIX');
    ids.add(row.eventId);
    dueKeys.add(row.dueKey);
    archive.push(row);
  }
  const original = JSON.parse(before.h.schedulerBytes) as {
    scheduledEvents: Array<{ scheduledEventId: string }>;
  };
  const retained = original.scheduledEvents.filter(
    (e) => !ids.has(e.scheduledEventId),
  );
  if (original.scheduledEvents.length - retained.length !== 64) fail('REMOVAL');
  const expected = serializeSimulationSchedulerState(
    restoreSimulationSchedulerState(
      canonicalSerialize({ ...original, scheduledEvents: retained }),
    ),
  );
  if (
    after.h.schedulerBytes !== expected ||
    after.h.startReceiptId !== before.h.startReceiptId ||
    after.h.observedAt !== before.h.observedAt ||
    after.h.simTime !== before.h.simTime ||
    BigInt(after.h.revision) !== BigInt(before.h.revision) + 1n ||
    after.h.factSha256 === before.h.factSha256 ||
    after.h.factSha256 !== sha(factText(world, before.h, after.h, archive))
  )
    fail('FACT_OR_CORE');
  return after.h;
}
