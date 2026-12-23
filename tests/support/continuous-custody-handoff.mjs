// Isolated adapter/loop contract. Actual native SQL/PID is independently
// verified by continuous-lease-control-pg17; these ports simulate the exact
// order of a START racing a PREOPEN renewal acknowledgement.
import assert from 'node:assert/strict';
import { bindRegisteredContinuousCustodyControl } from '../../apps/world-api/dist/runtime/registered-continuous-custody-control.js';
import { createRegisteredResident } from '../../apps/world-api/dist/runtime/registered-resident-consumer.js';
const worldId = 'WORLD_FIXTURE',
  workerId = 'WORKER_FIXTURE',
  preRef = 'PREOPEN_REF',
  registrationRef = 'CONTINUOUS_REF';
const start = 'START_' + 'A'.repeat(64);
const base = '2026-12-22T00:00:00.000Z',
  now = '2026-12-22T00:00:00.100Z',
  later = '2026-12-22T00:00:00.200Z';
const original = Object.freeze({
  schemaVersion: 'world-writer-lease-v1',
  worldId,
  holderId: workerId,
  fencingToken: '1',
  acquiredAtReal: base,
  renewedAtReal: base,
  expiresAtReal: '2026-12-22T00:00:00.600Z',
});
const renewed = Object.freeze({
  ...original,
  renewedAtReal: later,
  expiresAtReal: '2026-12-22T00:00:01.200Z',
});
async function composite(known, wrong = false) {
  let running = false,
    raw = original,
    ordinal = '1',
    renewCalls = 0,
    drains = 0;
  const observed = (old = false) => ({
    worldId,
    workerId,
    registrationRef: old ? preRef : registrationRef,
    revision: old ? '7' : running ? '1' : '0',
    executionMode: 'CONTINUOUS',
    mode: old ? 'PREOPEN' : running ? 'RUNNING' : 'PREOPEN',
    intake: 'CLOSED',
    recovery: 'CLEAR',
    observedAtReal: running ? '2026-12-22T00:00:00.300Z' : now,
    checkInMs: 100,
    preopenRef: preRef,
    startReceiptId: running ? start : null,
    fencingToken: '1',
  });
  const fake = {
    writerSession: {
      session_pid: 10,
      login_oid: '10',
      backend_start: base,
      server_start: base,
    },
    isReady: () => true,
    control: {
      worldId,
      workerId,
      registrationRef: preRef,
      fencingToken: '1',
      idleMinMs: 1,
      idleMaxMs: 5,
      renewBeforeMs: 1000,
      lease: {
        status: () => ({ ready: true, lastConfirmedLease: original }),
        async renew() {
          throw Error('wrong port');
        },
        async drain() {
          drains++;
        },
      },
      async observe() {
        return observed(true);
      },
    },
    preopenLease: {
      async readLatestFact() {
        return { registrationRef: preRef, revision: '7', ordinal, lease: raw };
      },
      async readCurrent() {
        return {
          registrationRef: preRef,
          revision: '7',
          lease: raw,
          revoked: running,
          observedAtReal: running ? later : now,
        };
      },
      async extendHeld(o, p, n) {
        renewCalls++;
        assert.equal(o.registrationRef, preRef);
        assert.equal(o.revision, '7');
        assert.equal(p.registrationRef, preRef);
        assert.equal(p.revision, '7');
        assert.equal(n, '2');
        if (known === 'COMMITTED') {
          raw = renewed;
          ordinal = '2';
        }
        running = true;
        return known;
      },
    },
    async bindRunningLease(ref) {
      assert.equal(ref, registrationRef);
      return {
        async refresh() {
          return {
            ordinal: wrong ? '2' : '1',
            startReceiptId: start,
            lease: raw,
            observedAtReal: '2026-12-22T00:00:00.300Z',
          };
        },
        lease: {
          status: () => ({ ready: true, lastConfirmedLease: raw }),
          async renew() {
            throw Error('wrong port');
          },
          async renewCommitted() {
            throw Error('not needed');
          },
          async drain() {
            drains++;
          },
        },
      };
    },
  };
  const b = await bindRegisteredContinuousCustodyControl({
    preopen: fake,
    registrationRef,
    database: {
      async query() {
        return { rows: [{ s: observed() }] };
      },
    },
  });
  const o = await b.control.observe();
  assert.equal(o.mode, 'PREOPEN');
  assert.equal(o.registrationRef, registrationRef);
  assert.equal(o.revision, '0');
  const signal = new AbortController().signal,
    p = await b.preopenLease.readLatestFact(signal);
  assert.equal(p.registrationRef, registrationRef);
  assert.equal(p.revision, '0');
  assert.equal(await b.preopenLease.extendHeld(o, p, '2', signal), known);
  // The post-write reader may already have seen the successor before it sees
  // the revoked state. The original predecessor must remain independently pinned.
  await b.preopenLease.readLatestFact(signal);
  assert.equal((await b.preopenLease.readCurrent(signal)).revoked, true);
  assert.equal(
    await b.preopenLease.confirmHandoff(p, '2', known, signal),
    !wrong,
  );
  if (!wrong) {
    const after = await b.control.observe();
    assert.equal(after.mode, 'RUNNING');
    assert.equal(
      b.control.lease.status(after.observedAtReal).lastConfirmedLease,
      raw,
    );
  }
  await b.control.lease.drain();
  assert.equal(renewCalls, 1);
  assert.equal(drains, 1);
}
await composite('REJECTED');
await composite('COMMITTED');
await composite('COMMITTED', true);
async function loop(outcome) {
  let observes = 0,
    confirms = 0,
    writes = 0,
    drains = 0;
  const resident = createRegisteredResident(
    {
      worldId,
      workerId,
      registrationRef,
      fencingToken: '1',
      idleMinMs: 1,
      idleMaxMs: 5,
      renewBeforeMs: 1000,
      lease: {
        status: () => ({ ready: true, lastConfirmedLease: original }),
        async renew() {
          throw Error('unexpected');
        },
        async drain() {
          drains++;
        },
      },
      async observe() {
        observes++;
        return {
          worldId,
          workerId,
          registrationRef,
          revision: observes === 1 ? '0' : '1',
          mode: observes === 1 ? 'PREOPEN' : 'ENDED',
          executionMode: 'CONTINUOUS',
          intake: 'CLOSED',
          recovery: 'CLEAR',
          observedAtReal: now,
          checkInMs: 300,
        };
      },
      async advanceAndStage() {
        throw Error('unexpected stage');
      },
    },
    {
      async readLatestFact() {
        return {
          registrationRef,
          revision: '0',
          ordinal: '1',
          lease: original,
        };
      },
      async readCurrent() {
        return {
          registrationRef,
          revision: '0',
          lease: original,
          revoked: writes > 0,
          observedAtReal: now,
        };
      },
      async extendHeld() {
        writes++;
        return outcome;
      },
      async confirmHandoff(_p, _n, known) {
        confirms++;
        assert.equal(known, outcome);
        return true;
      },
    },
  );
  const task = resident.run({
    worldId,
    ready: () => true,
    consumer: {
      async consumeOnce() {
        throw Error('unexpected consume');
      },
    },
    report() {},
    signal: new AbortController().signal,
  });
  if (outcome === 'UNKNOWN') {
    await assert.rejects(task);
    assert.equal(confirms, 0);
    assert.equal(observes, 1);
  } else {
    await task;
    assert.equal(confirms, 1);
    assert.equal(observes, 2);
  }
  assert.equal(writes, 1);
  assert.equal(drains, 1);
}
await loop('REJECTED');
await loop('COMMITTED');
await loop('UNKNOWN');
console.log(
  'TEST_ONLY_CONTINUOUS_ATOMIC_HANDOFF_MAPPING_AND_UNKNOWN_HALT_PASS',
);
