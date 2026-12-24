import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const pins = Object.freeze({
  owner: '2acd0ac53399e3cf5eb274bad70e925e8461db0586d88e32316af1f76fa5d19d',
  clock: '1805249e6a3abe0aa06849d2a5e02e3d121b890c4eeb3fc6d74eeac1003ac477',
  callback: '3a11dba2a903a47db80e575514c58aa4941f663dac2f60a40af11d12643b2155',
});
function once(src, from, to) {
  if (src.split(from).length !== 2)
    throw new Error('EXACT_SOURCE_REPLACEMENT_REQUIRED: ' + from);
  return src.replace(from, () => to);
}
function unwrap(s) {
  return once(once(s, 'begin;\n', ''), 'commit;\n', '');
}
export function renderContinuousEpochReview({ owner, clock, callback }) {
  for (const [key, data] of Object.entries({ owner, clock, callback })) {
    if (sha(data) !== pins[key])
      throw new Error('EXACT_SOURCE_DIGEST_REQUIRED: ' + key);
  }
  let c = once(unwrap(clock), 'check(fence=1)', 'check(fence>0)');
  let o = unwrap(owner);
  for (const [a, b] of [
    [
      'world_v2.inspect_continuous_preopen_predecessor(text,text,boolean)',
      'world_v2.inspect_continuous_preopen_epoch_predecessor(text,text,bigint,boolean)',
    ],
    [
      'world_v2.consume_continuous_preopen_predecessor(text,text,text,text)',
      'world_v2.consume_continuous_preopen_epoch_predecessor(text,text,bigint,text,text)',
    ],
    [
      ' preopen_ref text not null check(preopen_ref<>registration_ref),',
      ' preopen_epoch bigint not null check(preopen_epoch>0),\n preopen_ref text not null check(preopen_ref<>registration_ref),',
    ],
    [
      'if b.registration_sha256<>ticket_sha or b.worker_id<>t.worker_id',
      'if b.registration_sha256<>ticket_sha or b.fence<>t.preopen_epoch or b.worker_id<>t.worker_id',
    ],
    [
      'pred:=world_v2.inspect_continuous_preopen_predecessor(p_world,t.preopen_ref,p_lock);',
      'pred:=world_v2.inspect_continuous_preopen_epoch_predecessor(p_world,t.preopen_ref,t.preopen_epoch,p_lock);',
    ],
    [
      "if pred->>'bindingSha256' is distinct from t.preopen_binding_sha256",
      "if pred->>'authorityEpoch' is distinct from t.preopen_epoch::text\n   or pred->>'bindingSha256' is distinct from t.preopen_binding_sha256",
    ],
    [
      "(pred->'ticket'->>'valid_until')::timestamptz<t.valid_until",
      "(pred->'ticket'->>'authority_until')::timestamptz<t.valid_until",
    ],
    ['l.fencing_token<>1', 'l.fencing_token<>t.preopen_epoch'],
    [
      'perform world_v2.consume_continuous_preopen_predecessor(p_world,t.preopen_ref,t.preopen_binding_sha256,p_receipt);',
      'perform world_v2.consume_continuous_preopen_epoch_predecessor(p_world,t.preopen_ref,t.preopen_epoch,t.preopen_binding_sha256,p_receipt);',
    ],
    [
      "'revoked',c.revoked_at is not null or t.valid_until<=clock_timestamp()",
      "'revoked',c.revoked_at is not null or l.holder_id<>t.worker_id or l.fencing_token<>t.preopen_epoch or t.valid_until<=clock_timestamp()",
    ],
    [
      'create function private.continuous_live_sessions',
      callback + '\ncreate function private.continuous_live_sessions',
    ],
  ])
    o = once(o, a, b);
  return Object.freeze({
    sourcePins: pins,
    canInstall: false,
    canStart: false,
    sql:
      "-- REVIEW ONLY. Fresh-schema candidate, never dispatch. Existing immutable bindings require separate migration review.\nbegin;\ndo $review$ begin raise exception 'CONTINUOUS_EPOCH_REVIEW_ONLY'; end $review$;\n" +
      c +
      '\n' +
      o +
      '\nrollback;\n',
  });
}
export function readPinnedSources(root) {
  return {
    owner: readFileSync(
      resolve(
        root,
        'database/proposals/continuous-owner/registered-continuous-owner.sql',
      ),
      'utf8',
    ),
    clock: readFileSync(
      resolve(root, 'database/proposals/season1-runtime-clock-start.sql'),
      'utf8',
    ),
    callback: readFileSync(
      resolve(
        root,
        'docs/reviews/preopen-recovery-20261224/continuous-epoch-start-receipt-review.sql',
      ),
      'utf8',
    ),
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
  process.stdout.write(
    renderContinuousEpochReview(readPinnedSources(root)).sql,
  );
}
