import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { renderContinuousCommandCutoffReview } from '../../../database/proposals/helpers/render-continuous-command-cutoff-review.mjs';
import { classifyDeltaTransaction } from '../../../tools/office-connection/postwar-schema-delta.mjs';
import {
  readPinnedSources,
  renderContinuousEpochReview,
} from './continuous-epoch-owner-renderer.mjs';

const inputs = readPinnedSources(
  fileURLToPath(new URL('../../../', import.meta.url)),
);
const epoch = renderContinuousEpochReview(inputs).sql;
for (const [variant, source] of [
  ['original', inputs.owner],
  ['epoch', epoch],
]) {
  test(
    'registered cutoff shares only the lease read, preserving ' +
      variant +
      ' authority',
    () => {
      const result = renderContinuousCommandCutoffReview(source);
      const { sql } = result;
      assert.equal(result.canInstall, false);
      assert.equal(result.canStart, false);
      assert.equal(Object.isFrozen(result), true);
      assert.throws(() => renderContinuousCommandCutoffReview(source + ' '));
      assert.throws(() => renderContinuousCommandCutoffReview(sql));
      assert.throws(
        () => classifyDeltaTransaction(Buffer.from(sql)),
        /CLOCK_PROPOSAL_REQUIRES_PROTECTED_CONTINUOUS_INSTALLER/,
      );
      // Undo only the three reviewed changes. Every other byte, including
      // renewal, transfer, revocation, ACLs, epoch fences and guards, must match.
      const oldLock =
        'select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;';
      const shared =
        "if p_lock and p_operation='COMMAND_CUTOFF' then\n  select * into strict l from world_v2.world_writer_lease where world_id=p_world for share;\n elsif p_lock then ";
      assert.equal(sql.split(shared).length, 2);
      assert.equal(sql.split("'COMMAND_CUTOFF'").length, 4);
      const restored = sql
        .replace("'CONSUME','RENEW','COMMAND_CUTOFF'", "'CONSUME','RENEW'")
        .replace(shared + oldLock, 'if p_lock then ' + oldLock)
        .replace(
          "season1_continuous_execution_authority(p_world,p_registration,'COMMAND_CUTOFF',true)",
          "season1_continuous_execution_authority(p_world,p_registration,'CONSUME',true)",
        );
      assert.equal(restored, source);
      if (variant === 'epoch') {
        assert.match(sql, /CONTINUOUS_EPOCH_REVIEW_ONLY/);
        assert.match(sql, /l\.fencing_token<>t\.preopen_epoch/);
        assert.match(sql, /rollback;\n$/);
      }
    },
  );
}
