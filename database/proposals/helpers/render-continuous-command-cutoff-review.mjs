import { createHash } from 'node:crypto';

// Each historical source has its own complete output, including its original
// transaction frame and review guards. Neither candidate confers release authority.
const expectedOutputs = Object.freeze({
  // Registered owner.
  '2acd0ac53399e3cf5eb274bad70e925e8461db0586d88e32316af1f76fa5d19d':
    '45d500b588f1ae9d64888fedb2de14ba403885fd5815207f1c94758f84bf125b',
  // Epoch owner review.
  '05067eb76accfbb6989f9c3ddf14a92ea572b59e78e6ce124a24e81dbdba62e8':
    'ec47bff50a86e161dcc4a053ae5f315d41b7fd5aba04749ca5ff51d5994f4711',
});

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function replaceLine(sql, original, replacement) {
  const anchor = '\n' + original + '\n';
  if (sql.split(anchor).length !== 2)
    throw Error('COMMAND_CUTOFF_EXACT_ANCHOR_REQUIRED');
  return sql.replace(anchor, () => '\n' + replacement + '\n');
}

export function renderContinuousCommandCutoffReview(source) {
  if (typeof source !== 'string')
    throw Error('COMMAND_CUTOFF_EXACT_SOURCE_REQUIRED');
  const sourceSha256 = sha256(source);
  const expected = expectedOutputs[sourceSha256];
  if (!expected) throw Error('COMMAND_CUTOFF_EXACT_SOURCE_REQUIRED');

  let sql = replaceLine(
    source,
    " if p_operation not in ('PRESTART','START','READ_CLOCK','ADVANCE_CLOCK','CONSUME','RENEW') then return null; end if;",
    " if p_operation not in ('PRESTART','START','READ_CLOCK','ADVANCE_CLOCK','CONSUME','RENEW','COMMAND_CUTOFF') then return null; end if;",
  );
  sql = replaceLine(
    sql,
    ' if p_lock then select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;',
    " if p_lock and p_operation='COMMAND_CUTOFF' then\n" +
      '  select * into strict l from world_v2.world_writer_lease where world_id=p_world for share;\n' +
      ' elsif p_lock then select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;',
  );
  sql = replaceLine(
    sql,
    " a:=world_v2.season1_continuous_execution_authority(p_world,p_registration,'CONSUME',true);",
    " a:=world_v2.season1_continuous_execution_authority(p_world,p_registration,'COMMAND_CUTOFF',true);",
  );

  const digest = sha256(sql);
  if (digest !== expected) throw Error('COMMAND_CUTOFF_EXACT_OUTPUT_REQUIRED');
  return Object.freeze({
    sql,
    sourceSha256,
    sha256: digest,
    canInstall: false,
    canStart: false,
  });
}
